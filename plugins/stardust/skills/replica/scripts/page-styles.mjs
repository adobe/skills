/* eslint-disable max-len, no-bitwise, object-curly-newline, no-restricted-syntax, no-continue, no-nested-ternary, no-loop-func, no-cond-assign */
/**
 * skills/replica/scripts/page-styles.mjs — what is set on the elements of one part of a frozen page, as measured values. No CLI:
 * `page-file.mjs styles <slug> <part>` prints it. Reads the frozen record and the saved style sheets, no browser, no request.
 *
 * It works the cascade out for every element at every width where the source switches: rules that match, their order, media queries,
 * custom properties, hover, ::before and ::after. What changes nothing (a minimum smaller than the box, an offset parent that holds
 * nothing) is left out. What comes out are values only: no selector, class, comment, custom property or other name of the source.
 */
import { parseCss, splitDeclarations } from './css-rules.mjs';

const kidsOf = (node) => (node ? node.slice(3) : []); const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** Splits at `at` outside brackets and quotes. */
export function cutAt(text, at) {
  const out = []; let cur = ''; let deep = 0; let q = null;
  for (let i = 0; i < text.length; i += 1) { const c = text[i]; if (c === '\\') { cur += c + (text[i + 1] ?? ''); i += 1; continue; } if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if ('([{'.includes(c)) deep += 1; else if (')]}'.includes(c)) deep -= 1; if (!q && !deep && at(c)) { out.push(cur); cur = ''; } else cur += c; }
  return [...out, cur].map((s) => s.trim()).filter(Boolean);
}
const commas = (s) => cutAt(s, (c) => c === ','); const words = (s) => cutAt(s, (c) => /\s/.test(c));

// ---- selectors ----------------------------------------------------------------------------------------------------------
const OUT = Symbol('not understood'); const NAME = /^(?:\\[0-9a-f]{1,6}\s?|\\.|[\w-]|[^\x00-\x7f])+/i; // eslint-disable-line no-control-regex
const plain = (s) => s.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, h, c) => (h ? String.fromCodePoint(parseInt(h, 16) || 0xfffd) : c));
const STATE = /^(active|visited|target|checked|indeterminate|invalid|valid|user-invalid|autofill|fullscreen|modal|popover-open|placeholder-shown|open|default|out-of-range|in-range|-moz-.*|-webkit-.*)$/; // not the state the page rests in, or not in the record
/** "2n+1" → does place i fit. */
const nth = (a) => { const s = a.replace(/\s+/g, '').toLowerCase(); const m = s === 'odd' ? [0, '2', '1'] : s === 'even' ? [0, '2', '0'] : /^(?:([+-]?\d*)n)?([+-]?\d+)?$/.exec(s); if (!m || !s) return null; const step = m[1] === undefined ? 0 : /^[+-]?$/.test(m[1]) ? Number(`${m[1]}1`) : Number(m[1]); const from = Number(m[2] || 0); return (i) => (step ? (i - from) / step >= 0 && (i - from) % step === 0 : i === from); };
/** One selector → { chain: [{ by, tests, hover }], spec, pseudo }, or OUT. */
export function readSelector(text) {
  const chain = []; let tests = []; let hover = false; let by = ''; let s = text.trim(); let pseudo = ''; const spec = [0, 0, 0]; let first = true; let key = null;
  const add = (o) => { o.forEach((v, i) => { spec[i] += v; }); }; const end = () => { chain.push({ by, tests, hover }); tests = []; hover = false; key = null; };
  while (s) {
    let m;
    if (!first && (m = /^\s*([>+~])\s*|^\s+/.exec(s)) && m[0]) { if (pseudo) return OUT; end(); by = m[1] || ' '; s = s.slice(m[0].length); first = true; continue; }
    if (first && /^[>+~]/.test(s)) return OUT; first = false;
    if (s[0] === '*') { s = s.slice(1); continue; } if (s[0] === '|' || s[0] === '&') return OUT;
    if (s[0] === '.' || s[0] === '#') { m = NAME.exec(s.slice(1)); if (!m) return OUT; const n = plain(m[0]); const id = s[0] === '#'; key ||= id ? `#${n}` : `.${n}`; tests.push(id ? (e) => e.attrs.id === n : (e) => e.classes.has(n)); add(id ? [1, 0, 0] : [0, 1, 0]); s = s.slice(1 + m[0].length); continue; }
    if (s[0] === '[') {
      m = /^\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s\]]+)\s*([is])?\s*)?\]/.exec(s); if (!m) return OUT; const [, k0, op, raw, i] = m; const k = k0.toLowerCase(); const low = (x) => (i === 'i' || k === 'type' ? x.toLowerCase() : x); const v = raw === undefined ? '' : low(plain(raw.replace(/^(["'])([\s\S]*)\1$/, '$2')));
      const T = { '=': (a) => a === v, '~=': (a) => a.split(/\s+/).includes(v), '|=': (a) => a === v || a.startsWith(`${v}-`), '^=': (a) => v && a.startsWith(v), '$=': (a) => v && a.endsWith(v), '*=': (a) => v && a.includes(v) };
      tests.push((e) => e.attrs[k] !== undefined && (!op || !!T[op](low(String(e.attrs[k]))))); add([0, 1, 0]); s = s.slice(m[0].length); continue;
    }
    if (s[0] === ':') {
      m = /^::?([\w-]+)/.exec(s); if (!m) return OUT; const n = m[1].toLowerCase(); let rest = s.slice(m[0].length); let arg = null; if (rest[0] === '(') { let d = 0; let j = 0; for (; j < rest.length; j += 1) if (rest[j] === '(') d += 1; else if (rest[j] === ')' && !(d -= 1)) break; arg = rest.slice(1, j).trim(); rest = rest.slice(j + 1); }
      if (/^(before|after|placeholder|marker)$/.test(n) && (s[1] === ':' || /^(before|after)$/.test(n))) { pseudo = `::${n}`; add([0, 0, 1]); s = rest; if (s && !/^:hover$/.test(s)) return OUT; continue; } if (s[1] === ':') return OUT;
      if (n === 'hover') { hover = true; tests.push((e, x) => x.hover); add([0, 1, 0]); } else if (/^focus(-visible|-within)?$/.test(n)) { tests.push((e, x) => { let t = x.focus; if (n === 'focus-within') while (t && t !== e) t = t.parent; return !!t && t === e; }); add([0, 1, 0]); } else if (n === 'root') { tests.push((e) => !e.parent); add([0, 1, 0]); } else if (STATE.test(n)) { tests.push(() => false); add([0, 1, 0]); } else if (/^(link|any-link)$/.test(n)) { tests.push((e) => e.tag === 'a' && e.attrs.href !== undefined); add([0, 1, 0]); } else if (n === 'enabled' || n === 'disabled') { tests.push((e) => (e.attrs.disabled !== undefined) === (n === 'disabled')); add([0, 1, 0]); } else if (n === 'empty') { tests.push((e) => !e.kids.length && !e.own); add([0, 1, 0]); } else if (/^(is|where|not|matches|-webkit-any|-moz-any)$/.test(n)) {
        const l = commas(arg || '').map(readSelector); if (!l.length || l.includes(OUT)) return OUT; const not = n === 'not'; if (!not && l.some((x) => x.chain.at(-1).hover)) hover = true; tests.push((e, x) => l.some((y) => fits(e, y, x)) !== not); if (n !== 'where') add(l.map((x) => x.spec).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0]); // eslint-disable-line no-use-before-define
      } else if (n === 'has') { const l = commas(arg || '').map((a) => { const c = /^[>+~]/.exec(a); const y = readSelector(c ? a.slice(1) : a); return y === OUT || y.chain.length > 1 || (c && c[0] !== '>') ? OUT : { y, near: !!c }; }); if (!l.length || l.includes(OUT)) return OUT; const in_ = (e, y, near, x) => e.kids.some((k) => fits(k, y, x) || (!near && in_(k, y, near, x))); tests.push((e, x) => l.some(({ y, near }) => in_(e, y, near, x))); add(l.map(({ y }) => y.spec)[0]); // eslint-disable-line no-use-before-define
      } else {
        const p = /^(nth|nth-last|first|last|only)-(child|of-type)$/.exec(n); if (!p) return OUT; const f = p[1].startsWith('nth') ? nth(arg || '') : (i) => i === 1; if (!f) return OUT; const like = p[2] === 'of-type';
        tests.push((e) => { if (!e.parent) return false; const l = like ? e.parent.kids.filter((k) => k.tag === e.tag) : e.parent.kids; const i = l.indexOf(e) + 1; const back = l.length + 1 - i; return p[1] === 'only' ? l.length === 1 : f(/last/.test(p[1]) ? back : i); }); add([0, 1, 0]);
      }
      s = rest; continue;
    }
    m = NAME.exec(s); if (!m) return OUT; const t = plain(m[0]).toLowerCase(); key ||= t; tests.push((e) => e.tag === t); add([0, 0, 1]); s = s.slice(m[0].length);
  }
  const last = key; end(); return first ? OUT : { chain, spec, pseudo, key: last };
}
/** Does the element fit; x = { hover, focus: the element the keyboard stands on }. */
export function fits(e, sel, x = { hover: false }, i = sel.chain.length - 1) {
  const c = sel.chain[i]; for (const t of c.tests) if (!t(e, x)) return false; if (!i) return true;
  if (c.by === '>') return !!e.parent && fits(e.parent, sel, x, i - 1); if (c.by === ' ') { for (let p = e.parent; p; p = p.parent) if (fits(p, sel, x, i - 1)) return true; return false; }
  if (!e.parent) return false; const l = e.parent.kids; const at = l.indexOf(e); if (c.by === '+') return at > 0 && fits(l[at - 1], sel, x, i - 1); for (let k = at - 1; k >= 0; k -= 1) if (fits(l[k], sel, x, i - 1)) return true; return false;
}

// ---- media queries --------------------------------------------------------------------------------------------------------
const inPx = (v) => { const m = /^(-?\d*\.?\d+)(px|r?em)?$/.exec(v.trim()); return m ? Number(m[1]) * (/em$/.test(m[2] || '') ? 16 : 1) : NaN; };
const REST = { 'prefers-reduced-motion': 'no-preference', 'prefers-color-scheme': 'light', hover: 'hover', 'any-hover': 'hover', pointer: 'fine', 'any-pointer': 'fine', 'forced-colors': 'none', 'prefers-contrast': 'no-preference', scripting: 'enabled', 'display-mode': 'browser' };
/** One media list at a width: true, false, or null = not understood. `ends` collects the widths at which it switches. */
export function mediaAt(query, width, height = 900, ends = null) {
  const one = (part) => {
    let p = part.toLowerCase().trim(); let not = false; if (/^not\b/.test(p)) { not = true; p = p.slice(3).trim(); } p = p.replace(/^only\s+/, ''); const bits = p.split(/\s+and\s+/); let ok = true;
    for (const b of bits) {
      if (/^(all|screen)$/.test(b)) continue; if (/^(print|speech|tty|tv)$/.test(b)) { ok = false; continue; } const m = /^\(\s*([^()]+?)\s*\)$/.exec(b); if (!m) return null; const f = m[1]; let r;
      const way = (dim, op, v, back) => { if (Number.isNaN(v)) return null; const o = back ? { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '=': '=' }[op] : op; const x = dim === 'width' ? width : height; if (ends && dim === 'width') { if (o === '>=' || o === '<') ends.add(Math.ceil(v)); else if (o === '=') { ends.add(Math.ceil(v)); ends.add(Math.floor(v) + 1); } else ends.add(Math.floor(v) + 1); } return { '<': x < v, '<=': x <= v, '>': x > v, '>=': x >= v, '=': x === v }[o]; };
      let y; if ((r = /^(min|max)-(?:device-)?(width|height)\s*:\s*(.+)$/.exec(f))) y = way(r[2], r[1] === 'min' ? '>=' : '<=', inPx(r[3])); else if ((r = /^(width|height)\s*(<=|>=|<|>|=|:)\s*([^<>=]+)$/.exec(f))) y = way(r[1], r[2] === ':' ? '=' : r[2], inPx(r[3])); else if ((r = /^([^<>=]+?)\s*(<=|>=|<|>|=)\s*(width|height)(?:\s*(<=|>=|<|>)\s*([^<>=]+))?$/.exec(f))) { y = way(r[3], r[2], inPx(r[1]), true); if (r[4] && y !== null) { const z = way(r[3], r[4], inPx(r[5])); y = z === null ? null : y && z; } } else if ((r = /^orientation\s*:\s*(\w+)$/.exec(f))) y = (width > height) === (r[1] === 'landscape'); else if ((r = /^([\w-]+)(?:\s*:\s*([\w-]+))?$/.exec(f)) && REST[r[1]]) y = r[2] ? REST[r[1]] === r[2] : !/^(no-preference|none)$/.test(REST[r[1]]); else if (/^-(webkit|moz|ms|o)-|resolution/.test(f)) y = false; else return null;
      if (y === null) return null; if (!y) ok = false;
    }
    return ok !== not;
  };
  const l = commas(query).map(one); return l.includes(true) ? true : l.includes(null) ? null : false;
}

// ---- declarations -------------------------------------------------------------------------------------------------------
const SIDES = ['top', 'right', 'bottom', 'left']; const four = (v) => { const p = words(v); return [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]]; };
const LOGICAL = { 'inline-start': 'left', 'inline-end': 'right', 'block-start': 'top', 'block-end': 'bottom', inline: ['left', 'right'], block: ['top', 'bottom'] };
/** One declaration as the single ones it sets. */
function single(k0, v) {
  let k = k0.replace(/^-webkit-(?=(mask|transform|transition|filter|backdrop-filter|clip-path|box-shadow|border-radius|flex|align|justify|order|animation|object)\b)/, ''); const lg = /^(margin|padding|inset|border)-(inline|block)(-start|-end)?$/.exec(k);
  if (lg) { const to = LOGICAL[lg[2] + (lg[3] || '')]; const name = (s) => (lg[1] === 'inset' ? s : `${lg[1]}-${s}`); if (!Array.isArray(to)) return [[name(to), v]]; const p = lg[1] === 'border' ? [v, v] : words(v); return [[name(to[0]), p[0]], [name(to[1]), p[1] ?? p[0]]]; }
  if (/^(padding|margin|inset)$/.test(k)) return SIDES.map((s, i) => [k === 'inset' ? s : `${k}-${s}`, four(v)[i]]); k = k.replace(/^grid-(gap|row-gap|column-gap)$/, '$1'); if (k === 'gap') { const p = words(v); return [['row-gap', p[0]], ['column-gap', p[1] ?? p[0]]]; }
  if (/^overflow-(x|y)$/.test(k)) return [[k, v]]; if (k === 'inline-size') k = 'width'; if (k === 'block-size') k = 'height'; if (k === 'word-wrap') k = 'overflow-wrap'; return [[k, v]];
}
const LENGTH = /^(-?\d*\.?\d+(px|r?em|%|[sdl]?v(w|h|min|max|i|b)|ch|ex|lh|rlh|cap|ic|pt|pc|cm|mm|in|q|fr|cq\w+)|-?0+(\.0+)?|[+-]?\d*\.?\d+e-?\d+px|(-webkit-|-moz-)?(calc|min|max|clamp|env|fit-content|minmax|repeat|anchor|anchor-size)\(.*\))$/i;
const set = (s) => new Set(s.split(' ')); const WIDE = set('inherit initial unset revert revert-layer');
const BOX = 'auto min-content max-content fit-content stretch -webkit-fill-available -webkit-min-content -webkit-max-content -moz-min-content -moz-max-content -moz-fit-content -moz-available intrinsic';
const KEYS = [ // property → words it takes, and whether it takes lengths
  [/^(width|height|min-width|min-height|flex-basis)$/, set(`${BOX} content none`), true], [/^(max-width|max-height)$/, set(`${BOX} none`), true], [/^(margin-(top|right|bottom|left)|top|right|bottom|left)$/, set('auto'), true], [/^padding-/, set(''), true], [/^(row-gap|column-gap|letter-spacing|word-spacing)$/, set('normal'), true], [/^border(-\w+){0,2}-radius$/, set('/'), true], [/^text-indent$/, set('hanging each-line'), true],
  [/^display$/, set('block inline inline-block flex inline-flex grid inline-grid none contents flow-root flow list-item table inline-table table-cell table-row table-row-group table-header-group table-footer-group table-column table-column-group table-caption ruby -webkit-box -webkit-inline-box -webkit-flex -ms-flexbox -ms-grid subgrid')], [/^position$/, set('static relative absolute fixed sticky -webkit-sticky')], [/^float$/, set('left right none inline-start inline-end')], [/^clear$/, set('left right both none inline-start inline-end')], [/^overflow(-x|-y)?$/, set('visible hidden scroll auto clip overlay')],
  [/^flex-direction$/, set('row row-reverse column column-reverse')], [/^flex-wrap$/, set('nowrap wrap wrap-reverse')], [/^flex-flow$/, set('row row-reverse column column-reverse nowrap wrap wrap-reverse')], [/^(align|justify|place)-(items|content|self)$/, set('normal stretch center start end flex-start flex-end self-start self-end left right baseline first last safe unsafe space-between space-around space-evenly auto legacy')], [/^object-fit$/, set('fill contain cover none scale-down')], [/^white-space$/, set('normal nowrap pre pre-wrap pre-line break-spaces')], [/^text-align$/, set('left right center justify start end match-parent -webkit-center')], [/^text-transform$/, set('none capitalize uppercase lowercase full-width')],
];
/** Does a browser take this value? (What it does not take changes nothing: the rule before it stands.) */
export function takes(k, v) {
  const s = v.trim(); if (!s || /^(null|undefined|nan|\[object.*)$/i.test(s) || /\bundefined\b|\bNaN\b|\bnull\b/.test(s)) return false; if (WIDE.has(s.toLowerCase())) return true; if (k !== 'content' && (/\\/.test(s) || /[{};]|:(?!\/\/|[a-z]+[/;])/.test(s.replace(/url\([^)]*\)/g, '')))) return false;
  if ((s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length) return false; if (!/^(content|quotes|grid-template|grid|grid-template-areas|font.*|background.*|mask.*|cursor|filter|clip-path|src|list-style.*|border-image.*|text-overflow)$/.test(k) && /["']/.test(s)) return false; if (/\bvar\(/.test(s)) return true;
  const rule = KEYS.find(([r]) => r.test(k)); if (rule) return words(s).every((w) => rule[1].has(w.toLowerCase()) || (rule[2] && LENGTH.test(w) && !(/^(padding|width|height|min-|max-|row-gap|column-gap|border)/.test(k) && /^-/.test(w)))) && (words(s).length < 2 || /radius$|^(flex-flow|display|align|justify|place|text-indent)/.test(k)); if (/^(opacity|order|flex-grow|flex-shrink|z-index|-webkit-line-clamp|line-clamp)$/.test(k)) return /^(-?\d*\.?\d+(e-?\d+)?%?|auto|none)$/.test(s) || /^calc\(/.test(s); if (k === 'line-height') return LENGTH.test(s) || /^(normal|\d*\.?\d+)$/.test(s); return true;
}
/** Properties that say how a part is built. Type, colour and boxes stand in the page file; names of the source are never values. */
const SAYS = /^(display|position|top|right|bottom|left|(min-|max-)?(width|height)|margin-\w+|padding-\w+|row-gap|column-gap|flex(-(direction|wrap|flow|grow|basis))?|grid(-.+)?|(align|justify|place)-(items|content|self)|order|float|clear|overflow(-[xy])?|object-(fit|position)|aspect-ratio|border(-.+)?|box-shadow|background(-(?!attachment|origin).+)?|opacity|transform(-origin)?|translate|rotate|scale|transition(-.+)?|animation(-.+)?|filter|backdrop-filter|mask(-.+)?|clip-path|letter-spacing|line-height|text-indent|text-shadow|text-wrap|white-space|columns|column-(count|width|rule.*)|list-style(-type)?|-webkit-line-clamp|content|content-visibility|contain|mix-blend-mode|perspective)$/;
const ALSO = /^(color|text-decoration(-.+)?|fill|stroke|visibility|font-weight)$/; // where another state or a pseudo-element has them: the page file holds neither
const RING = /^(outline(-.+)?|box-shadow|border(-.+)?|background(-(color|image))?|color|text-decoration(-.+)?|opacity|transform)$/; // what a focused control can show
const OVER = { outline: /^outline-(?!offset)/, border: /^border-(?!.*radius|image|collapse|spacing)/, background: /^background-/, transition: /^transition-/, flex: /^flex-(grow|shrink|basis)$/, 'flex-flow': /^flex-(direction|wrap)$/, mask: /^mask-/, animation: /^animation-/, grid: /^grid-(template|auto)/, 'grid-template': /^grid-template-/, 'grid-area': /^grid-(row|column)/, 'border-radius': /^border-.*-radius$/, overflow: /^overflow-/, columns: /^column-(count|width)$/, 'border-top': /^border-top-(?!.*radius)/, 'border-bottom': /^border-bottom-(?!.*radius)/, 'border-left': /^border-left-/, 'border-right': /^border-right-/, 'border-width': /^border-\w+-width$/, 'border-color': /^border-\w+-color$/, 'border-style': /^border-\w+-style$/, 'text-decoration': /^text-decoration-/, 'place-items': /^(align|justify)-items$/, 'place-content': /^(align|justify)-content$/ };
/** One sum of numbers with at most one unit → its value as text, or null. */
function sum1(text) {
  const t = text.match(/\d*\.?\d+(?:e-?\d+)?(?:px|%|r?em|vw|vh|fr|m?s)?|[-+*/()]/g); if (!t || t.join('') !== text.replace(/\s+/g, '')) return null; let i = 0;
  const atom = () => { const x = t[i]; i += 1; if (x === '-') { const a = atom(); return a && [-a[0], a[1]]; } if (x === '+') return atom(); if (x === '(') { const a = plus(); i += 1; return a; } return x === undefined || /^[*/)]$/.test(x) ? null : [parseFloat(x), x.replace(/^[\d.]+(e-?\d+)?/, '')]; }; // eslint-disable-line no-use-before-define
  const times = () => { let a = atom(); while (a && /^[*/]$/.test(t[i] || '')) { const op = t[i]; i += 1; const b = atom(); if (!b || (op === '/' ? !b[0] || b[1] : a[1] && b[1])) return null; a = op === '*' ? [a[0] * b[0], a[1] || b[1]] : [a[0] / b[0], a[1]]; } return a; };
  const plus = () => { let a = times(); while (a && /^[+-]$/.test(t[i] || '')) { const op = t[i]; i += 1; const b = times(); if (!b || (a[1] !== b[1] && a[0] && b[0])) return null; a = [op === '+' ? a[0] + b[0] : a[0] - b[0], a[0] ? a[1] || b[1] : b[1]]; } return a; };
  const r = plus(); return r && i === t.length ? `${Number(r[0].toFixed(3))}${r[0] ? r[1] : ''}` : null;
}
/** Every calc() that is one sum with one unit worked out, the others as they stand, without a calc inside a calc. */
export function sums(v) {
  let out = ''; let at = 0; for (const m of v.matchAll(/(?<![\w-])calc\(/g)) { if (m.index < at) continue; let d = 0; let j = m.index + 4; for (; j < v.length; j += 1) if (v[j] === '(') d += 1; else if (v[j] === ')' && !(d -= 1)) break; const inner = v.slice(m.index + 5, j).replace(/(?<![\w-])calc\(/g, '('); out += v.slice(at, m.index) + (sum1(inner) ?? `calc(${inner})`); at = j + 1; } return out + v.slice(at);
}
const TIMES = /^(-?\d*\.?\d+m?s|infinite|\d*\.?\d+|alternate|reverse|alternate-reverse|normal|forwards|backwards|both|running|paused|linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end|(cubic-bezier|steps|linear)\(.*\))$/;
/** A value without the names of the source: files by their name, no custom property, no names of grid lines, areas and keyframes. null = nothing is left to say. */
export function bare(k, v) {
  let s = v.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/url\(\s*(["']?)([\s\S]*?)\1\s*\)/gi, (_, q, a) => { if (/^data:/i.test(a)) return `url(${a.slice(0, 18).replace(/[^\w:/+-].*$/, '')}…)`; const f = a.split(/[?#]/)[0].split('/').pop(); return `url(${f || 'a file'})`; }); if (/^animation-name$/.test(k)) return /^none$/i.test(s) ? null : 'runs by itself';
  if (k === 'animation') { const l = commas(s).map((x) => words(x).filter((w) => TIMES.test(w)).join(' ')); return /^none\b/i.test(s) ? null : `runs by itself ${l.join(', ')}`.trim(); } if (/^transition(-property)?$/.test(k)) s = commas(s).filter((x) => !/(^|\s)--/.test(x)).join(', '); if (/^grid/.test(k)) { if (/["']/.test(s)) return null; s = s.replace(/\[[^\]]*\]/g, ' '); if (/^grid-(area|row|column)(-start|-end)?$/.test(k) && words(s.replace(/\//g, ' / ')).some((w) => !/^(auto|span|\/|-?\d+)$/.test(w))) return null; }
  if (/^(box|text)-shadow$/.test(k)) s = commas(s).filter((x) => !/^(0(px)? ){1,4}(#0000|#00000000|transparent|rgba\(0, 0, 0, 0\))$/.test(x)).join(', ') || 'none'; s = flat(s); return !s || /--[\w-]/.test(s) || /\bvar\(/.test(s) ? null : s;
}
const hexed = (v) => v.replace(/#[0-9a-f]{3,8}\b/gi, (c) => c.toLowerCase()); const NOTHING = /^(0(px|%|r?em)?|none|normal|auto|0s|0(px)? 0(px)?)$/;
const idle = (k, v) => WIDE.has(v) || (/^margin-/.test(k) && /^0(px|%|r?em)?$/.test(v)) || (/^mask(-image)?$/.test(k) && /gradient\(#fff, #000\)$/.test(v)) || (/^border(-(top|right|bottom|left))?$/.test(k) && /^0(px)?( |$)/.test(v)) || (/^padding-|^(row|column)-gap$|^border(-\w+)*$|^(letter-spacing|text-indent|min-width|min-height)$/.test(k) && NOTHING.test(v)) || (/^(max-width|max-height|transform|translate|rotate|scale|filter|backdrop-filter|box-shadow|text-shadow|mask|mask-image|clip-path|background|background-image|float|clear|perspective|columns|list-style|list-style-type|-webkit-line-clamp|grid-template(-\w+)?|transition|animation)$/.test(k) && /^(none|0s|all 0s.*)$/.test(v)) || (/^(width|height|top|right|bottom|left|flex-basis|align-self|justify-self|aspect-ratio|grid-(area|row|column)(-start|-end)?)$/.test(k) && v === 'auto') || (/^background(-color)?$/.test(k) && /^(transparent|0 0|0|rgba\(0, ?0, ?0, ?0\))$/.test(v)) || `${k} ${v}` in { 'position static': 1, 'display block': 1, 'display inline': 1, 'opacity 1': 1, 'overflow visible': 1, 'flex-direction row': 1, 'flex-wrap nowrap': 1, 'white-space normal': 1, 'flex-grow 0': 1, 'order 0': 1, 'object-fit fill': 1, 'mix-blend-mode normal': 1, 'visibility visible': 1 };

// ---- the sheets and the page ----------------------------------------------------------------------------------------------
/** Style sheets in the order of the page → { rules, odd }. A rule = { sel, media, decls, order, layer }. */
export function readRules(sheets) {
  const rules = []; const odd = { selectors: 0 }; const layers = []; let order = 0;
  const take = (selector, body, conds) => {
    let kept = body; const inner = []; if (/\{/.test(body.replace(/"[^"]*"|'[^']*'/g, ''))) { kept = ''; for (const piece of nested(body)) if (piece.block === undefined) kept += `${piece.text};`; else inner.push(piece); } // eslint-disable-line no-use-before-define
    const media = []; let box = false; let layer = Infinity; for (const c of conds) { const name = /^@([\w-]+)/.exec(c)[1].toLowerCase(); const q = c.slice(name.length + 1).trim(); if (name === 'media') media.push(q); else if (name === 'supports') { if (/^not\b/i.test(q)) return; } else if (name === 'layer') { if (!layers.includes(q)) layers.push(q); layer = layers.indexOf(q); } else box = true; }
    if (selector.startsWith('@')) return; const decls = splitDeclarations(kept.replace(/\/\*[\s\S]*?\*\//g, ' ')).map((d) => { const i = d.indexOf(':'); const k = d.slice(0, i).trim(); const loud = /\s*!\s*important\s*$/i.test(d); return [k.startsWith('--') ? k : k.toLowerCase(), d.slice(i + 1).replace(/\s*!\s*important\s*$/i, '').trim(), loud]; }).filter(([k]) => /^-{0,2}[a-zA-Z_][\w-]*$/.test(k));
    if (decls.length) for (const s of commas(selector)) { const sel = readSelector(s); order += 1; if (sel === OUT) { if (!/::|:-(webkit|moz|ms)-/.test(s)) odd.selectors += 1; continue; } rules.push({ sel, media, decls, order, layer, box }); }
    for (const p of inner) { if (p.text.startsWith('@')) take(selector, p.block, [...conds, p.text]); else take(commas(p.text).map((s) => (s.includes('&') ? s.replace(/&/g, `:is(${selector})`) : `:is(${selector}) ${s}`)).join(', '), p.block, conds); }
  };
  for (const css of sheets) for (const r of parseCss(css)) if (/^@layer\b/i.test(r.selector) && !r.body) { for (const n of commas(r.selector.slice(6))) if (!layers.includes(n)) layers.push(n); } else take(r.selector, r.body, r.media);
  return { rules, odd };
}
/** The body of a rule that holds other rules, in pieces: { text } or { text: selector, block }. */
function nested(body) {
  const out = []; let from = 0; let deep = 0; let open = 0; let q = null;
  for (let i = 0; i < body.length; i += 1) { const c = body[i]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '{') { deep += 1; if (deep === 1) open = i; } else if (c === '}') { deep -= 1; if (!deep) { out.push({ text: flat(body.slice(from, open)), block: body.slice(open + 1, i) }); from = i + 1; } } else if (c === ';' && !deep) { out.push({ text: body.slice(from, i) }); from = i + 1; } }
  if (body.slice(from).trim()) out.push({ text: body.slice(from) }); return out;
}
/** The record's document as a tree for the selectors, and its elements by row. */
function treeOf(dom) {
  const byRow = new Map(); const make = (node, parent) => { const e = { tag: node[0], attrs: node[1] || {}, parent, kids: [], n: node[2], own: flat(kidsOf(node).filter((k) => typeof k === 'string').join(' ')) }; e.classes = new Set(String(e.attrs.class || '').split(/\s+/).filter(Boolean)); if (e.n >= 0) byRow.set(e.n, e); for (const k of kidsOf(node)) if (typeof k !== 'string') e.kids.push(make(k, e)); return e; };
  return { root: make(dom, null), byRow };
}

/**
 * What is set on the elements below `tops`.
 *   sides    [{ width, els, dom }] the page at each width (page-file.mjs readSide, and the record's document)
 *   units    the same element at every width: [{ at: [element | null per side] }]
 *   tops     the units to print, in order; within = the only units that may stand below them, or null
 *   sheets   the CSS of the page, in its order
 * → { lines, notes, facts }
 */
export function stylesOf({ sides, units, tops, within = null, sheets, height = 900 }) {
  const { rules, odd } = readRules(sheets); const trees = sides.map((s) => treeOf(s.dom)); const widths = sides.map((s) => s.width); const unitOf = sides.map(() => new Map()); for (const u of units) u.at.forEach((e, k) => { if (e) unitOf[k].set(e.i, u); });
  const byKey = new Map(); for (const r of rules) { const k = r.sel.key || '*'; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(r); }
  const X = [{ hover: false }, { hover: true }]; const hits = new Map(); // element → its rules at rest and hovered, whatever the width
  const rulesFor = (e, h) => { if (!hits.has(e)) hits.set(e, []); const c = hits.get(e); if (!c[h]) { const near = [...(byKey.get('*') || []), ...(byKey.get(e.tag) || []), ...(e.attrs.id ? byKey.get(`#${e.attrs.id}`) || [] : []), ...[...e.classes].flatMap((x) => byKey.get(`.${x}`) || [])]; c[h] = near.filter((r) => fits(e, r.sel, X[h] || { hover: false, focus: e })).sort((a, b) => a.layer - b.layer || a.sel.spec[0] - b.sel.spec[0] || a.sel.spec[1] - b.sel.spec[1] || a.sel.spec[2] - b.sel.spec[2] || a.order - b.order); } return c[h]; };
  const asked = new Map(); let unread = 0; const applies = (q, w) => { const k = `${w} ${q}`; if (!asked.has(k)) { const r = mediaAt(q, w, height); if (r === null) unread += 1; asked.set(k, !!r); } return asked.get(k); };
  // ---- the cascade: element, width, pseudo, hovered → property → { v, own, rule }
  const won = (e, w, ps, h, mine) => { // the declarations that count, in the order they win; mine(k) = which ones
    const calm = []; const loud = []; for (const r of rulesFor(e, h)) if (!r.box && r.sel.pseudo === ps && r.media.every((q) => applies(q, w))) for (const [k, v, i] of r.decls) if (mine(k)) (i ? loud : calm).push([k, v, { rule: r }]);
    if (!ps && e.attrs.style) for (const d of splitDeclarations(e.attrs.style)) { const i = d.indexOf(':'); const k = d.slice(0, i).trim(); const v = d.slice(i + 1).trim(); if (i > 0 && mine(k)) (/!\s*important$/i.test(v) ? loud : calm).push([k, v.replace(/\s*!\s*important$/i, ''), { own: true }]); } return [...calm, ...loud];
  };
  const memo = new Map(); const kept = (e, key, make) => { if (!memo.has(e)) memo.set(e, new Map()); const m = memo.get(e); if (!m.has(key)) m.set(key, make()); return m.get(key); };
  const customs = (e, w, ps, h) => kept(e, `--${w}${ps}${h}`, () => new Map(won(e, w, ps, h, (k) => k.startsWith('--'))));
  const custom = (e, w, name, ps = '', h = 0) => { if (ps && customs(e, w, ps, h).has(name)) return customs(e, w, ps, h).get(name); for (let p = e; p; p = p.parent) { const v = customs(p, w, '', h === 2 && p !== e ? 0 : h).get(name); if (v !== undefined && !WIDE.has(v)) return v; } return null; };
  const filled = (e, w, v0, ps, h) => { // var() put in; null = one is set nowhere
    let v = v0; for (let n = 0; n < 60 && /\bvar\(/.test(v); n += 1) { const i = v.lastIndexOf('var('); let d = 0; let j = i + 3; for (; j < v.length; j += 1) if (v[j] === '(') d += 1; else if (v[j] === ')' && !(d -= 1)) break; const arg = v.slice(i + 4, j); const c = arg.indexOf(','); const got = custom(e, w, (c < 0 ? arg : arg.slice(0, c)).trim(), ps, h); if (got === null && c < 0) return null; v = v.slice(0, i) + (got === null ? arg.slice(c + 1).trim() : got) + v.slice(j + 1); if (v.length > 4000) return null; } return /\bvar\(/.test(v) ? null : flat(v);
  };
  const cascade = (e, w, ps = '', h = 0) => kept(e, `${w}${ps}${h}`, () => {
    const out = new Map(); for (const [k, v0, more] of won(e, w, ps, h, (x) => !x.startsWith('--'))) { const v = filled(e, w, v0, ps, h); for (const [a, b] of single(k, v ?? 'unset')) { if (b === undefined || !takes(a, b)) continue; if (OVER[a]) for (const x of [...out.keys()]) if (OVER[a].test(x)) out.delete(x); out.delete(a); out.set(a, { v: b, lost: v === null, ...more }); } } return out;
  });
  const roots = new Map(); const rem = (k, w) => { // px of 1rem, or null
    const key = `${k} ${w}`; if (!roots.has(key)) { const top = trees[k].root; const m = cascade(top, w); const v = (m.get('font-size') || m.get('font') || { v: '16px' }).v.replace(/(-?\d*\.?\d+)(rem|em|%|vw|vh)(?![\w%])/g, (_, a, u) => `${a * { rem: 16, em: 16, '%': 0.16, vw: w / 100, vh: height / 100 }[u]}px`); const n = WIDE.has(v) ? '16px' : sums(/^[\d.]+px$/.test(v) ? v : `calc(${v})`); roots.set(key, /^[\d.]+px$/.test(n) ? parseFloat(n) : null); } return roots.get(key);
  };
  const solve = (k, w, v0) => { const r = rem(k, w); const v = r ? v0.replace(/(^|[^\w.-]|-)(\d*\.?\d+)rem\b/g, (_, a, x) => `${a}${Number((x * r).toFixed(3))}px`) : v0; return hexed(sums(v).replace(/\s*,\s*/g, ', ')); };
  // ---- the widths at which something can switch
  const drawn = (u) => u.at.some((e) => e && e.on); const below = new Map(); for (const u of units) { const k = u.at.findIndex((e) => e && e.on) < 0 ? u.at.findIndex(Boolean) : u.at.findIndex((e) => e && e.on); const p = k < 0 ? null : unitOf[k].get(u.at[k].parent); if (p) { if (!below.has(p)) below.set(p, []); below.get(p).push(u); } }
  const every = []; const gather = (u) => { every.push(u); for (const x of below.get(u) || []) if (!within || within.has(x)) gather(x); }; tops.forEach(gather);
  const ends = new Set(); const look = new Set(); for (const u of every) u.at.forEach((e, k) => { for (let t = e && trees[k].byRow.get(e.i); t; t = t.parent) look.add(t); }); const queries = new Set(); const boxed = new Set(); for (const e of look) for (const h of [0, 1]) for (const r of rulesFor(e, h)) { if (r.box) boxed.add(r); for (const q of r.media) queries.add(q); } for (const q of queries) mediaAt(q, 0, height, ends);
  const points = [...new Set([...widths, ...[...ends].filter((w) => w > widths[0] && w < widths.at(-1))])].sort((a, b) => a - b); const sideAt = points.map((w) => { let k = 0; while (k + 1 < widths.length && widths[k + 1] <= w) k += 1; return k; });
  // ---- one element
  const holds = (t, w, ps) => ps === '' && (['::before', '::after'].some((p) => cascade(t, w, p).get('position')?.v === 'absolute' && cascade(t, w, p).has('content')) || (function deep(x) { return x.kids.some((c) => { const p = cascade(c, w).get('position')?.v; return p === 'absolute' || (!/^(relative|sticky|fixed)$/.test(p || '') && deep(c)); }); }(t)));
  let lost = 0; let names = 0; let selfSet = 0; const single1 = (u, i, ps, h, all = h) => { // the facts at one point: Map | null = the element is not there
    const k = sideAt[i]; const w = points[i]; const e = u.at[k]; const t = e && trees[k].byRow.get(e.i); if (!t) return null; const raw = cascade(t, w, ps, h); const m = new Map(); if (/^::(before|after)$/.test(ps)) { const c = raw.get('content'); if (!c || /^(none|normal|unset|initial)$/.test(c.v)) return null; }
    for (const [p, x] of raw) { if (p.startsWith('--') || !(SAYS.test(p) || ((all || ps) && ALSO.test(p))) || (p === 'content' && !ps)) continue; if (x.lost) { lost += 1; continue; } const s = solve(k, w, x.v); const v = bare(p, s); if (v === null) { if (/^grid/.test(p) && !WIDE.has(s)) names += 1; continue; } if (p === 'content' && /^(""|'')$/.test(v)) continue; if (p === 'line-height' && !/\d\.\d+px$/.test(v)) continue; m.set(p, { v, own: x.own, rule: x.rule }); }
    return m;
  };
  const tidy = (u, i, ps, m) => { // what changes nothing goes; sides that belong together come together
    const k = sideAt[i]; const t = trees[k].byRow.get(u.at[k].i); const v = (p) => m.get(p)?.v; 
    if (v('position') === 'relative' && !SIDES.some((s) => m.has(s) && v(s) !== 'auto') && !holds(t, points[i], ps)) m.delete('position'); if (!v('position') || v('position') === 'static') for (const s of SIDES) m.delete(s); if (v('width') === '100%' && !v('display') && /^(div|section|p|ul|ol|li|h\d|header|footer|main|article|nav|aside|form)$/.test(t.tag) && !v('position') && !v('float')) m.delete('width');
    if (v('left') === '50%' && v('top') === '50%' && v('width') === '100%' && v('height') === '100%' && /^translate\(-50%, -50%\)/.test(v('transform') || '')) { const rest = v('transform').replace(/^translate\(-50%, -50%\)\s*/, ''); if (rest) m.set('transform', { ...m.get('transform'), v: rest }); else m.delete('transform'); for (const s of SIDES) m.set(s, { ...m.get('left'), v: '0' }); m.delete('width'); m.delete('height'); } if (v('position') === 'absolute' && /^0(px)?$/.test(v('left') || '') && /^0(px)?$/.test(v('top') || '') && v('width') === '100%' && v('height') === '100%' && t.tag !== 'img') { for (const s of SIDES) m.set(s, { ...m.get('left'), v: '0' }); m.delete('width'); m.delete('height'); }
    for (const [p, x] of [...m]) if (idle(p, x.v)) m.delete(p); const one = (p, list) => { const l = list.map((x) => m.get(x)); if (!l.some(Boolean)) return; if (p === 'inset' && !l.every(Boolean)) return; const q = l.map((x) => (x ? x.v : '0')); const [a, b, c, d] = q; for (const x of list) m.delete(x); m.set(p, { v: a === c && b === d ? (a === b ? a : `${a} ${b}`) : b === d ? `${a} ${b} ${c}` : q.join(' '), own: l.some((x) => x && x.own) }); }; one('padding', SIDES.map((s) => `padding-${s}`)); one('margin', SIDES.map((s) => `margin-${s}`)); one('inset', SIDES); const round = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((x) => `border-${x}-radius`); if (round.every((x) => m.has(x) && v(x) === v(round[0]))) { const x = m.get(round[0]); for (const y of round) m.delete(y); m.set('border-radius', x); } const [r, c] = [m.get('row-gap'), m.get('column-gap')]; if (r && c && r.v === c.v) { m.delete('row-gap'); m.delete('column-gap'); m.set('gap', r); }
    return m;
  };
  const say = (v) => { let last; const out = []; v.forEach((x, i) => { if (i && x === last) return; last = x; out.push(i ? `${x} ${widths.includes(points[i]) && !ends.has(points[i]) ? `~${points[i]}` : `from ${points[i]}`}` : x); }); return out.join(' | '); };
  const group = (u, ps, h) => { // [[property, words]] of one state, or null
    const per = points.map((_, i) => { const m = single1(u, i, ps, h); if (!m) return null; if (!h) return tidy(u, i, ps, m); const base = single1(u, i, ps, 0, 1) || new Map(); const only = new Map(); for (const [p, x] of m) { const b = base.get(p); if (!b || b.v !== x.v) only.set(p, /^translate\(-50%, -50%\) /.test(b?.v || '') ? { ...x, v: x.v.replace(/^translate\(-50%, -50%\)\s*/, '') } : x); } return only; }); const there = per.filter(Boolean); if (!there.some((m) => m.size)) return /^::(before|after)$/.test(ps) && !h && there.length ? { name: ps, set: [['', 'drawn']], around: false } : null;
    if (!h && !ps) for (const [p, side, way] of [['min-width', 2, 1], ['min-height', 3, 1], ['max-width', 2, -1], ['max-height', 3, -1]]) { const felt = widths.some((w, k) => { const m = per[points.indexOf(w)]; const e = u.at[k]; const v = m && m.get(p)?.v; return v && e && e.on && !(/^[\d.]+px$/.test(v) && (e.box[side] - parseFloat(v)) * way > 1); }); if (!felt) for (const m of there) m.delete(p); } if (!there.some((m) => m.size)) return null;
    const set1 = [...new Set(there.flatMap((m) => [...m.keys()]))].sort().map((p) => { const own = there.some((m) => m.get(p)?.own); if (own) selfSet += 1; return [p, `${say(per.map((m) => (m ? m.get(p)?.v ?? '-' : '-')))}${own ? ' *' : ''}`]; }); const around = !!h && there.every((m) => [...m.values()].every((x) => x.rule && !x.rule.sel.chain.at(-1).hover)); return { name: ps, set: set1, around, hover: !!h };
  };
  let dark = 0; const label = (u) => { const e = u.at.find((x) => x && x.on) || u.at.find(Boolean); const k = u.at.indexOf(e); const w = flat(e.own); if (w) return `${e.tag} "${w.length > 28 ? `${w.slice(0, 28)}…` : w}"`; return e.on && e.box[2] ? `${e.tag} @ ${e.box.slice(0, 4).map((x) => Math.round(x)).join(',')}${k ? ` at ${widths[k]}` : ''}` : e.tag; };
  const SKIP = /^(script|style|noscript|template|title|br|path|g|defs|use|circle|ellipse|rect|line|polygon|polyline|lineargradient|radialgradient|stop|clippath|mask|symbol|source|track|option)$/i;
  const draft = (u) => { const e = u.at.find(Boolean); if (SKIP.test(e.tag)) return null; if (!u.at.some((x) => x && x.node)) { dark += 1; return null; } const rest = () => ['', '::before', '::after', ...(/^(input|textarea)$/.test(e.tag) ? ['::placeholder'] : []), ...(/^(li|summary)$/.test(e.tag) ? ['::marker'] : [])].map((p) => group(u, p, 0)); const over = ['', '::before', '::after'].map((p) => group(u, p, 1)).filter(Boolean); const comes = !drawn(u) && over.some((g) => g.set.some(([p]) => /^(opacity|visibility|display|transform|clip-path|(max-)?height)$/.test(p))); const groups = drawn(u) || comes ? [...rest().filter(Boolean), ...over] : []; const kids = merge((below.get(u) || []).filter((x) => !within || within.has(x)).map(draft).filter(Boolean)); return groups.length || kids.length ? { times: 1, tag: e.tag, label: `${label(u)}${comes ? ' (not seen at rest)' : ''}`, groups, kids } : null; }; // eslint-disable-line no-use-before-define
  const shape = (d) => `${d.tag}{${d.groups.map((g) => `${g.name}${g.hover ? 'h' : ''}${g.around ? 'a' : ''}:${g.set.map(([p]) => p).join()}`).join(';')}}[${d.kids.map((k) => `${k.times > 1 ? 'n' : ''}${shape(k)}`).join()}]`;
  /** Elements side by side that are built alike as one, values that differ given one by one. */
  function merge(list) {
    const out = []; for (const d of list) { const s = shape(d); if (out.length && out.at(-1).s === s) out.at(-1).all.push(d); else out.push({ s, all: [d] }); }
    const join = (all) => { const [a] = all; if (all.length === 1) return a; return { ...a, groups: a.groups.map((g, i) => ({ ...g, set: g.set.map(([p, v], j) => { const l = all.map((d) => d.groups[i].set[j][1]); const diff = new Set(l).size; return [p, diff === 1 ? v : diff > 6 || l.join(' / ').length > 200 ? `${v} (${diff} different values)` : l.join(' / ')]; }) })), kids: a.kids.map((k, i) => ({ ...join(all.map((d) => d.kids[i])), times: k.times })) }; }; return out.map(({ all }) => ({ ...join(all), times: all.length }));
  }
  const lines = []; const print = (d, depth) => { let next = depth; if (d.groups.length) { next += 1; lines.push(`${'  '.repeat(depth)}${d.times > 1 ? `${d.times}× ` : ''}${d.label} ${d.groups.map((g) => `{ ${g.hover ? `${g.around ? 'hovered around it' : 'hovered'}${g.name ? ` ${g.name}` : ''}: ` : g.name ? `${g.name}: ` : ''}${g.set.map(([p, v]) => `${p} ${v}`.trim()).join('; ')} }`).join(' ')}`); } else if (d.times > 1) { next += 1; lines.push(`${'  '.repeat(depth)}${d.times}× ${d.label}`); } for (const k of d.kids) print(k, next); }; for (const d of merge(tops.map(draft).filter(Boolean))) print(d, 0);
  const notes = [names && 'its grid uses names for lines or areas: the boxes say where each element stands', dark && `${dark} element(s) stand in a component's shadow root: their rules are not in the page's sheets`, selfSet && '"*" = stands on the element itself: a script may have set it, look at actions/record.md', /runs by itself/.test(lines.join('\n')) && 'what runs by itself changes with time: its steps are not here', boxed.size && `${boxed.size} rule(s) depend on the size of a container: not here`, unread && 'some media queries were not understood: not here', odd.selectors && `${odd.selectors} selector(s) of the whole site were not understood`, lost && 'some values need a custom property that no saved rule sets: not here'].filter(Boolean);
  /** What the keyboard's focus changes on the controls that are seen at width number k: [{ said, all: [element] }], the most frequent first. */
  const focus = (k) => {
    const w = widths[k]; const kinds = new Map(); const read = (t, h) => { const m = new Map(); for (const [p, x] of cascade(t, w, '', h)) if (RING.test(p) && !x.lost) { const v = bare(p, solve(k, w, x.v)); if (v !== null) m.set(p, v); } return m; };
    for (const e of sides[k].els) {
      const t = e.on && !e.state && trees[k].byRow.get(e.i); if (!t || t.attrs.tabindex === '-1' || t.attrs.disabled !== undefined || t.attrs.type === 'hidden' || !(/^(button|input|select|textarea|summary)$/.test(t.tag) || (t.tag === 'a' && t.attrs.href !== undefined) || t.attrs.tabindex !== undefined)) continue;
      const rest = read(t, 0); const now = read(t, 2); const line = now.get('outline') ?? now.get('outline-style') ?? 'auto'; const none = /(^|\s)(none|0(px)?)(\s|$)/.test(line) || /^0(px)?$/.test(now.get('outline-width') || ''); const own = !none && /^(auto|unset|initial|revert)$/.test(line);
      const set1 = [...now].filter(([p, v]) => (/^outline/.test(p) ? !none && !own : rest.get(p) !== v)).map(([p, v]) => `${p} ${v}`).sort(); const said = [...set1, own ? 'the browser\'s own ring' : none && 'no ring of the browser'].filter(Boolean).join('; '); kinds.set(said, [...(kinds.get(said) || []), e]);
    }
    return [...kinds].map(([said, all]) => ({ said, all })).sort((a, b) => b.all.length - a.all.length);
  };
  return { lines, notes, points, focus };
}
