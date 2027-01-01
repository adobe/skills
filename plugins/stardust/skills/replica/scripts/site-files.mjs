#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-restricted-syntax, no-await-in-loop */
/**
 * site-files.mjs — the customer's own files behind links: PDFs, calendars, documents. The pages move, and a link to a file on the old site works until the
 * domain moves with it. So the files come along, once, with the live pictures: `check-once.mjs freeze` starts this when it has the first page of every type.
 *
 * Which files: every address with one of the endings of KINDS that a captured page or a document of ours links to, on a host of the customer: the site's
 * own domain, or a host its pages take a good part of their pictures from (a tenth). A file on another company's host keeps its address, it stays where it is.
 * How: one after the other, in the same queue and at the same pace as the live pages. The first refusal ends it for that host, nothing is tried another
 * way. Each address is asked for once: what is in the record is not asked for again (--again <address> takes one out).
 * Where to: a PDF up to 20 MB is content (aem.live/docs/limits), any other kind is a file of the repository, where all code and files together may be
 * 10 MB and 500 files: small ones only, see CODE_MAX and CODE_ALL.
 *
 * Usage: node site-files.mjs [--source <url>] [--current stardust/current] [--content content] [--again <address,…>] [--list]
 *   --list   print every file; without it only the counts and what is not carried over
 *
 * Reads the captured pages, the documents, stardust/state.json (the source).
 * Prints the rows for stardust/redirects.tsv: old path → ours.
 * Writes stardust/replica/site-files.json, before the first request and after every file: { source, hosts, files: [{ address, on: [page, …], state, ours?, file?, bytes?, type?, ms?, at?, asked?, status?, why? }] }
 *   state  taken       it is here: `file`. Write `ours` in the documents, in place of `address`
 *          too large   over the platform's limit, `bytes` says how large: the link keeps its old address, and the owner reads it
 *          refused     the live server gave it to nobody without a sign-in, or not to this machine: as above
 *          gone        the live site's own link is broken (404, 410)
 *          unanswered  no answer, or one that is not a file: asked for again by the next call, `asked` counts
 *                          the askings that came ten minutes or more after the one counted before (`counted`)
 *          not to be had   the same after the third of them: the link keeps its old address, the owner reads what it answered
 *          null        not asked for yet: the page with the link does not pass
 *        PDFs under stardust/current/files/, uploaded with
 *          da-media-upload.mjs --scope files --dir stardust/current/files      → /media/files/<name>.pdf
 *        other kinds under files/ of the project                                 → /files/<name>
 * Exit 0, also when a file could not be taken: the page check names the links that are left. 2 = usage.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const there = (...names) => names.map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
await import(there('../../stardust/scripts/printed.mjs', '../stardust/printed.mjs')?.href || 'data:text/javascript,').then((m) => m.count && m.count(import.meta.url), () => {}); // how much this call prints

export const RECORD = join('stardust', 'replica', 'site-files.json');
const TAKEN = join('stardust', 'current', 'files');
const IN_REPOSITORY = 'files';
/** The platform's limit for a PDF from a content source: aem.live/docs/limits. */
export const PDF_MAX = 20 * 1024 * 1024;
/** Files in the repository: the platform gives a whole branch 10 MB (aem.live/docs/limits). One file, and all of them together. */
export const CODE_MAX = 1024 * 1024;
export const CODE_ALL = 3 * 1024 * 1024;
export const KINDS = /\.(pdf|ics|csv|docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|epub|zip|kmz?|gpx|mp3)$/i;
/** So often an address is asked for before it counts as one nobody gets. An asking counts when it is this long after the last one that counted: an outage of a minute is none. */
export const ASKED_MAX = 3;
export const ASKED_APART = 10 * 60 * 1000;
const ENDED = new Set(['too large', 'refused', 'gone', 'not to be had']); // the link keeps its address, the owner reads why
const askedOf = (f) => `asked ${f.asked || 1} of ${ASKED_MAX} times, the next counts from ${new Date(Date.parse(f.counted || f.at || 0) + ASKED_APART).toISOString().slice(11, 16)} UTC`;
const FINAL = new Set(['taken', ...ENDED]);
const DATED = /\.(ics|csv|xlsx?|ods)$/i; // the live one may be renewed: ours is the copy of one day
const urlOf = (a, base) => { try { return new URL(a, base); } catch { return null; } };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const bare = (h) => String(h).replace(/^www\./, '').toLowerCase();
/** The part of a host that is one owner's: shop.example.co.uk → example.co.uk. */
const siteOf = (host) => { const p = bare(host).split('.'); if (p.length < 3 || /^[\d.]+$/.test(host) || host.includes(':')) return bare(host); return p.slice(/^(co|com|org|net|gov|ac|edu)$/.test(p.at(-2)) && p.at(-1).length === 2 ? -3 : -2).join('.'); };
const under = (dir, ends, out = []) => { if (existsSync(dir)) for (const f of readdirSync(dir).sort()) { const p = join(dir, f); if (statSync(p).isDirectory()) under(p, ends, out); else if (f.endsWith(ends)) out.push(p); } return out; };

/** One spelling for one file: without the fragment, https (but on this machine). The query stays: it can choose the file. */
export function addressOf(href, base) { const u = urlOf(String(href).replaceAll('&amp;', '&').trim(), base); if (!u || !/^https?:$/.test(u.protocol) || !KINDS.test(u.pathname)) return null; u.hash = ''; if (!/^(localhost|127\.[\d.]+)$/.test(u.hostname)) u.protocol = 'https:'; return u.href; }

/** The hosts whose files are the customer's. pictures: one list of addresses per page. A host of another name counts when a tenth of the different pictures come from it, on half of the pages or more: a badge or a map's tiles don't. */
export function ownHosts(source, pictures = []) {
  const site = siteOf(new URL(source).host); const seen = new Map(); const on = new Map();
  for (const page of pictures) for (const src of new Set(page)) { const u = urlOf(src, source); if (u && /^https?:$/.test(u.protocol)) { seen.set(u.host, (seen.get(u.host) || new Set()).add(u.pathname)); on.set(u.host, (on.get(u.host) || new Set()).add(page)); } }
  const all = [...seen.values()].reduce((n, l) => n + l.size, 0); const extra = [...seen].filter(([h, l]) => siteOf(h) !== site && l.size > 1 && l.size * 10 >= all && on.get(h).size * 2 >= pictures.length).map(([h]) => h); return { site, extra };
}
export const isOwn = (address, { site, extra }) => { const u = urlOf(address); return !!u && (siteOf(u.host) === site || extra.includes(u.host)); };

/** The addresses of files a text of ours links to: an href of a document, a whole string of a list. An address that is only said in a sentence is text. */
const linksIn = (text) => [...String(text).replaceAll('&quot;', '"').matchAll(/href=["']([^"']+)["']|["']((?:https?:)?\/\/[^"'\s<>\\]+)["']/g)].map((m) => m[1] || m[2]);
/** A link by path is ours when the file is: uploaded (/media/…), carried over, or in the repository. */
const onOurs = (l, base, ours, here) => { if (/^(https?:)?\/\//i.test(l)) return false; const { pathname } = urlOf(l, base) || { pathname: '' }; return ours.has(pathname) || pathname.startsWith('/media/') || here(pathname); };
const inRepository = (path) => existsSync(`.${path}`);
export const filesIn = (text, base) => [...new Set(linksIn(text).map((l) => addressOf(l, base)).filter(Boolean))];

const picturesOf = (p) => [...((p.media || {}).imgs || []), ...((p.media || {}).cssBackgrounds || [])].map((i) => (typeof i === 'string' ? i : i && (i.src || i.url))).filter(Boolean);
/** What to carry: captured pages (crawl.mjs) and texts of ours → { hosts, files: [{ address, on }] }. Pure. */
export function filesOf({ source, pages = [], texts = [], ours = [], here = inRepository }) {
  const own = new Set(ours); const hosts = ownHosts(source, pages.map(picturesOf)); const found = new Map();
  const add = (address, on) => { if (!address || !isOwn(address, hosts)) return; if (!found.has(address)) found.set(address, []); if (!found.get(address).includes(on)) found.get(address).push(on); };
  for (const p of pages) for (const l of p.links || []) add(addressOf(l, p.finalUrl || p.url || source), p.slug);
  for (const t of texts) for (const l of linksIn(t.text)) if (!onOurs(l, source, own, here)) add(addressOf(l, source), t.name);
  return { hosts, files: [...found].map(([address, on]) => ({ address, on })) };
}

/** The name a file gets here: letters, digits and "-", as the platform's preview resolves it. Two files with one name: the second carries a part of its address' hash. */
export function nameOf(address, used = new Set()) {
  let last = new URL(address).pathname.split('/').pop(); try { last = decodeURIComponent(last); } catch { /* as it is */ }
  const dot = last.lastIndexOf('.'); const end = last.slice(dot).toLowerCase(); const stem = last.slice(0, dot).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'file';
  const name = `${stem}${end}`; return used.has(name) ? `${stem}-${createHash('sha256').update(address).digest('hex').slice(0, 6)}${end}` : name;
}
const isPdf = (address) => /\.pdf$/i.test(new URL(address).pathname);
const mb = (n) => (n >= 1e6 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** What an answer means: { state, … }; bytes only for a file that is taken. `room` = what files of the repository may still weigh. */
export async function judge(address, res, room = CODE_ALL) {
  const status = res.status; const drop = async (x) => { await res.body?.cancel().catch(() => {}); return { status, ...x }; }; const pdf = isPdf(address);
  if (status === 404 || status === 410) return drop({ state: 'gone' });
  if ([401, 403, 407, 429, 451].includes(status) || res.headers.get('cf-mitigated') || res.headers.get('x-amzn-waf-action')) return drop({ state: 'refused', why: `answers ${status}` });
  if (status !== 200) return drop({ state: 'unanswered', why: `answers ${status}` });
  const type = (res.headers.get('content-type') || '').split(';')[0].trim(); if (/^text\/html$/i.test(type)) return drop({ state: 'unanswered', why: 'answers with a page, not with the file' });
  const max = pdf ? PDF_MAX : Math.min(CODE_MAX, room); const over = (bytes) => ({ state: 'too large', bytes, why: pdf ? `${mb(bytes)}, a PDF may have 20 MB` : `${mb(bytes)}, ${bytes > CODE_MAX ? `a file of the repository may have ${mb(CODE_MAX)}` : `all files of the repository together may have ${mb(CODE_ALL)}`}` });
  const said = Number(res.headers.get('content-length')); if (said > max) return drop(over(said));
  const body = Buffer.from(await res.arrayBuffer()); if (body.length > max) return { status, ...over(body.length) };
  if (pdf && !body.subarray(0, 1024).includes('%PDF-')) return { status, state: 'unanswered', why: 'its bytes are no PDF' };
  return { status, state: 'taken', bytes: body.length, type, body };
}

/** The links in one of our documents that still lead to a file on the customer's old site and are not explained by the record: [{ address, why, ours? }]. */
export function leftFiles(text, record, here = inRepository) {
  if (!record || !record.hosts) return []; const by = new Map((record.files || []).map((f) => [f.address, f]));
  const ours = new Set((record.files || []).map((f) => f.ours).filter(Boolean)); return [...new Set(linksIn(text).filter((l) => !onOurs(l, record.source, ours, here)).map((l) => addressOf(l, record.source)).filter(Boolean))].filter((a) => isOwn(a, record.hosts)).flatMap((address) => {
    const f = by.get(address); if (f && ENDED.has(f.state)) return [];
    return [f && f.state === 'taken' ? { address, ours: f.ours } : { address, why: f && f.why ? `${f.why}, ${askedOf(f)}` : 'nobody has asked for it yet' }];
  });
}
export const leftLine = (l) => `${l.length} link${l.length > 1 ? 's' : ''} to a file on the old site, which ends when the domain moves: ${l.slice(0, 3).map((x) => (x.ours ? `${x.address}, it is here as ${x.ours}` : `${x.address} (${x.why}: site-files.mjs)`)).join('; ')}${l.length > 3 ? `; and ${l.length - 3} more` : ''}`;
/** For the report: what stays on the old site, with its size or its answer. */
export function staysLines(record) { return ((record || {}).files || []).filter((f) => ENDED.has(f.state)).map((f) => `the file ${f.address} (${f.on.slice(0, 3).join(', ')}) ${{ 'too large': `is too large for the new site: ${f.why}. Its link leads to the old site until it has another place`, refused: `was refused to this machine (${f.why}): its link leads to the old site. The owner has the file`, gone: `is not on the live site any more (${f.status}): the link is broken there too`, 'not to be had': `was asked for ${f.asked} times and did not come (${f.why}): its link leads to the old site. The owner has the file, or takes the link away` }[f.state]}`); }
const dayOf = (at) => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'the day it was taken');
/** For the report: calendars and tables that came along. People subscribe to them. */
export const copyLines = (record) => ((record || {}).files || []).filter((f) => f.state === 'taken' && DATED.test(new URL(f.address).pathname)).map((f) => `the file ${f.ours} (${f.on.slice(0, 3).join(', ')}) is a copy of ${dayOf(f.at)} of ${f.address}: if the site renews it, it needs a source of its own`);

/** Other sites and people link to the old paths of the files: the rows for stardust/redirects.tsv, and the ones the platform's sheet can't match (a "%" in it, a query), a rule at the CDN. A file on a host of another name keeps its address there. Pure. */
export function redirectRows(record) {
  const rows = new Map(); const cdn = []; if (!record || !record.source) return { rows: [], cdn }; const own = bare(new URL(record.source).host);
  for (const f of record.files || []) if (f.state === 'taken' && f.ours) { const u = new URL(f.address); if (bare(u.host) !== own || u.pathname === f.ours) continue; if (u.search || /[^A-Za-z0-9._~/-]/.test(u.pathname)) cdn.push([`${u.pathname}${u.search}`, f.ours]); else rows.set(u.pathname, f.ours); } // eslint-disable-line no-continue
  return { rows: [...rows], cdn };
}
/** For the report: old paths only the CDN can lead on. */
export const cdnLines = (record) => redirectRows(record).cdn.map(([from, to]) => `the old path of a file needs a rule at the CDN, the redirects sheet can't match it: ${from} → ${to}`);
/** The rows that neither stardust/redirects.tsv nor content/redirects.json has. */
export function rowsLeft(record, { tsv = 'stardust/redirects.tsv', json = 'content/redirects.json' } = {}) {
  const has = new Set([...(existsSync(tsv) ? readFileSync(tsv, 'utf8') : '').split('\n').map((l) => l.split('\t')[0].trim()), ...((readJson(json) || {}).data || []).map((x) => x && (x.Source || x.source))]); return redirectRows(record).rows.filter(([from]) => !has.has(from));
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
/** Asks for what the record lacks. ask(address) → a Response. Injected in tests. → the record, written after every file. */
export async function take({ source, pages, texts, record, root = '.', ask, log = console.log, save = () => {}, now = Date.now }) {
  const known = new Map(((record || {}).files || []).map((f) => [f.address, f])); const { hosts, files } = filesOf({ source, pages, texts, ours: [...known.values()].map((f) => f.ours).filter(Boolean) }); const ended = new Map();
  for (const f of known.values()) if (!files.some((x) => x.address === f.address)) files.push({ address: f.address, on: f.on }); // the link was changed to `ours`: the file stays known
  const list = files.map((f) => ({ ...known.get(f.address), ...f, on: [...new Set([...((known.get(f.address) || {}).on || []), ...f.on])], state: (known.get(f.address) || {}).state || null })); const used = new Set(list.map((f) => f.ours && f.ours.split('/').pop()).filter(Boolean)); const out = { source, hosts, files: list };
  let room = CODE_ALL - list.filter((f) => f.state === 'taken' && !isPdf(f.address)).reduce((n, f) => n + f.bytes, 0);
  save(out); // before the first request: what breaks off later leaves a record that says what is missing
  for (const f of list) {
    if (FINAL.has(f.state) && (f.state !== 'taken' || existsSync(join(root, f.file)))) continue; // eslint-disable-line no-continue
    const { host } = new URL(f.address); for (const k of ['why', 'status', 'bytes', 'ms', 'at']) delete f[k];
    if (ended.has(host)) { Object.assign(f, { state: 'refused', why: `not asked for: ${host} ${ended.get(host)} for another file` }); save(out); continue; } // eslint-disable-line no-continue
    const from = Date.now(); let r; try { r = await judge(f.address, await ask(f.address), room); } catch (e) { r = e.name === 'BotChallengeError' ? { state: 'refused', why: e.message.slice(0, 160) } : { state: 'unanswered', why: String((e.cause && e.cause.code) || e.message).slice(0, 160) }; }
    const { body, ...said } = r; Object.assign(f, said, { ms: Date.now() - from, at: new Date(now()).toISOString() }); if (!f.counted || now() - Date.parse(f.counted) >= ASKED_APART) Object.assign(f, { asked: (f.asked || 0) + 1, counted: f.at }); if (f.state === 'unanswered' && f.asked >= ASKED_MAX) f.state = 'not to be had';
    if (r.state === 'refused') { ended.set(host, r.why); log(`NOW: site-files: ${host} ${r.why} for ${f.address}. No more files are asked of it, and none another way`); }
    if (body) {
      if (!f.ours) { const name = nameOf(f.address, used); used.add(name); f.ours = isPdf(f.address) ? `/media/files/${name}` : `/${IN_REPOSITORY}/${name}`; } const name = f.ours.split('/').pop();
      f.file = isPdf(f.address) ? join(TAKEN, name) : join(IN_REPOSITORY, name); mkdirSync(dirname(join(root, f.file)), { recursive: true }); writeFileSync(join(root, f.file), body); if (!isPdf(f.address)) room -= body.length;
    }
    save(out);
  }
  save(out); return out;
}

/** The captured pages and our documents of a project. */
export function read({ current = 'stardust/current', content = 'content' } = {}) {
  const pages = under(join(current, 'pages'), '.json').map(readJson).filter((p) => p && p.slug); const texts = [...under(content, '.html'), ...under(content, '.json')].filter((f) => !/redirects?\.json$/i.test(f)).map((f) => ({ name: f, text: readFileSync(f, 'utf8') })); return { pages, texts };
}
export const readRecord = () => readJson(RECORD);
let none; /** The record; where nothing was ever taken, one that knows the hosts and no file: a link to a file on the old site is named then too. */
export function recordOrNone(source, current) {
  const r = readRecord(); if (r && r.hosts) return r; if (none) return none; const from = source || ((readJson('stardust/state.json') || {}).site || {}).originUrl; if (!from || !urlOf(from)) return null;
  none = { source: from, hosts: ownHosts(from, under(join(current || 'stardust/current', 'pages'), '.json').map(readJson).filter((p) => p && p.slug).map(picturesOf)), files: [] }; return none;
}

async function main(argv) {
  const arg = (n) => { const i = argv.indexOf(`--${n}`); return i < 0 ? undefined : argv[i + 1]; };
  if (argv.includes('--help') || argv.includes('-h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('/**')[1].split('*/')[0].replace(/^ \* ?/gm, '').trim()); return 0; }
  const known = ['--source', '--current', '--content', '--again']; for (let i = 0; i < argv.length; i += 1) if (known.includes(argv[i])) { i += 1; if (!argv[i] || argv[i].startsWith('--')) { console.error(`site-files: ${argv[i - 1]} needs a value`); return 2; } } else if (argv[i] !== '--list') { console.error(`site-files: unknown argument ${argv[i]} (--help)`); return 2; }
  const source = arg('source') || ((readJson('stardust/state.json') || {}).site || {}).originUrl; if (!source || !urlOf(source)) { console.error('site-files: no source: --source <url>, or site.originUrl in stardust/state.json'); return 2; }
  let record = readRecord(); const again = (arg('again') || '').split(',').filter(Boolean); if (record && again.length) record = { ...record, files: record.files.filter((f) => !again.includes(f.address)) };
  const live = await import(there('../../stardust/scripts/live-session.mjs', '../stardust/live-session.mjs').href); const clock = { waitForTimeout: (ms) => new Promise((r) => { setTimeout(r, ms); }) };
  /** One request in the queue of the live pages, counted with them; the answer looks to the queue like a page's. */
  const ask = async (address) => {
    const until = Date.now() + 180000; while (['refused', 'retry'].includes(live.livePhase(address).phase)) { if (Date.now() > until) throw new Error('not asked: the live site refused a page'); await clock.waitForTimeout(500); } // the one retry decides, lib/live-stop.mjs
    let res; await live.runLiveNavigation(clock, address, async () => { live.logLiveNavigation(address); res = await fetch(address, { headers: { 'user-agent': UA, referer: `${new URL(source).origin}/`, accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(120000) }); return { status: () => res.status, headers: () => Object.fromEntries(res.headers), url: () => address }; }); return res;
  };
  const save = (r) => { mkdirSync(dirname(RECORD), { recursive: true }); writeFileSync(`${RECORD}.new`, `${JSON.stringify(r, null, 1)}\n`); renameSync(`${RECORD}.new`, RECORD); }; const { pages, texts } = read({ current: arg('current'), content: arg('content') });
  const r = await take({ source, pages, texts, record, ask, save }); const of = (s) => r.files.filter((f) => f.state === s); const pdf = of('taken').filter((f) => isPdf(f.address)); const took = of('taken').filter((f) => f.ms);
  if (argv.includes('--list')) for (const f of r.files) console.log(`${f.state}: ${f.address}${f.ours ? ` → ${f.ours}` : ''}${f.bytes ? `, ${mb(f.bytes)}` : ''}`);
  for (const l of staysLines(r)) console.log(l); for (const f of of('unanswered')) console.log(`not here yet: ${f.address} (${f.why}, ${askedOf(f)}). Call this again then`);
  console.log(`site-files: ${r.files.length} file(s) behind links${took.length ? `, ${(took.reduce((n, f) => n + f.ms, 0) / took.length / 1000).toFixed(1)} s each` : ''}: ${['taken', 'too large', 'refused', 'gone', 'not to be had', 'unanswered'].filter((s) => of(s).length).map((s) => `${of(s).length} ${s}`).join(', ') || 'nothing to do'} · ${RECORD}`);
  if (pdf.length) console.log(`${pdf.length} PDF(s): da-media-upload.mjs --scope files --dir ${TAKEN}, and in the documents \`ours\` of the record in place of \`address\``);
  const left = rowsLeft(r); if (left.length) console.log(`${left.length} row(s) for stardust/redirects.tsv, other sites link to the old paths:\n${left.map((x) => x.join('\t')).join('\n')}`); for (const l of cdnLines(r)) console.log(l);
  return 0;
}
const real = (f) => { try { return realpathSync(f); } catch { return f; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(`site-files: ${e.message}`); process.exitCode = 1; });
