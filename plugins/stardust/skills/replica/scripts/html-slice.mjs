#!/usr/bin/env node
/**
 * skills/replica/scripts/html-slice.mjs — one element of a captured page
 * (header, footer, main, a component by class or id), attributes stripped to
 * the structural few, scripts/styles/inline SVG removed, output capped.
 *
 * Why: reading a captured page to lift its structure is legitimate; reading
 * the whole 125k-character file is not, and neither is the recorded
 * substitute — `node -e` with indexOf('<header') … indexOf('</header>') and a
 * hand-written attribute stripper, five times in one session (2026-09-18),
 * each pasting 9–17k characters into the agent's context. This is that
 * script, once, bounded.
 *
 * Usage:
 *   node html-slice.mjs <file.html> <selector> [--all] [--text] [--count]
 *                       [--outline <depth>] [--keep-attrs class,id,href,src,alt] [--max-chars <n>=6000, 12000 with --outline]
 *   selector: tag | .class | #id | tag.class      (first match unless --all)
 *
 * --outline prints the nesting down to <depth>: tag, class, id and the start of the text, one line an element; neighbours of the
 * same kind are one line with their number, and only the first is opened: how a long page is built, before its parts are read.
 * --text prints the element's text content only (block boundaries as line
 * breaks). Exit 0 = printed, 2 = no match, 125 = usage (bad selector, unknown
 * flag, or a value flag — --outline, --keep-attrs, --max-chars — followed by nothing or
 * by another --flag: the flag is named, never swallowed as the value).
 */

/* eslint-disable no-restricted-syntax, brace-style, object-curly-newline, max-len */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

const HELP = 'Usage: node html-slice.mjs <file.html> <tag|.class|#id|tag.class> [--all] [--text] [--count] [--outline <depth>] [--keep-attrs a,b] [--max-chars <n>]';
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const BLOCK = 'div|section|header|footer|nav|main|article|aside|ul|ol|li|p|h[1-6]|picture|figure|figcaption|table|tr|form|button|blockquote|dl|dt|dd';
export const DEFAULT_KEEP = ['class', 'id', 'href', 'src', 'alt', 'role', 'aria-label', 'type'];

export function parseSelector(sel) {
  const m = String(sel).match(/^([a-zA-Z][\w-]*)?(?:\.([\w-]+))?(?:#([\w-]+))?$/);
  if (!m || !sel) throw new Error(`selector must be tag, .class, #id or tag.class — got "${sel}"`);
  return { tag: m[1] ? m[1].toLowerCase() : null, cls: m[2] || null, id: m[3] || null };
}

function attr(attrs, name) { const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i')); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; }

export function findElements(html, { tag, cls, id }, { all = false } = {}) {
  const open = /<([a-zA-Z][\w-]*)\b([^>]*)>/g;
  const found = [];
  let m;
  while ((m = open.exec(html))) {
    const t = m[1].toLowerCase();
    if (tag && t !== tag) continue;
    if (cls && !(attr(m[2], 'class') || '').split(/\s+/).includes(cls)) continue;
    if (id && attr(m[2], 'id') !== id) continue;
    const start = m.index;
    let end;
    if (VOID.has(t) || m[2].trimEnd().endsWith('/')) end = open.lastIndex;
    else {
      const walk = new RegExp(`<(/?)${t}\\b[^>]*>`, 'gi');
      walk.lastIndex = open.lastIndex;
      let depth = 1; let w; end = html.length;
      while ((w = walk.exec(html))) { if (w[1]) depth -= 1; else if (!w[0].trimEnd().endsWith('/>')) depth += 1; if (depth === 0) { end = walk.lastIndex; break; } }
    }
    found.push({ start, end, tag: t, html: html.slice(start, end) });
    if (!all) break;
    open.lastIndex = Math.max(open.lastIndex, m.index + 1);
  }
  return found;
}

export function clean(fragment, { keep = DEFAULT_KEEP, text = false } = {}) {
  let s = fragment
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '<svg/>');
  if (text) return s.replace(new RegExp(`</?(?:${BLOCK}|br)\\b[^>]*>`, 'gi'), '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  s = s.replace(/<([a-zA-Z][\w-]*)\b([^>]*?)(\/?)>/g, (_, t, attrs, slash) => {
    const kept = keep.map((k) => { const v = attr(attrs, k); return v === null ? null : `${k}="${v.length > 80 ? `${v.slice(0, 77)}…` : v}"`; }).filter(Boolean);
    return `<${t}${kept.length ? ` ${kept.join(' ')}` : ''}${slash}>`;
  });
  return s.replace(/\s+/g, ' ').replace(new RegExp(`\\s*<(${BLOCK})\\b`, 'gi'), '\n<$1').replace(new RegExp(`\\s*</(${BLOCK})>`, 'gi'), '</$1>\n').replace(/\n{2,}/g, '\n').trim();
}

/** The nesting of a fragment down to `depth`, one line an element; neighbours of the same kind are folded into one line. */
export function outline(fragment, depth) {
  const root = { name: '', kids: [], text: '' }; const open = [root];
  for (const [, close, tag, attrs, self, text] of clean(fragment, { keep: ['class', 'id'] }).matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g)) {
    if (text !== undefined) open.forEach((n) => { if (n.text.length < 70) n.text += text; });
    else if (close) { const i = open.findLastIndex((n) => n.tag === tag); if (i > 0) open.length = i; } else {
      const id = attr(attrs, 'id'); const cls = attr(attrs, 'class'); const n = { tag, name: `${tag}${id ? `#${id}` : ''}${cls ? `.${cls.trim().split(/\s+/).join('.')}` : ''}`, kids: [], text: '' };
      open.at(-1).kids.push(n); if (!self && !VOID.has(tag.toLowerCase())) open.push(n);
    }
  }
  const out = []; const print = (n, level, said) => {
    for (let i = 0, k = 1; i < n.kids.length; i += k) {
      const x = n.kids[i]; for (k = 1; n.kids[i + k]?.name === x.name;) k += 1; const t = x.text.replace(/\s+/g, ' ').trim();
      out.push(`${'  '.repeat(level)}${x.name}${k > 1 ? ` ×${k}` : ''}${t && t !== said ? ` "${t.length > 69 ? `${t.slice(0, 69)}…` : t}"` : ''}`); if (level + 1 < depth) print(x, level + 1, t);
    }
  }; print(root, 0); return out.join('\n');
}

function cli(argv) {
  const rest = argv.slice(2);
  if (!rest.length || rest.includes('--help') || rest.includes('-h')) { console.log(HELP); return rest.length ? 0 : 125; }
  const o = { file: null, sel: null, all: false, text: false, count: false, outline: 0, keep: DEFAULT_KEEP, maxChars: null };
  // A value flag followed by nothing or by another --flag is a usage error naming the flag (125).
  const need = (i, flag) => { if (i + 1 >= rest.length || rest[i + 1].startsWith('--')) throw new Error(`${flag} needs a value\n${HELP}`); return rest[i + 1]; };
  try {
    for (let i = 0; i < rest.length; i += 1) {
      const a = rest[i];
      if (a === '--all') o.all = true;
      else if (a === '--text') o.text = true;
      else if (a === '--count') o.count = true;
      else if (a === '--keep-attrs') { o.keep = need(i, a).split(',').map((s) => s.trim()).filter(Boolean); i += 1; }
      else if (a === '--outline') { o.outline = Number(need(i, a)); i += 1; if (!Number.isInteger(o.outline) || o.outline < 1) throw new Error('--outline needs a whole number'); }
      else if (a === '--max-chars') { o.maxChars = Number(need(i, a)); i += 1; }
      else if (a.startsWith('--')) throw new Error(`unknown flag ${a}\n${HELP}`);
      else if (!o.file) o.file = a;
      else if (!o.sel) o.sel = a;
      else throw new Error(`unexpected argument ${a}\n${HELP}`);
    }
    if (!o.file || !o.sel) throw new Error(`need <file.html> and a selector\n${HELP}`);
    if (o.maxChars !== null && !(Number.isFinite(o.maxChars) && o.maxChars >= 1)) throw new Error('--max-chars needs a positive number');
    const sel = parseSelector(o.sel); // the outline of a long page needs more room than one of its parts
    o.maxChars ??= o.outline ? 12000 : 6000;
    let html; try { html = readFileSync(o.file, 'utf8'); } catch (e) { console.error(`html-slice: cannot read ${o.file}: ${e.message}`); return 1; }
    const els = findElements(html, sel, { all: o.all || o.count });
    if (o.count) { console.log(`${o.file}: ${els.length} element(s) match ${o.sel}`); return els.length ? 0 : 2; }
    if (!els.length) { console.error(`html-slice: no element matches ${o.sel} in ${o.file} (${html.length} chars)`); return 2; }
    for (const el of els) {
      const out = o.outline ? outline(el.html, o.outline) : clean(el.html, { keep: o.keep, text: o.text });
      console.log(`${o.file} <${el.tag}> at ${el.start}–${el.end} (${el.html.length} chars raw, ${out.length} cleaned)`);
      console.log(out.length > o.maxChars ? `${out.slice(0, o.maxChars)}\n… truncated at ${o.maxChars} of ${out.length} chars — narrow the selector, use --outline or --text, or raise --max-chars` : out);
    }
    return 0;
  } catch (e) { console.error(`html-slice: ${e.message}`); return 125; }
}

// Main-module guard by REAL path: node resolves the entry's symlinks for import.meta.url but leaves process.argv[1]
// as typed, so a symlinked checkout or temp dir (e.g. /var → /private/var) would otherwise make the CLI a silent no-op.
function isMainModule(metaUrl) {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try { return realpathSync(argv1) === fileURLToPath(metaUrl); } catch { return false; }
}
if (isMainModule(import.meta.url)) process.exitCode = cli(process.argv);
