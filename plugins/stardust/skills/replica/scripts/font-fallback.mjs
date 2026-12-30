#!/usr/bin/env node
/**
 * skills/replica/scripts/font-fallback.mjs — the substitutes for the site's fonts: a system font set to the width and the
 * line of the real one, so that nothing moves when the real one arrives. Measured from the font files, one per weight and
 * style. Loads no page; seconds.
 *
 * Usage: node font-fallback.mjs [<styles folder>] [--write <file.css>]
 *   <styles folder>   default styles: every @font-face in its *.css whose file lies in the project
 *   --write           put them into this file (styles/styles.css: they have to be there from the start), in place of those
 *                     of the same name in it that have only local() sources; others stay and are named. Without it they are
 *                     printed
 *
 * Run it once the site's fonts stand in styles/fonts.css, and again when one is added. A substitute is called as the font
 * stacks call it (the name after the font's own that ends in "fallback"), or <font>-fallback. The stacks that lack it are
 * named: a substitute nobody asks for does nothing. Widths are taken over the words the live pages draw in that font
 * (stardust/replica/gates/all-<width>/<slug>/live-snapshot.json), then over content/, then over a plain sentence.
 * A font without letters (icons) gets none. Exit 0 = written or printed, 1 = no font, or no system font to measure with.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const near = (...at) => at.map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
await import(near('../../stardust/scripts/printed.mjs', '../stardust/printed.mjs')).then((m) => m.count(import.meta.url), () => {}); // how much this call prints
const { helpAndExit, isMain } = await import(near('../../spec/scripts/lib.mjs', '../spec/lib.mjs').href);

const PLAIN = 'The quick brown fox jumps over the lazy dog. She had a good look at the page and then read on for another hour about the places they went to in the summer.';
const ENOUGH = 300; const MOST = 20000; // letters: fewer say little about a font, more change nothing
/** The system fonts, and beside each the one of the same widths on Linux: the browser that checks the page has no other. The plain cut stands last, so that no face stays without a source. */
const SYSTEM = { sans: ['Arial', 'Arial', 'Liberation Sans', 'LiberationSans'], serif: ['Times New Roman', 'TimesNewRomanPS', 'Liberation Serif', 'LiberationSerif'] };
export const sources = (kind, bold, italic) => {
  const [win, ps, lin, lps] = SYSTEM[kind]; const cut = [bold && 'Bold', italic && 'Italic'].filter(Boolean);
  const plain = [win, `${ps}MT`, lin, lps]; const own = [[win, ...cut].join(' '), `${ps}-${cut.join('')}MT`, [lin, ...cut].join(' '), `${lps}-${cut.join('')}`];
  return [...(cut.length ? own : []), ...plain].map((n) => `local('${n}')`).join(', ');
};
const blocks = (css) => [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)]; const plainCss = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const value = (t, k) => new RegExp(`(?:^|[;{\\s])${k}\\s*:\\s*([^;]+)`).exec(t)?.[1].trim(); const bare = (n) => n.trim().replace(/^['"]|['"]$/g, '');
const weights = (w) => { const v = (w || '400').split(/\s+/).map((x) => ({ normal: 400, bold: 700 }[x] ?? Number(x))); return v.length > 1 ? v : [v[0], v[0]]; };

/** The faces to stand in for: → [{ family, style, from, to, weight (measured at), css (as declared), url }]. A variable font gets two, one for its plain and one for its bold half; of the parts of one font (unicode-range) the one with the Latin letters counts. */
export function facesOf(css) {
  const out = []; for (const [, t] of blocks(plainCss(css))) {
    const url = /url\(\s*['"]?([^'")]+)/.exec(value(t, 'src') || '')?.[1]; if (!url) continue; const range = value(t, 'unicode-range');
    if (range && !range.split(',').some((r) => { const [a, b = a] = r.trim().replace(/^U\+/i, '').split('-').map((x) => parseInt(x.replace(/\?/g, '0'), 16)); return a <= 0x61 && 0x61 <= Math.max(b, a); })) continue;
    const [from, to] = weights(value(t, 'font-weight')); const family = bare(value(t, 'font-family') || ''); const style = /italic|oblique/.test(value(t, 'font-style') || '') ? 'italic' : 'normal'; const base = { family, style, url, own: `${from} ${to}` };
    const halves = from < 600 && to >= 600 ? [{ from, to: 599, weight: Math.max(from, 400) }, { from: 600, to, weight: Math.min(to, 700) }] : [{ from, to, weight: Math.min(to, Math.max(from, from < 600 ? 400 : 700)) }];
    for (const h of halves) if (!out.some((f) => f.family === family && f.style === style && f.from === h.from && f.to === h.to)) out.push({ ...base, ...h });
  } return out;
}
/** What the stacks say of a font: its substitute's name, serif or not, and the stacks without it. */
export function stacksOf(css, family) {
  const all = [...plainCss(css).replace(/@font-face\s*\{[^}]*\}/g, '').matchAll(/([\w-]*font(?:-family)?[\w-]*)\s*:\s*([^;{}]+)/g)].map(([, prop, v]) => ({ prop, names: v.split(',').map(bare) })).filter((s) => s.names.some((n) => n.toLowerCase().endsWith(family.toLowerCase()) && (n.length === family.length || /[\d\s"']/.test(n.at(-family.length - 1)))));
  const told = all.flatMap((s) => s.names).find((n) => /fallback$/i.test(n) && n.toLowerCase().replace(/[^a-z\d]/g, '').startsWith(family.toLowerCase().replace(/[^a-z\d]/g, '').slice(0, 4))) || (all.flatMap((s) => s.names).find((n) => /fallback$/i.test(n)));
  return { name: told || `${family.toLowerCase().replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '')}-fallback`, serif: all.length > 0 && all.every((s) => s.names.at(-1) === 'serif'), lack: all.filter((s) => !s.names.some((n) => /fallback$/i.test(n))).map((s) => `${s.prop}: ${s.names.join(', ')}`) };
}
/** The words as the page shows them (text-transform): capitals are wider, and by another measure in every font. */
const shown = (t, how) => (how === 'uppercase' ? t.toUpperCase() : how === 'lowercase' ? t.toLowerCase() : how === 'capitalize' ? t.replace(/(^|[\s("'“‘[-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : t);
/** The words a live record draws in each font: `<family>|<weight>` → text. */
export function wordsOf(snaps) {
  const out = new Map(); for (const s of snaps) { const walk = (n, id) => { if (typeof n === 'string') { const d = s.nodes?.[id]; const t = shown(n.replace(/\s+/g, ' ').trim(), d?.tt); if (d?.ff && t) { const k = `${d.ff.toLowerCase()}|${d.fw}`; out.set(k, `${out.get(k) || ''} ${t}`.slice(0, MOST)); } } else if (Array.isArray(n)) n.slice(3).forEach((x) => walk(x, n[2])); }; (s.dom || []).forEach((n) => walk(n, null)); } return out;
}
const pct = (n) => `${Math.round(n * 10) / 10}%`;
export const face = (f) => `@font-face {\n  font-family: ${/^[a-z][\w-]*$/i.test(f.name) ? f.name : `'${f.name}'`};\n  font-style: ${f.style};\n  font-weight: ${f.from === f.to ? f.from : `${f.from} ${f.to}`};\n  size-adjust: ${pct(f.size)};\n  ascent-override: ${pct(f.ascent)};\n  descent-override: ${pct(f.descent)};\n  line-gap-override: ${pct(f.gap)};\n  src: ${sources(f.serif ? 'serif' : 'sans', f.weight >= 600, f.style === 'italic')};\n}\n`;
/** The file with the substitutes in place of those of the same name, where the first of them stood; else behind :root, else behind @charset and @import, which count only at the start. → { css, kept: the names of the other substitutes in it } */
export function put(css, text, names) {
  let at = -1; const kept = new Set(); const mine = new Set(names.map((n) => n.toLowerCase()));
  const rest = css.replace(/@font-face\s*\{([^}]*)\}\n*/g, (all, t, i) => {
    if (/url\(/.test(t) || !/local\(/.test(t)) return all; const name = bare(value(plainCss(t), 'font-family') || '');
    if (!mine.has(name.toLowerCase())) { kept.add(name); return all; } if (at < 0) at = i; return '';
  });
  if (at < 0) { const m = /:root\s*\{[^}]*\}\n*/.exec(rest) || /^(?:(?:\s|\/\*[\s\S]*?\*\/)*@(?:charset|import|layer)\b(?:"[^"]*"|'[^']*'|\([^)]*\)|[^;{"'(])*;)+\s*/.exec(rest); at = m ? m.index + m[0].length : 0; }
  const head = rest.slice(0, at).replace(/\n*$/, ''); return { css: `${head}${head ? '\n\n' : ''}${text.trim()}\n\n${rest.slice(at).replace(/^\n+/, '')}`, kept: [...kept] };
}

/** In the browser: how wide the real font is beside the system font of that cut, and its line. */
async function measure(page, f, data, text) {
  return page.evaluate(async ([f, data, text, local]) => {
    const add = async (n, src, d) => { const x = new FontFace(n, src, d); await x.load(); document.fonts.add(x); }; const id = `f${document.fonts.size}`; const it = f.style === 'italic' ? 'italic ' : ''; const c = document.createElement('canvas').getContext('2d');
    try { await add(`${id}s`, local, { weight: String(f.weight), style: f.style }); } catch { return { none: true }; } try { await add(`${id}r`, `url(${data})`, { weight: f.own, style: f.style }); } catch { return { broken: true }; }
    const wide = (n, t) => { c.font = `${it}${f.weight} 100px ${n}`; return (t.match(/.{1,200}/gs) || []).reduce((s, l) => s + c.measureText(l).width, 0); };
    if (wide(`${id}r, ${id}s`, text) === wide(`${id}s`, text)) return { empty: true }; c.font = `${it}${f.weight} 100px ${id}r`; const m = c.measureText('x'); const d = document.createElement('div'); d.style.cssText = `position:absolute;line-height:normal;font:${it}${f.weight} 100px ${id}r`; d.textContent = 'x'; document.body.append(d); const line = d.getBoundingClientRect().height; d.remove();
    const k = wide(`${id}r`, text) / wide(`${id}s`, text); return { size: 100 * k, ascent: m.fontBoundingBoxAscent / k, descent: m.fontBoundingBoxDescent / k, gap: Math.max(0, line - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / k };
  }, [f, data, text, sources(f.serif ? 'serif' : 'sans', f.weight >= 600, f.style === 'italic')]);
}

if (isMain(import.meta.url)) {
  helpAndExit(import.meta.url); const args = process.argv.slice(2); const w = args.indexOf('--write'); const to = w < 0 ? null : args[w + 1]; const dir = args.find((a, i) => !a.startsWith('--') && i !== w + 1 - (w < 0 ? 1e9 : 0)) || 'styles';
  const die = (t) => { console.error(`font-fallback: ${t}`); process.exit(1); }; if (w >= 0 && (!to || !existsSync(to))) die('--write wants a css file that is there'); if (!existsSync(dir)) die(`no folder ${dir}`);
  const files = readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => join(dir, f)); const css = files.map((f) => readFileSync(f, 'utf8')); const all = css.join('\n'); const said = [];
  const faces = css.flatMap((t, i) => facesOf(t).map((f) => ({ ...f, file: /^(https?:)?\/\//.test(f.url) ? null : f.url.startsWith('/') ? resolve(`.${f.url.split(/[?#]/)[0]}`) : resolve(files[i], '..', f.url.split(/[?#]/)[0]) }))).filter((f) => { if (f.file && existsSync(f.file)) return true; said.push(`${f.family} ${f.weight}: no file in the project (${f.url})`); return false; });
  if (!faces.length) die([`no @font-face with a file of the project in ${dir}`, ...said].join('\n'));
  const gates = join('stardust', 'replica', 'gates'); const shots = !existsSync(gates) ? [] : readdirSync(gates).filter((d) => /^all-\d+$/.test(d)).sort().slice(0, 1).flatMap((d) => readdirSync(join(gates, d)).map((s) => join(gates, d, s, 'live-snapshot.json'))).filter((f) => existsSync(f)).slice(0, 20);
  const words = wordsOf(shots.map((f) => JSON.parse(readFileSync(f, 'utf8')))); const docs = []; const read = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) read(join(d, e.name)); else if (e.name.endsWith('.html') && docs.length < 20) docs.push(readFileSync(join(d, e.name), 'utf8').replace(/<[^>]*>/g, ' ').replace(/&[#\w]+;/g, ' ').replace(/\s+/g, ' ')); }; if (existsSync('content')) read('content'); const own = docs.join(' ').slice(0, MOST);
  const { openBrowser, newPage } = await import(near('../../stardust/scripts/browser.mjs', '../stardust/browser.mjs').href); const browser = await openBrowser({ mode: 'chrome' }); const done = [];
  try {
    const page = await newPage(browser); for (const f of faces) {
      const k = words.get(`${f.family.toLowerCase()}|${f.weight}`) || ''; const text = k.length >= ENOUGH ? k : own.length >= ENOUGH ? own : PLAIN; const s = stacksOf(all, f.family); const type = /\.(woff2?|ttf|otf)$/i.exec(f.file)?.[1].toLowerCase() || 'woff2'; const x = { ...f, ...s }; const r = await measure(page, x, `data:font/${type};base64,${readFileSync(f.file).toString('base64')}`, text);
      if (r.none) die('no Arial, Times or Liberation font on this machine: nothing to measure with'); if (r.broken || r.empty) { said.push(`${f.family} ${f.weight} ${f.style}: ${r.broken ? 'the file is no font the browser can load' : 'has no letters, needs no substitute'}`); continue; }
      done.push({ ...x, ...r, over: text === k ? 'the live pages\' words in it' : text === own ? 'content/' : 'a plain sentence' });
    }
  } finally { await browser.close(); }
  for (const f of new Set(done.map((x) => x.family))) for (const l of new Set(done.find((x) => x.family === f).lack)) said.push(`put "${done.find((x) => x.family === f).name}" behind "${f}" in: ${l}`);
  const text = done.map(face).join('\n'); if (to && done.length) { const r = put(readFileSync(to, 'utf8'), text, done.map((f) => f.name)); writeFileSync(to, r.css); if (r.kept.length) said.push(`left as they are, not measured: ${r.kept.join(', ')}`); } else process.stdout.write(`${text}\n`);
  (to ? console.log : console.error)([...done.map((f) => `${f.name}: ${f.family} ${f.weight}${f.style === 'italic' ? ' italic' : ''} is ${pct(f.size)} of ${SYSTEM[f.serif ? 'serif' : 'sans'][0]}, over ${f.over}`), ...said, ...(to && done.length ? [`${done.length} substitutes written to ${to}`] : [])].join('\n')); if (!done.length) process.exitCode = 1;
}
