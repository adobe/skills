/* eslint-disable max-len */
/**
 * refused.mjs — a page that the live site refuses by itself: a plain 403 on it, while another page was given right afterwards (stardust/scripts/lib/live-stop.mjs). Members
 * only, for example. It is not loaded again in the run. Nobody can build or judge it: it is no open work of the run, it never counts as passed, and it is not gone. The owner
 * decides. Read by record-delivery.mjs and close-run.mjs.
 */
import { existsSync, readFileSync } from 'node:fs';

const { barredPages } = await import((['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))).href);
const bare = (url) => String(url).split(/[?#]/)[0];
const pagesOf = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')).pages || []; } catch { return []; } };
/** → Map slug → { url, path, marker, at } of the listed pages that are refused; `passed` = slugs that were captured and passed before. */
export function refusedRows({ state = 'stardust/state.json', passed = new Set() } = {}) {
  const by = new Map(barredPages().map((r) => [bare(r.url), r])); return new Map(pagesOf(state).filter((p) => p && p.url && by.has(bare(p.url)) && !passed.has(p.slug)).map((p) => [p.slug, { ...by.get(bare(p.url)), path: new URL(p.url).pathname }]));
}
/** What close-run says. → { count, report: [line], owner: [{ text, todo }] }. Pure. */
export function refusedLines(rows) {
  const l = [...rows.values()]; if (!l.length) return { count: 0, report: [], owner: [] }; const some = `${l.slice(0, 12).map((r) => r.path).join(', ')}${l.length > 12 ? `, and ${l.length - 12} more` : ''}`;
  return { count: l.length, report: [`${l.length} page(s) are refused by the live site, which gives others. They are not built, not checked and not counted as passed: ${l.slice(0, 12).map((r) => `${r.path} (${r.marker}, ${r.at.slice(0, 16).replace('T', ' ')} UTC)`).join('; ')}${l.length > 12 ? `; and ${l.length - 12} more` : ''}`],
    owner: [{ page: l[0].path, text: `the live site refuses ${l.length} page(s) to everybody without a sign-in, or to this machine: ${some}`, todo: 'say whether they belong to the new site, and give their content or access to it if so' }] };
}
