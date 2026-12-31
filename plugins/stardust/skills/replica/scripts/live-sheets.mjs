/* eslint-disable max-len */
/* global document */
/**
 * skills/replica/scripts/live-sheets.mjs — the style sheets of a live page, kept while it is frozen: from the answers the browser got for it, without a request of its own.
 * Before, only a sheet that somebody saved by hand was there, so what the source does under the pointer, on focus or between two widths was mostly a guess.
 * A sheet lies once per content in stardust/current/assets/css/; baseline.json of each page and width lists its sheets in `sheets`: [{ at, file }], `at` = its address without the
 * query, which can hold a key (its sum stands instead), or 'style' for a style element that a script filled. The same for the font files the page loads: once per name and content in
 * stardust/current/assets/fonts/, in the list `fontFiles`: [{ at, file, face }], face = family, weight and style as the page's own @font-face rules give them to that address.
 * A library: stitch-shot.mjs saves, page-file.mjs reads, check-once.mjs counts. No CLI.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export const SHEETS_DIR = 'stardust/current/assets/css'; export const FONTS_DIR = 'stardust/current/assets/fonts'; const LARGEST = 3_000_000; // characters or bytes: more is no style sheet, and no font for a page
const WAIT_MS = 4000; // so long the freeze waits for all of them together: one whose answer never ends is not kept, and page-file.mjs names it as missing
const sum = (t) => createHash('sha256').update(t).digest('hex').slice(0, 8);
/** An address as the list has it. Pure. */
export function sheetAt(href, base) { try { const u = new URL(href, base); return /^https?:$/.test(u.protocol) ? `${u.host}${u.pathname}${u.search ? `?${sum(u.search)}` : ''}` : null; } catch { return null; } }
/** Listens from before the page is opened. → { all(ms) → [{ at, css }], fonts(ms) → [{ at, bytes }] } of the page itself, not of a frame in it, in the order of their answers; never later than after `ms`. */
export function watchSheets(page) {
  const got = []; const fonts = []; page.on('response', (r) => {
    let type; try { type = r.request().resourceType(); if (!['stylesheet', 'font'].includes(type) || r.frame() !== page.mainFrame() || !r.ok()) return; } catch { return; }
    const at = sheetAt(r.url()); if (!at) return; const s = { at }; (type === 'font' ? fonts : got).push(s); s.read = (type === 'font' ? r.body() : r.text()).then((x) => { s.is = x; }, () => {}); // it left the page meanwhile: no content any more
  });
  const read = async (list, ms) => {
    let timer; await Promise.race([Promise.all(list.map((s) => s.read)), new Promise((ok) => { timer = setTimeout(ok, ms); })]); clearTimeout(timer); return list.filter((s) => s.is && s.is.length <= LARGEST);
  };
  return { all: async (ms = WAIT_MS) => (await read(got, ms)).filter((s) => s.is.trim()).map((s) => ({ at: s.at, css: s.is })), fonts: async (ms = WAIT_MS) => (await read(fonts, ms)).filter((s) => fontKind(s.is)).map((s) => ({ at: s.at, bytes: s.is })) };
}
/** What kind of font file these bytes are, by their first four; '' = none (an error page). Pure. */
export function fontKind(bytes) { return { wOF2: 'woff2', wOFF: 'woff', OTTO: 'otf', true: 'ttf', '\0\x01\0\0': 'ttf' }[Buffer.from(bytes.subarray(0, 4)).toString('latin1')] || ''; }
/** The faces that @font-face rules give to an address: sheets = [{ at, css }], at = the sheet's own address. → Map(address → ['Family 700 italic']). Pure. */
export function facesOf(sheets) {
  const out = new Map();
  for (const { at, css } of sheets) for (const [, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const of = (name) => (new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([^;]+)`, 'i').exec(body)?.[1] || '').trim().replace(/^(["'])(.*)\1$/, '$2'); if (!of('font-family')) continue;
    const face = [of('font-family'), of('font-weight') || '400', of('font-style')].filter((x) => x && x !== 'normal').join(' ');
    for (const [, , href] of body.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)) { const to = sheetAt(href, `https://${at}`); if (to) out.set(to, [...new Set([...(out.get(to) || []), face])]); }
  }
  return out;
}
/** Runs IN THE PAGE: the @font-face rules of its style elements, which no answer holds → [text]. */
export function facesInPage() { return [...document.styleSheets].filter((s) => !s.href).map((s) => { try { return [...s.cssRules].filter((r) => r.type === 5).map((r) => r.cssText).join('\n'); } catch { return ''; } }).filter(Boolean); }
/** Runs IN THE PAGE: the rules of the style elements without text and of the sheets a script adopted, which no saved page holds → [text]. */
export function scriptedInPage() {
  const text = (s) => { try { return [...s.cssRules].map((r) => r.cssText).join('\n'); } catch { return ''; } }; const empty = [...document.styleSheets].filter((s) => s.ownerNode && s.ownerNode.localName === 'style' && !s.ownerNode.textContent.trim());
  // not the one that holds the page still for its picture (stitch-shot.mjs), nor another of ours
  return [...empty, ...(document.adoptedStyleSheets || []).filter((s) => s !== document.__sdFreeze)].map(text).filter((t) => t && !/data-sd-/.test(t));
}
const writeOnce = (to, content) => { if (existsSync(to)) return; const part = `${to}.${process.pid}`; writeFileSync(part, content); renameSync(part, to); };
/** list = [{ at, bytes }], faces = facesOf() → [{ at, file, face }], each written once per name and content. */
export function saveFonts(dir, list, faces = new Map()) {
  if (list.length) mkdirSync(dir, { recursive: true }); const out = new Map();
  for (const { at, bytes } of list) {
    const name = basename(at.split('?')[0]).replace(/\.(woff2?|[ot]tf)$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'font'; const file = `${name}.${sum(bytes)}.${fontKind(bytes)}`;
    writeOnce(join(dir, file), bytes); const face = (faces.get(at) || []).join(', '); out.set(`${at} ${file}`, { at, file, ...(face ? { face } : {}) });
  }
  return [...out.values()];
}
/** list = [{ at, css }] → the same as [{ at, file }], each written once per content. */
export function saveSheets(dir, list) {
  mkdirSync(dir, { recursive: true }); const out = new Map();
  for (const { at, css } of list) {
    const name = at === 'style' ? 'style' : basename(at.split('?')[0]).replace(/\.css$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'sheet'; const file = `${name}.${sum(css)}.css`;
    writeOnce(join(dir, file), css); out.set(`${at} ${file}`, { at, file });
  }
  return [...out.values()];
}
/** lists = the `sheets` (or, what = 'font file', the `fontFiles`) of the captures. → how many files that are and how large, for the last line of a freeze; '' without any. */
export function sheetsKept(dir, lists, what = 'style sheet') {
  const files = [...new Set(lists.flatMap((l) => (l || []).map((s) => s.file)))]; if (!files.length) return '';
  const size = files.reduce((n, f) => { try { return n + statSync(join(dir, f)).size; } catch { return n; } }, 0); return `; ${files.length} ${what}${files.length > 1 ? 's' : ''} of the live pages kept${what === 'style sheet' ? '' : ` in ${dir}`}, ${Math.ceil(size / 1024)} KB`;
}
