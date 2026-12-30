/* eslint-disable max-len */
/* global document */
/**
 * skills/replica/scripts/live-sheets.mjs — the style sheets of a live page, kept while it is frozen: from the answers the browser got for it, without a request of its own.
 * Before, only a sheet that somebody saved by hand was there, so what the source does under the pointer, on focus or between two widths was mostly a guess.
 * A sheet lies once per content in stardust/current/assets/css/; baseline.json of each page and width lists its sheets in `sheets`: [{ at, file }], `at` = its address without the
 * query, which can hold a key (its sum stands instead), or 'style' for a style element that a script filled. A library: stitch-shot.mjs saves, page-file.mjs reads. No CLI.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export const SHEETS_DIR = 'stardust/current/assets/css'; const LARGEST = 3_000_000; // characters: more is no style sheet
const sum = (t) => createHash('sha256').update(t).digest('hex').slice(0, 8);
/** An address as the list has it. Pure. */
export function sheetAt(href, base) { try { const u = new URL(href, base); return /^https?:$/.test(u.protocol) ? `${u.host}${u.pathname}${u.search ? `?${sum(u.search)}` : ''}` : null; } catch { return null; } }
/** Listens from before the page is opened. → { all() → [{ at, css }] of the page itself, not of a frame in it, in the order of their answers }. */
export function watchSheets(page) {
  const got = []; page.on('response', (r) => {
    try { if (r.request().resourceType() !== 'stylesheet' || r.frame() !== page.mainFrame() || !r.ok()) return; } catch { return; }
    const at = sheetAt(r.url()); if (at) got.push(r.text().then((css) => ({ at, css })).catch(() => null)); // it left the page meanwhile: no text any more
  });
  return { all: async () => (await Promise.all(got)).filter((s) => s && s.css.trim() && s.css.length <= LARGEST) };
}
/** Runs IN THE PAGE: the rules of the style elements without text and of the sheets a script adopted, which no saved page holds → [text]. */
export function scriptedInPage() {
  const text = (s) => { try { return [...s.cssRules].map((r) => r.cssText).join('\n'); } catch { return ''; } }; const empty = [...document.styleSheets].filter((s) => s.ownerNode && s.ownerNode.localName === 'style' && !s.ownerNode.textContent.trim());
  // not the one that holds the page still for its picture (stitch-shot.mjs), nor another of ours
  return [...empty, ...(document.adoptedStyleSheets || []).filter((s) => s !== document.__sdFreeze)].map(text).filter((t) => t && !/data-sd-/.test(t));
}
/** list = [{ at, css }] → the same as [{ at, file }], each written once per content. */
export function saveSheets(dir, list) {
  mkdirSync(dir, { recursive: true }); const out = new Map();
  for (const { at, css } of list) {
    const name = at === 'style' ? 'style' : basename(at.split('?')[0]).replace(/\.css$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'sheet'; const file = `${name}.${sum(css)}.css`; const to = join(dir, file);
    if (!existsSync(to)) { const part = `${to}.${process.pid}`; writeFileSync(part, css); renameSync(part, to); } out.set(`${at} ${file}`, { at, file });
  }
  return [...out.values()];
}
