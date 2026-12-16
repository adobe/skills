/**
 * deploy/publish-guard.mjs — the publish guard of replica's extend pass, one copy for the two scripts that write
 * documents: deploy-batch.mjs (what it sends) and localize-links.mjs (what it rewrites). Library, no CLI.
 *
 *   publishGuard(content)  → null, or { file, allow, openingFile } where `allow` is the Set of DA paths
 *                            (`/visit/index`) listed in <content>/.deploy-allow (`extend-roster.mjs publish` writes
 *                            it). A caller touches only the documents `allow` lists. `openingFile` is the open
 *                            pass's opening.paths, or null when no pass is open.
 *   openingDocuments(guard) → the Set of content file paths (`/visit/index.html`) that existed when the pass opened,
 *                            or null when no pass is open. Throws when the pass's opening.paths is missing.
 *   openPassOf(content)    → the track of the open extend pass (`x1`), or null: a replica `extend start` with a track
 *                            and no `extend end` in the project's run ledger. The project is the nearest directory,
 *                            at or above <content>, that holds stardust/status.jsonl.
 *
 * It fails closed. It throws when the ledger shows more than one pass open. It throws when a pass is open and
 * <content> is not a directory directly under the project: a sub-directory of the content tree, or a copy further
 * down, holds no guard and would send older documents.
 * It throws when a pass is open and the guard file is missing. It also throws when the pass the guard
 * names (its `# pass x1` line, which `publish` writes) is not the open one: a guard left by an earlier pass, or one
 * that names no pass while a pass is open, authorizes nothing. No guard file and no open pass: null, and the caller
 * behaves as it always did.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * The track of the open extend pass in a run ledger (JSON lines), or null. A line that is not JSON is skipped; a
 * track is read in lower case, as ledger.mjs writes it. Throws when more than one pass is open, or one without a
 * track: the ledger then does not say which pass may publish. Pure.
 */
export function openExtendPass(ledgerText) {
  const open = new Set();
  for (const raw of String(ledgerText).split('\n')) {
    let l;
    try { l = JSON.parse(raw); } catch { continue; }
    if (!l || l.skill !== 'stardust:replica' || l.phase !== 'extend') continue;
    const track = String(l.track ?? '').trim().toLowerCase();
    if (l.event === 'start') open.add(track);
    if (l.event === 'end') open.delete(track);
  }
  // ledger.mjs writes `extend start` without a track when --track is missing or blank: a pass is open then, and no guard can name it
  if (open.has('')) throw new Error('an extend pass was opened without a track — nothing was sent or written; close it with `ledger.mjs replica extend end`, then open the pass again with --track x<N>');
  if (open.size > 1) throw new Error(`more than one extend pass is open (${[...open].sort().join(', ')}) — nothing was sent or written; close the earlier pass with its \`extend end\` line first`);
  return [...open][0] || null;
}

const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
const ledgerOf = (root) => join(root, 'stardust', 'status.jsonl');

// The project a content directory belongs to: the nearest directory, at or above it, that holds the run ledger. Its
// real path is walked first (where the documents are), then the path as given (a content/ linked out of its project).
function projectOf(content) {
  for (const start of new Set([real(content), resolve(content)])) {
    for (let d = start; ; d = dirname(d)) {
      if (existsSync(ledgerOf(d))) return d;
      if (dirname(d) === d) break;
    }
  }
  return null;
}

// { open, root }: the open pass of the project of `content`. Throws when a pass is open and `content` is not a
// directory directly under that project: the guard lives in the content directory, so a sub-directory of it, or a
// copy further down, would be read as unguarded.
function passOf(content) {
  const root = projectOf(content);
  const open = root ? openExtendPass(readFileSync(ledgerOf(root), 'utf8')) : null;
  const under = () => [real(content), resolve(content)].some((c) => real(dirname(c)) === real(root));
  if (open && !under()) throw new Error(`extend pass ${open} is open (${ledgerOf(root)}) and ${content} is not a directory directly under that project — nothing was sent or written; name the project's content directory, the one that holds .deploy-allow`);
  return { open, root };
}

export const openPassOf = (content) => passOf(content).open;

export function publishGuard(content) {
  const file = join(content, '.deploy-allow');
  const { open, root } = passOf(content);
  const where = root ? ` (${ledgerOf(root)})` : '';
  const fix = open ? `run extend-roster.mjs publish --pass stardust/replica/extend/${open} first` : 'delete it';
  if (!existsSync(file)) {
    if (open) throw new Error(`extend pass ${open} is open${where} and ${file} is missing — nothing was sent or written; ${fix}`);
    return null;
  }
  const lines = readFileSync(file, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  const owner = (lines.find((l) => l.startsWith('# pass ')) || '').slice('# pass '.length);
  if (owner !== (open || '')) throw new Error(`${file} ${owner ? `belongs to extend pass ${owner}` : 'names no pass'}, but ${open ? `pass ${open} is open` : 'no extend pass is open'}${where} — nothing was sent or written; ${fix}`);
  return { file, allow: new Set(lines.filter((l) => !l.startsWith('#'))), openingFile: open ? join(root, 'stardust', 'replica', 'extend', open, 'opening.paths') : null };
}

export function openingDocuments(guard) {
  if (!guard || !guard.openingFile) return null;
  if (!existsSync(guard.openingFile)) throw new Error(`${guard.openingFile} is missing — nothing was sent or written; it says which documents existed when the pass opened, and it is never made again`);
  return new Set(readFileSync(guard.openingFile, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean).map((l) => (l.startsWith('/') ? l : `/${l}`)));
}
