/* eslint-disable max-len, no-restricted-syntax, no-await-in-loop, object-curly-newline */
/**
 * picture-store.mjs — the small live pictures (*.px, live-pictures.mjs) of a large site lie on the project's git server, not in its branch. A page's are about 6 MB: in the branch a site of
 * some thousand pages would lie twice on every disk, as files and in .git, and a new machine would have to load all of it before it can begin.
 *
 * So they are sent in groups, each to a ref of its own, refs/stardust/pictures/<id>: one commit without a parent, which no clone fetches and no host builds. What was sent stands in
 * stardust/replica/pictures/<id>.json, which belongs in the branch: { ref, commit, files }. A picture that is not on this disk is there as long as its list is, and comes back with its group
 * when it is opened. When the disk gets full, pictures that were sent go from it, the oldest first. Beside its pictures a group holds its own list and the data of these captures
 * (group.json.br): a new machine whose branch has no list of it yet finds the refs on the server, and has the pages again (recover).
 *
 * Nothing here touches the run's own repository, index or branch: a group is made in a git folder of its own, which is deleted after the push. A push that is cut off leaves no list,
 * and the same pictures are sent again: a list is written once the server names the ref. One process sends at a time; the others go on.
 */
import { execFile, spawn } from 'node:child_process';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, brotliDecompress, constants } from 'node:zlib';

const GATES = 'stardust/replica/gates'; export const LISTS = 'stardust/replica/pictures'; const WORK = 'stardust/.work/replica';
export const PER = 25; const MAX_BYTES = 100e6; // of a group: pages, bytes
const OLD_MS = 10 * 60000; const LOOK_MS = 2 * 60000; const PUSH_MS = 10 * 60000; const LOCK_MS = 45 * 60000; const TRIES = 3;
const REFS = 'refs/stardust/pictures/'; const OWN = 'group.json.br'; const REMOTE = 'pictures'; // the server's name in a git folder of our own: no address among the arguments, which every process can read
const DESIGNS = '/check/designs';
export const LOW = 6e9; // bytes free: below it, pictures that were sent leave this disk
const names = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const json = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const freeHere = () => { try { const f = statfsSync('.'); return Number(process.env.STARDUST_FREE_BYTES) || Number(f.bavail) * Number(f.bsize); } catch { return null; } };

const env = () => ({ ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined });
/** An address can hold the sign-in (https://name:token@host/…): what stands between // and @ is in no text that leaves here. */
const clean = (text) => text.replace(/\/\/[^\s'"]*@/g, '//');
/** git → its output; `input` = what it reads. Throws what it said, without a sign-in. */
const git = (args, { input, ms = 60000, bytes = false } = {}) => new Promise((ok, no) => {
  const p = execFile('git', args, { env: env(), timeout: ms, killSignal: 'SIGKILL', maxBuffer: 1 << 28, encoding: bytes ? 'buffer' : 'utf8' }, (e, out, err) => (e ? no(new Error(e.killed ? `git ${args.find((a) => /^[a-z]/.test(a))} was ended after ${ms / 1000} s` : clean(String(err || e.message)).split('\n').map((l) => l.trim()).filter((l) => l && !/^hint:/.test(l)).slice(-4).join(' / ').slice(0, 300))) : ok(out)));
  p.stdin.on('error', () => {}); p.stdin.end(input ?? '');
});

let index = null; let indexAt = '';
/** Which pictures were sent: Map(folder → Map(name → { id, ref, commit })). Read again when a list has come. */
export function sent() {
  const ids = names(LISTS).map((e) => e.name).filter((n) => n.endsWith('.json')).sort(); const key = `${process.cwd()} ${ids.join()}`; if (index && key === indexAt) return index;
  index = new Map(); indexAt = key;
  for (const id of ids) { const l = json(join(LISTS, id)); for (const f of (l && l.ref && l.files) || []) { const dir = dirname(f); if (!index.has(dir)) index.set(dir, new Map()); index.get(dir).set(f.slice(dir.length + 1), { id: id.slice(0, -5), ref: l.ref, commit: l.commit }); } }
  return index;
}
const here = (p) => relative(process.cwd(), resolve(p)).split('\\').join('/');
/** The names of a folder's pictures that are on the server. */
export const sentIn = (dir) => [...(sent().get(here(dir)) || new Map()).keys()];

/** Every *.px below the gates: [{ file, page, size, at }]. */
function onDisk(dir = GATES, out = []) {
  for (const e of names(dir)) { const p = `${dir}/${e.name}`; if (e.isDirectory()) onDisk(p, out); else if (e.name.endsWith('.px')) { try { const s = statSync(p); const [top, next] = p.slice(GATES.length + 1).split('/'); out.push({ file: p, page: /^all-\d+$/.test(top) ? next : top, size: s.size, at: s.mtimeMs }); } catch { /* replaced meanwhile */ } } }
  return out;
}
/** What is to be sent, in groups of at most PER pages and MAX_BYTES; a page's pictures stay together unless it alone is larger. Pure. */
export function groupsOf(files, per = PER, max = MAX_BYTES) {
  const pages = new Map(); for (const f of files) { if (!pages.has(f.page)) pages.set(f.page, []); pages.get(f.page).push(f); } const out = []; let g = null;
  for (const list of pages.values()) { const size = list.reduce((s, f) => s + f.size, 0); if (!g || g.pages >= per || g.size + size > max) { g = { pages: 0, size: 0, files: [] }; out.push(g); } g.pages += 1; g.size += size; g.files.push(...list.map((f) => f.file)); }
  return out;
}

/** One process at a time does `fn`. `wait` = until the other one is done; else → null at once. A lock whose process has ended counts as none. */
async function alone(name, fn, wait = false) {
  const lock = join(WORK, name); mkdirSync(WORK, { recursive: true });
  for (;;) {
    try { const fd = openSync(lock, 'wx'); writeFileSync(fd, String(process.pid)); closeSync(fd); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    let old = false; try { const pid = Number(readFileSync(lock, 'utf8')); const age = Date.now() - statSync(lock).mtimeMs; old = age > LOCK_MS || (pid ? !alive(pid) : age > 5000); } catch { continue; } // eslint-disable-line no-continue
    if (old) rmSync(lock, { force: true }); else if (!wait) return null; else await sleep(200);
  }
  try { return await fn(); } finally { rmSync(lock, { force: true }); }
}
/** A git folder of its own, with the settings of the project's repository (its address, its way to sign in). → what `fn` gives; the folder is gone afterwards. */
async function ownGit(fn, address = null) {
  const server = address || (await git(['remote', 'get-url', '--push', 'origin'])).trim(); const config = address ? null : resolve((await git(['rev-parse', '--git-path', 'config'])).trim()); mkdirSync(WORK, { recursive: true });
  const dir = resolve(WORK, `pictures-${process.pid}-${Math.random().toString(36).slice(2, 8)}.git`); const at = [`--git-dir=${dir}`];
  try { await git(['init', '-q', '--bare', dir]); writeFileSync(join(dir, 'config'), `${config ? `[include]\n\tpath = ${JSON.stringify(config)}\n` : ''}[remote "${REMOTE}"]\n\turl = ${JSON.stringify(server)}\n[core]\n\trepositoryformatversion = 0\n\tbare = true\n\tcompression = 0\n\tworktree =\n[gc]\n\tauto = 0\n`); chmodSync(join(dir, 'config'), 0o600); return await fn(at); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const write = (file, text) => { mkdirSync(dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, text); renameSync(tmp, file); };
const writeList = (id, ref, commit, files) => write(join(LISTS, `${id}.json`), `${JSON.stringify({ writtenBy: 'skills/replica/scripts/picture-store.mjs', ref, commit, files }, null, 1)}\n`);
/** The data of the captures these pictures are of: what the live page gave, of the page's whole folder at that width (its actions may have a record and no picture); for the designs of a page (<slug>-<hash>-<i>.px) its list. */
const dataOf = (files) => {
  const out = {}; const add = (f) => { try { out[f] = readFileSync(f, 'utf8'); } catch { /* none */ } };
  const below = (d) => { for (const e of names(d)) { if (e.isDirectory()) below(`${d}/${e.name}`); else if (/^(baseline|live-snapshot|record)\.json$/.test(e.name)) add(`${d}/${e.name}`); } };
  for (const d of new Set(files.filter((f) => !dirname(f).endsWith(DESIGNS)).map((f) => f.split('/').slice(0, /^all-\d+$/.test(f.split('/')[3]) ? 5 : 4).join('/')))) below(d);
  for (const l of new Set(files.filter((f) => dirname(f).endsWith(DESIGNS)).map((f) => f.replace(/-[0-9a-f]{8}-\d+\.[^/]*$/, '.json')))) add(l); return out;
};
/** One group → the server, and then its list. */
async function sendGroup(files) {
  return ownGit(async (at) => {
    const ids = (await git([...at, 'hash-object', '-w', '--no-filters', '--stdin-paths'], { input: files.map((f) => `${resolve(f)}\n`).join(''), ms: PUSH_MS })).trim().split('\n'); if (ids.length !== files.length) throw new Error('not every picture could be read');
    const own = await promisify(brotliCompress)(JSON.stringify({ files, data: dataOf(files) }), { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_LGWIN]: 24 } }); ids.push((await git([...at, 'hash-object', '-w', '--stdin'], { input: own })).trim());
    await git([...at, 'update-index', '-z', '--index-info'], { input: [...files, OWN].map((f, i) => `100644 ${ids[i]}\t${f}\0`).join('') }); const tree = (await git([...at, 'write-tree'])).trim();
    const commit = (await git([...at, '-c', 'user.name=stardust', '-c', 'user.email=stardust@localhost', 'commit-tree', tree, '-m', 'stardust: pictures of the live pages'])).trim(); const id = commit.slice(0, 12); const ref = `${REFS}${id}`;
    for (let n = 1; ; n += 1) {
      try { await git([...at, 'push', '-q', REMOTE, `${commit}:${ref}`], { ms: PUSH_MS }); const told = await git([...at, 'ls-remote', REMOTE, ref]); if (!told.startsWith(commit)) throw new Error(`the server does not name ${ref}`); break; } catch (e) { if (n === TRIES) throw e; await sleep(Number(process.env.STARDUST_PUSH_PAUSE_MS) || 5000); }
    }
    writeList(id, ref, commit, files); return id;
  });
}
/** Pictures that were sent leave this disk while less than LOW is free, the oldest first. → how many. */
function makeRoom(files) {
  const free = freeHere(); if (free === null || free >= LOW) return 0; let need = LOW - free; let n = 0; const s = sent();
  for (const f of [...files].sort((a, b) => a.at - b.at)) { if (need <= 0) break; if (!s.get(dirname(f.file))?.has(f.file.split('/').pop())) continue; rmSync(f.file, { force: true }); need -= f.size; n += 1; } // eslint-disable-line no-continue
  return n;
}
let looked = 0;
/**
 * Send what has not been sent: from PER pages on, or once the oldest waits for ten minutes; `all` = now, whatever there is. Looks every two minutes at most.
 * `due` = without waiting for these two minutes. → { groups, files, gone } or { why } (nothing is lost: the pictures are on this disk), or null: nothing to do, no repository with a server, or another process does it.
 */
export async function send({ all = false, due = all, now = Date.now() } = {}) {
  if (!due && now - looked < LOOK_MS) return null; looked = now; if (!(await git(['remote', 'get-url', '--push', 'origin']).catch(() => ''))) return null;
  for (const e of names(WORK)) { const m = /^pictures-(\d+)-\w+\.git$/.exec(e.name); if (m && !alive(Number(m[1]))) rmSync(join(WORK, e.name), { recursive: true, force: true }); } // of a process that was ended in the middle
  return alone('pictures-sending', async () => {
    const files = onDisk(); const s = sent(); const open = files.filter((f) => !s.get(dirname(f.file))?.has(f.file.split('/').pop())); const out = { groups: 0, files: 0, gone: 0 };
    if (open.length && (all || new Set(open.map((f) => f.page)).size >= PER || now - Math.min(...open.map((f) => f.at)) >= OLD_MS)) {
      try { for (const g of groupsOf(open)) { const there = g.files.filter((f) => existsSync(f)); if (there.length) { await sendGroup(there); out.groups += 1; out.files += there.length; } } } catch (e) { out.why = e.message; }
    }
    out.gone = makeRoom(files); return out.groups || out.gone || out.why ? out : null;
  }, all);
}
/** One file of a commit → the disk, whole or not at all. */
const bring = (at, commit, file) => new Promise((ok, no) => {
  mkdirSync(dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; const fd = openSync(tmp, 'w'); const p = spawn('git', [...at, 'cat-file', 'blob', `${commit}:${file}`], { env: env(), stdio: ['ignore', fd, 'ignore'] });
  const end = (e) => { closeSync(fd); if (e) { rmSync(tmp, { force: true }); no(e); } else { renameSync(tmp, file); ok(); } }; p.on('error', end); p.on('close', (c) => end(c ? new Error(`git cat-file: exit ${c}`) : null));
});
/** These pictures (paths of *.px) come back from the server, with those of their group that `wanted` names too. Throws when one does not come. */
export async function fetch(files, wanted = () => true, address = null) {
  const s = sent(); const groups = new Map(); for (const f of files.map(here)) { const g = s.get(dirname(f))?.get(f.split('/').pop()); if (!g) throw new Error(`${f} was never sent`); if (!groups.has(g.id)) groups.set(g.id, { ...g, files: [] }); groups.get(g.id).files.push(f); }
  for (const g of groups.values()) {
    await alone(`pictures-${g.id}`, async () => {
      const first = new Set(g.files); const list = ((json(join(LISTS, `${g.id}.json`)) || {}).files || []).filter((f) => !existsSync(f) && (first.has(f) || wanted(f))); if (!g.files.some((f) => !existsSync(f))) return; // another process has brought it
      await ownGit(async (at) => { await git([...at, 'fetch', '-q', '--depth', '1', REMOTE, g.ref], { ms: PUSH_MS }); for (const f of list) await bring(at, g.commit, f); }, address);
    }, true);
  }
}
/**
 * The groups the server has and no list here names: their lists are written, and the data of their captures where this disk has none, the newest first. For a new machine: what the last one
 * had not committed is there again. A folder that has its data keeps it. `address` = another repository than the project's own. → how many groups.
 */
export async function recover({ address = null, say = () => {} } = {}) {
  const from = address || (await git(['remote', 'get-url', '--push', 'origin']).catch(() => '')).trim(); if (!from) return 0;
  const has = new Set(names(LISTS).map((e) => e.name.replace(/\.json$/, ''))); const all = (await ownGit((at) => git([...at, 'ls-remote', REMOTE, `${REFS}*`]), address)).split('\n').filter(Boolean).map((l) => l.split('\t')).map(([commit, ref]) => ({ commit, ref, id: ref.slice(REFS.length) })).filter((x) => /^[0-9a-f]{12}$/.test(x.id) && !has.has(x.id)); if (!all.length) return 0;
  const groups = []; await ownGit(async (at) => { // names and data only, where the server can leave the pictures out
    await git([...at, 'fetch', '-q', '--depth', '1', '--filter=blob:none', REMOTE, ...all.map((x) => x.ref)], { ms: PUSH_MS });
    for (const x of all) { try { const own = JSON.parse(await promisify(brotliDecompress)(await git([...at, 'cat-file', 'blob', `${x.commit}:${OWN}`], { ms: PUSH_MS, bytes: true }))); groups.push({ ...x, ...own, at: Number((await git([...at, 'show', '-s', '--format=%ct', x.commit])).trim()) }); } catch (e) { say(`${x.ref} could not be read: ${e.message}`); } }
  }, address);
  const empty = (f) => names(dirname(f)).every((e) => !e.name.endsWith('.json')); const ours = (f) => /^stardust\/replica\/gates\/(?!.*\.\.)/.test(f);
  for (const g of groups.sort((a, b) => b.at - a.at)) { const free = new Map(); for (const [f, text] of Object.entries(g.data).filter(([x]) => ours(x))) { const d = dirname(f); if (!free.has(d)) free.set(d, d.endsWith(DESIGNS) ? null : empty(f)); if (free.get(d) ?? !existsSync(f)) write(f, text); } writeList(g.id, g.ref, g.commit, g.files.filter(ours)); }
  return groups.length;
}
