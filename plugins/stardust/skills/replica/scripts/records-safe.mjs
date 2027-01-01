/**
 * records-safe.mjs — are the live records of a large site in the repository and on its server, or on this machine alone? Above 150 pages the pictures of the live pages are kept there, small
 * (live-pictures.mjs), so that no page has to be loaded from the live site a second time. That holds only for what was committed and pushed, and a run works for an hour without doing either.
 * One push of everything is no way out either: a page is about 3 MB, a push may be cut off after two minutes, and a single commit cannot be pushed in parts. So the line asks for groups.
 * So freeze and check say it, in one NOW line: from PAGES pages on, or once the oldest such record is OLD_MS old, and not again within AGAIN_MS, whichever of them says it. Nothing is
 * committed from here: that is the run's own, and two that commit at once get into each other's way.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const GATES = 'stardust/replica/gates'; export const TOLD = 'stardust/.work/replica/records-told'; // its time = when the line was printed last
export const PAGES = 25; const OLD_MS = 30 * 60000; const AGAIN_MS = 10 * 60000; const LOOK_MS = 2 * 60000;
/** The page a file of the gates is a live record of (its data or its small picture), else null. Pure. */
export const pageOf = (file) => { const m = /(?:^|\/)stardust\/replica\/gates\/(?:all-\d+\/([^/]+)|([^/]+)-\d+)\/baseline\.(?:json|(?:[^/]*\.)?px)$/.exec(file); return m ? m[1] || m[2] : null; };
// no lock: the run may commit at the same moment
const git = (cwd, ...args) => new Promise((ok) => { execFile('git', ['--no-optional-locks', ...args], { cwd, timeout: 30000, maxBuffer: 1 << 28 }, (e, out) => ok(e ? null : out)); });
/** → { open: Map(page → ms, when its oldest such file was written), here: pages not committed, unsent: pages committed and not pushed }, or null without a repository. A repository without a server: only the first is asked. */
export async function unsafe(cwd = process.cwd()) {
  const status = await git(cwd, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', GATES); if (status === null) return null;
  const sent = (await git(cwd, 'remote')) || ''; const log = sent.trim() ? await git(cwd, 'log', 'HEAD', '--not', '--remotes', '--name-only', '--no-renames', '--format=', '-z', '--', GATES) : ''; // null before the first commit
  const open = new Map(); const pages = (files) => {
    const all = new Set(); for (const f of files) { const p = pageOf(f); if (!p) continue; let at; try { at = statSync(join(cwd, f.slice(f.indexOf(GATES)))).mtimeMs; } catch { continue; /* taken away meanwhile: nothing that could be lost */ } all.add(p); open.set(p, Math.min(open.get(p) ?? Infinity, at)); } return all;
  };
  const here = pages(status.split('\0').filter(Boolean).map((l) => l.slice(3))); const unsent = pages((log || '').split(/[\0\n]/).filter(Boolean)); return { open, here: here.size, unsent: [...unsent].filter((p) => !here.has(p)).length };
}
/** The line, or null when it is not time for it. Pure. */
export function safeLine(u, now = Date.now()) {
  if (!u || !u.open.size) return null; const min = Math.floor((now - Math.min(...u.open.values())) / 60000); if (u.open.size < PAGES && min * 60000 < OLD_MS) return null;
  const what = [[u.here, 'not committed'], [u.unsent, 'committed and not pushed']].filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(', ');
  return `NOW: the live records of ${u.open.size} page(s) are on this machine alone (${what}; the oldest for ${min} min): ${u.open.size > PAGES ? `commit them in groups of ${PAGES} pages and push after each group` : 'commit stardust/ and push'}. If the machine is lost, these pages are loaded from the live site again. A page is about 3 MB, and a push may be cut off after two minutes`;
}
let looked = 0;
/** Called after every page: looks every two minutes at most, prints the line or nothing. Never throws. */
export async function remind(cwd = process.cwd(), say = console.log, now = Date.now()) { // eslint-disable-line no-console
  const told = join(cwd, TOLD); const last = () => (existsSync(told) ? statSync(told).mtimeMs : 0);
  try {
    if (now - looked < LOOK_MS || now - last() < AGAIN_MS) return false; looked = now; const line = safeLine(await unsafe(cwd), now); if (!line || now - last() < AGAIN_MS) return false;
    mkdirSync(dirname(told), { recursive: true }); writeFileSync(told, ''); say(line); return true;
  } catch { return false; }
}
