/**
 * true-counts.mjs — how far a site of more than 150 pages has come, in numbers the scripts have counted themselves: `counts` in stardust/rollout/progress.json,
 * beside the run's own `units`. Whoever follows a run sees captures and verdicts there that leave no other trace for hours; no page type is finished meanwhile.
 *   counts.captured  { pages, pictures, of }   pages that have their live pictures at every width, and the pictures (freeze)
 *   counts.judged    { pages, passed, of }     pages with a verdict that stands, and those that pass (check)
 * Written only when a page was taken or judged and a number differs: no time, no sign of life. A number can fall, when pictures are lost or shared code changes.
 * `of` = the pages of the site, also while the run's list still has only the first part of them (lib/large.mjs siteSize). Up to 150 pages nothing is written: the file is the run's own there.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const { LARGE } = await import((['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))).href);
export const PROGRESS = 'stardust/rollout/progress.json';
/** → was it written? A file that cannot be read is left alone. */
export function putCounts(part, numbers, file = PROGRESS) {
  if (!(numbers.of > LARGE)) return false; let doc = {};
  if (existsSync(file)) { try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch { return false; } if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false; }
  if (JSON.stringify((doc.counts || {})[part]) === JSON.stringify(numbers)) return false;
  mkdirSync(dirname(file), { recursive: true }); const t = `${file}.${process.pid}.tmp`; writeFileSync(t, `${JSON.stringify({ ...doc, counts: { ...doc.counts, [part]: numbers } }, null, 2)}\n`); renameSync(t, file); return true;
}
/** Counts captures: `here(slug, width)` = is that live picture there? Asked for all once, then for the page that was taken. size() = the pages of the site, asked each time: it can become known meanwhile. → taken(slug) */
export function captures(pages, widths, here, file = PROGRESS, size = () => pages.length) {
  const have = new Map(); const look = (slug) => have.set(slug, widths.filter((w) => here(slug, w)).length); let all = false;
  return (slug) => { const of = size(); if (!(of > LARGE)) return false; if (!all) { pages.forEach((p) => look(p.slug)); all = true; } look(slug); const n = [...have.values()]; return putCounts('captured', { pages: n.filter((x) => x === widths.length).length, pictures: n.reduce((a, b) => a + b, 0), of }, file); };
}
/** Counts verdicts: rows = the check's own (pageRow), pending ones included; slugs = the run's list, of = the pages of the site. */
export function verdicts(rows, slugs, file = PROGRESS, of = slugs.size) {
  const l = rows.filter((r) => slugs.has(r.slug)); return putCounts('judged', { pages: l.filter((r) => !r.pending).length, passed: l.filter((r) => r.pass).length, of }, file);
}
