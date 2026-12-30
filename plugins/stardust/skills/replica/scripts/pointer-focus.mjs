/* eslint-disable max-len, no-restricted-syntax, no-await-in-loop, object-curly-newline */
/**
 * skills/replica/scripts/pointer-focus.mjs — what the pointer and the keyboard focus change on a page, read without either: Chrome is told to draw a control as if it
 * were hovered or focused (CDP CSS.forcePseudoState), the page hears of nothing, nothing is pressed or moved.
 *
 * stitch-shot.mjs reads it once per frozen page, at 1440 px, after the picture and before the actions (baseline.json, `states`); page-file.mjs prints it in the head
 * of the page file and `page-file.mjs off` compares it with ours. It is told and fails nothing. What a page's own code does when the mouse comes stands in the
 * actions record. Not read: controls inside a component's shadow root, and what is not seen at rest, as the entries of a closed menu.
 * Of more than eight that are built alike and are the same at rest the others are taken for the same: one that differs with nothing in its markup to show it is not seen.
 */
export const STATES_WIDTH = 1440;
const LIMIT_MS = 5000; const MOST = 400; const KINDS = 8;

/** Runs IN THE PAGE: the controls that are seen, what is read of each and its values at rest. Changes no element: a constructed style sheet holds transitions still. */
function prepareInPage({ most, forMs }) {
  const PROPS = ['color', 'background-color', 'background-image', 'background-size', 'background-position', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'border-top-width', 'border-bottom-width', 'border-top-left-radius', 'text-decoration-line', 'text-decoration-color', 'text-underline-offset', 'box-shadow', 'opacity', 'visibility', 'transform', 'translate', 'scale', 'rotate', 'filter', 'fill', 'stroke', 'font-weight', 'letter-spacing', 'clip-path', 'outline-style', 'outline-width', 'outline-color', 'outline-offset', 'content', 'width', 'height'];
  const from = performance.now(); const CONTROL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[tabindex]:not([tabindex="-1"])';
  const seen = [...document.querySelectorAll(CONTROL)].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && b.right > 0 && b.bottom + window.scrollY > 0 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); });
  const flat = (s) => (s || '').replace(/\s+/g, ' ').trim(); const nodes = []; const at = new Map(); const nodeOf = (e) => { if (!at.has(e)) { at.set(e, nodes.length); nodes.push(e); } return at.get(e); };
  /** The part of the page that belongs to this control alone: a card whose links all lead to the same place. */
  const cardOf = (e) => { let c = e; for (let i = 0; i < 6 && c.parentElement && c.parentElement !== document.body; i += 1) { const p = c.parentElement; const all = p.querySelectorAll(CONTROL); if (p.getElementsByTagName('*').length > 60 || all.length > 6 || ![...all].every((x) => x === e || e.contains(x) || x.contains(e) || (e.href && x.href === e.href))) break; c = p; } return c; };
  const partsOf = (e) => {
    const card = cardOf(e); const inside = [...e.querySelectorAll('*')].slice(0, 14); const around = card === e ? [] : [card, ...card.querySelectorAll('*')].filter((x) => !e.contains(x)).slice(0, 14);
    const name = (x) => (/^(img|picture|video)$/i.test(x.localName) ? 'its picture' : x.closest('svg') ? 'its icon' : x === card ? 'the box around it' : x.contains(e) ? 'a box around it' : `its ${x.localName}`);
    return [[e, '', ''], ...inside.map((x) => [x, '', name(x)]), ...around.map((x) => [x, '', name(x)])].flatMap(([x, , n]) => [[x, '', n], ...(x === e || x.parentElement === e || x === card ? ['::before', '::after'].map((q) => [x, q, `${n ? `${n} ` : ''}${q}`]) : [])]);
  };
  const values = ([x, q]) => { const s = getComputedStyle(x, q || null); return q && /^(none|normal)$/.test(s.content) ? null : PROPS.map((p) => (!q && /^(content|width|height)$/.test(p) ? '' : s.getPropertyValue(p))); };
  const freeze = document.__sdFreeze; const timesOf = (x, q) => { const s = getComputedStyle(x, q || null); const n = s.transitionDuration.split(',').map((t) => parseFloat(t) || 0); return s.transitionProperty.split(',').map((p, i) => [p.trim(), n[i % n.length]]); };
  // the menu and the first screen come first, then the rest of the page: where the time ends, that is what is known
  const early = (e) => !!e.closest('header,nav,[role=banner],[role=navigation]') || e.getBoundingClientRect().top + window.scrollY < window.innerHeight; const place = new Map(seen.map((e, i) => [e, i])); const over = (part) => performance.now() - from > forMs * part;
  const built = (x) => `${x.localName}${[...x.attributes].filter((a) => /^(class|style|type|role|target|data-|aria-(?!label|describedby|controls|owns))/.test(a.name)).map((a) => `[${a.name}=${a.name === 'style' ? a.value.replace(/-?[\d.]+(px|%)|(z-index: *)-?\d+/g, '$20') : a.value}]`).join('')}`; const chains = new Map(); const path = (x) => { if (!x) return ''; if (!chains.has(x)) chains.set(x, `${path(x.parentElement)}>${built(x)}`); return chains.get(x); };
  // the markers of a map, the dates of a calendar: hundreds that are built alike. ALIKE of them are looked at; where those are the same at rest, all are
  const ALIKE = 8; const list = []; const alike = new Map(); const more = [];
  for (const e of [...seen.filter(early), ...seen.filter((x) => !early(x))]) { const k = `${path(e)}|${e.disabled}|${[...e.querySelectorAll('*')].slice(0, 14).map(built).join()}`; const l = alike.get(k) || alike.set(k, []).get(k); const c = { e, group: l }; if (l.length < ALIKE) { l.push(c); if (list.length < most) list.push(c); } else more.push(c); }
  const calm = new CSSStyleSheet(); const any = ':is(*,#x#x#x#x)'; calm.replaceSync(`${any},${any}::before,${any}::after{transition:none!important}`); // stronger than a rule of the page that says !important itself
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, calm];
  const playing = ([x, q]) => x.getAnimations({ subtree: !!q }).filter((a) => a.effect?.target === x && (a.effect.pseudoElement || '') === q);
  const framed = (a) => Object.keys(Object.assign({}, ...a.effect.getKeyframes())).filter((x) => !/^(offset|computedOffset|easing|composite)$/.test(x)).map((x) => [x.replace(/[A-Z]/g, (u) => `-${u.toLowerCase()}`), x]);
  /** Its parts, their values at rest and what plays, as far as the time goes: → those that were looked at. */
  const look = (l, part) => {
    const got = []; if (freeze) freeze.disabled = true; calm.disabled = true; // for this moment only: under both every duration is 0
    for (const c of l) { if (over(part * 0.5)) break; c.parts = partsOf(c.e); c.times = c.parts.map(([x, q]) => timesOf(x, q)); got.push(c); } if (freeze) freeze.disabled = false; calm.disabled = false;
    for (const c of got) { if (over(part)) break; c.rest = c.parts.map(values); c.plays = c.parts.map((p) => playing(p).map((a) => a.animationName)); } return got.filter((c) => c.plays);
  };
  // built alike and with the same values at rest: what is read of one is true of all, as of the cards of a list
  const kinds = new Map(); const known = look(list, 0.8); list.length = 0; const kindOf = (c) => { const k = JSON.stringify([path(c.e), c.e.disabled, c.parts.map(([x, q, name]) => [built(x), q, name]), c.rest]); if (!kinds.has(k)) kinds.set(k, list.length); c.like = kinds.get(k); list.push(c); }; known.forEach(kindOf);
  const loose = (c) => (c.loose ??= JSON.stringify([c.parts.length, c.rest]).replace(/(matrix\((?:[^,)]*,){4})[^)]*\)/g, '$1)')); // where a marker is placed is no difference
  const [same, apart] = [[], []]; for (const c of more) { const g = c.group; if (!g.every((x) => x.rest)) continue; (g.every((x) => loose(x) === loose(g[0])) ? same : apart).push(c); } // eslint-disable-line no-continue
  look(apart.slice(0, Math.max(0, most - list.length)), 1).forEach(kindOf); for (const c of same) { c.like = c.group[0].like; list.push(c); }
  list.forEach((c, n) => { // where the pointer would stand on it: only one of each kind is asked
    c.chain = []; c.node = null; if (c.like !== n) return; for (let x = c.e; x; x = x.parentElement) c.chain.push(nodeOf(x)); const b = c.e.getClientRects()[0]; const [mx, my] = [b.left + b.width / 2, b.top + b.height / 2]; const under = (x) => [...x.children].reverse().find((y) => [...y.getClientRects()].some((q) => q.left <= mx && mx <= q.right && q.top <= my && my <= q.bottom));
    for (let deep = under(c.e); deep; deep = under(deep)) c.chain.unshift(nodeOf(deep)); c.node = nodeOf(c.e); // the pointer stands on the innermost element
  });
  const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }); const inks = new Map();
  const ink = (c) => { if (!inks.has(c)) { pen.clearRect(0, 0, 1, 1); pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data; inks.set(c, a ? `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}${a === 255 ? '' : `/${Math.round((a / 255) * 100) / 100}`}` : 'none'); } return inks.get(c); };
  const colour = (v) => v.replace(/\b(rgba?|hsla?|oklab|oklch|lab|lch|color)\([^()]*\)/g, ink); const layers = (v) => v.split(/,(?![^(]*\))/).map((x) => colour(x.trim())).filter((x) => !/^none\b/.test(x) && !/^\S+( 0px){4}/.test(x)).map((x) => x.replace(/(\d)px/g, '$1').replace(/\b0( 0)*$/, '0')).join(', ') || 'none';
  const said = (v) => (v === '' ? 'none' : colour(v).replace(/url\("?([^")]*)"?\)/g, (_, u) => `url(${u.startsWith('data:') ? 'data' : u.split(/[?#]/)[0].split('/').pop()})`).replace(/matrix\(([^)]*)\)/, (m, l) => { const [a, b, c, d, x, y] = l.split(',').map((n) => Math.round(Number(n) * 1000) / 1000); return b || c ? `turned ${Math.round((Math.atan2(b, a) * 180) / Math.PI)}°` : [a !== 1 || d !== 1 ? `scale(${a === d ? a : `${a}, ${d}`})` : '', x || y ? `translate(${x}px, ${y}px)` : ''].filter(Boolean).join(' ') || 'none'; })).slice(0, 90);
  /** What is different now from the values at rest → text, '' = nothing. */
  const changes = (n) => {
    const c = list[n]; const by = new Map(); const out = [];
    c.parts.forEach((p, k) => {
      const now = values(p); const was = c.rest[k]; const own = new Map(); if (!now && !was) return; if (!now || !was) { out.push(`${p[2]} ${now ? 'comes' : 'goes'}`); return; } const v = (l, name) => l[PROPS.indexOf(name)];
      PROPS.forEach((name, i) => {
        if (now[i] === was[i]) return; if (/^outline-(width|color|offset)$/.test(name) && v(now, 'outline-style') === 'none') return; if (name === 'text-decoration-color' && v(now, 'text-decoration-line') === 'none') return;
        const side = /^border-(\w+)-color$/.exec(name); if (side && (parseFloat(getComputedStyle(p[0], p[1] || null).getPropertyValue(`border-${side[1]}-width`)) || 0) === 0) return; const [a, b] = (name === 'box-shadow' ? [was[i], now[i]].map((x) => (x === 'none' ? x : layers(x))) : [was[i], now[i]].map(said)); if (a !== b) own.set(name, `${a} → ${b}`);
      });
      // an animation that the state starts: from its first to its last frame, as it says itself. Its value of this moment is one on the way
      const plays = playing(p); for (const a of plays) for (const [name] of framed(a)) own.delete(name);
      const starts = plays.filter((a) => a instanceof CSSAnimation && !c.plays[k].includes(a.animationName)).map((a) => {
        const f = a.effect.getKeyframes(); const { duration, iterations } = a.effect.getTiming(); const l = framed(a);
        return `plays ${l.map(([name, x]) => `${name} ${said(f[0][x] || '')} → ${said(f.at(-1)[x] || '')}`).join(', ')} in ${Math.round(duration) / 1000} s${iterations === Infinity ? ', again and again' : ''}`;
      });
      const sides = ['top', 'right', 'bottom', 'left'].map((s) => own.get(`border-${s}-color`)).filter(Boolean); if (sides.length > 1 && new Set(sides).size === 1) { for (const s of ['top', 'right', 'bottom', 'left']) own.delete(`border-${s}-color`); own.set('border-color', sides[0]); }
      if (own.get('text-decoration-color') === own.get('color')) own.delete('text-decoration-color'); if (own.has('outline-style') && !/^(none|auto)$/.test(v(now, 'outline-style')) && ink(v(now, 'outline-color')) === 'none') for (const x of ['style', 'width', 'color', 'offset']) own.delete(`outline-${x}`); // drawn in no colour
      if (own.has('outline-style')) { const style = v(now, 'outline-style'); own.set('outline', style === 'none' ? 'goes' : style === 'auto' ? 'the browser\'s own ring' : `${v(now, 'outline-width')} ${style} ${said(v(now, 'outline-color'))}, ${v(now, 'outline-offset')} off`); for (const x of ['style', 'width', 'color', 'offset']) own.delete(`outline-${x}`); }
      for (let x = p[1] ? p[0] : p[0].parentElement; x; x = x.parentElement) { const above = by.get(x); if (above) for (const [name, t] of own) if (/^(color|fill|stroke|visibility|font-weight|letter-spacing|text-underline-offset)$/.test(name) && above.get(name) === t) own.delete(name); } // it only inherits it
      if (p[1] && own.has('width') && was[PROPS.indexOf('width')] === '0px') { const w = p[0].getBoundingClientRect().width; if (Math.abs(parseFloat(v(now, 'width')) - w) < 1) own.set('width', '0 → its full width'); }
      if (!p[1]) by.set(p[0], new Map([...own])); if (!own.size && !starts.length) return;
      const secs = Math.max(0, ...c.times[k].filter(([name]) => name === 'all' || [...own.keys()].some((o) => o === name || o.startsWith(`${name}-`) || name.startsWith(`${o}-`))).map(([, t]) => t)); out.push(`${p[2] ? `${p[2]}: ` : ''}${[...(own.size ? [`${[...own].map(([name, t]) => `${name} ${t}`).join(', ')}${secs ? ` in ${Math.round(secs * 100) / 100} s` : ''}`] : []), ...starts].join(', ')}`);
    });
    return [...new Set(out)].join('; ').slice(0, 420);
  };
  const words = ({ e }) => flat(e.innerText || e.getAttribute('aria-label') || e.getAttribute('title') || e.querySelector('img[alt]')?.alt || e.getAttribute('placeholder') || e.getAttribute('name') || e.href?.split('/').filter(Boolean).pop()).slice(0, 60);
  const about = list.map((c) => ({ at: place.get(c.e), tag: c.e.localName, words: words(c), place: c.e.href || '', cursor: getComputedStyle(c.e).cursor, tab: !!c.e.href && /^_blank$/i.test(c.e.target || document.querySelector('base[target]')?.target || ''), off: !!c.e.disabled || c.e.tabIndex < 0, like: c.like, node: c.node, chain: c.chain }));
  return { nodes, changes, about, seen: seen.length, end: () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== calm); } };
}

/** Reads the open page. → { width, seen, read, ms, hover: [text], focus: [text], each: [[tag, words, place, cursor, new tab 0|1, number in hover, number in focus]] }: -1 = nothing changes, -2 = not known, it changes by itself or cannot have the focus */
export async function readStates(page, { width = STATES_WIDTH, limitMs = LIMIT_MS, most = MOST } = {}) {
  const t0 = Date.now(); const cdp = await page.context().newCDPSession(page); let it = null; const forced = new Map();
  const call = async (fn, ...args) => { const r = await cdp.send('Runtime.callFunctionOn', { objectId: it, functionDeclaration: fn, arguments: args.map((value) => ({ value })), returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text); return r.result.value; };
  try {
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable'); await cdp.send('DOM.getDocument', { depth: 0 });
    const made = await cdp.send('Runtime.evaluate', { expression: `(${prepareInPage})(${JSON.stringify({ most, forMs: limitMs / 2 })})` }); if (made.exceptionDetails) throw new Error(made.exceptionDetails.exception?.description?.split('\n')[0] || made.exceptionDetails.text); it = made.result.objectId;
    const { about, seen } = await call('function () { return { about: this.about, seen: this.seen }; }'); const { result: array } = await cdp.send('Runtime.callFunctionOn', { objectId: it, functionDeclaration: 'function () { return this.nodes; }' });
    const { result: own } = await cdp.send('Runtime.getProperties', { objectId: array.objectId, ownProperties: true }); const objects = own.filter((p) => /^\d+$/.test(p.name)).map((p) => p.value.objectId); const ids = []; const idOf = async (n) => { ids[n] ??= (await cdp.send('DOM.requestNode', { objectId: objects[n] })).nodeId; }; // each when it is needed: thousands at once take longer than the reading
    const force = async (want) => { const now = [...forced.keys()].filter((n) => !want.has(n)).map((n) => [n, []]); for (const [n, l] of want) if (String(forced.get(n)) !== String(l)) now.push([n, l]); for (const [n] of now) await idOf(n); for (const [n, l] of now) if (l.length) forced.set(n, l); else forced.delete(n); await Promise.all(now.map(([n, l]) => cdp.send('CSS.forcePseudoState', { nodeId: ids[n], forcedPseudoClasses: l }))); };
    const found = about.map(() => ({ hover: '', focus: '' })); const change = (n) => call('function (n) { return this.changes(n); }', n); const one = about.map((a, n) => [n, a]).filter(([n, a]) => a.like === n); const done = new Set(); const late = () => Date.now() - t0 > limitMs; // one of each kind is read, the others are like it
    // twenty under the pointer, then the same with the focus: what stands around the next control keeps its state, and Chrome does not draw the whole page anew for each
    for (let i = 0; i < one.length && !late(); i += 20) {
      const some = one.slice(i, i + 20); for (const [n, a] of some) { if (late()) break; await force(new Map(a.chain.map((x) => [x, ['hover']]))); found[n].hover = await change(n); a.under = true; }
      for (const [n, a] of some) {
        if (late() || !a.under) break; if (!a.off) { await force(new Map(a.chain.slice(a.chain.indexOf(a.node)).map((x) => [x, x === a.node ? ['focus', 'focus-visible', 'focus-within'] : ['focus-within']]))); found[n].focus = await change(n); } done.add(n);
      }
    }
    await force(new Map()); const alone = new Set(await call('function (l) { return l.filter((n) => this.changes(n)); }', [...done].filter((n) => found[n].hover || found[n].focus))); // it changes without any of the two
    const kinds = { hover: [], focus: [] }; const number = (kind, text) => { if (!text) return -1; const i = kinds[kind].indexOf(text); return i < 0 ? kinds[kind].push(text) - 1 : i; };
    const each = about.filter((a) => done.has(a.like)).sort((a, z) => a.at - z.at).map((a) => [a.tag, a.words, a.place, a.cursor, a.tab ? 1 : 0, ...(alone.has(a.like) ? [-2, -2] : [number('hover', found[a.like].hover), a.off ? -2 : number('focus', found[a.like].focus)])]);
    return { width, seen, read: each.length, ...(alone.size ? { moves: alone.size } : {}), ms: Date.now() - t0, ...kinds, each };
  } finally {
    if (it) await call('function () { this.end(); }').catch(() => {}); for (const n of forced.keys()) forced.delete(n);
    await cdp.detach().catch(() => {}); // what is still forced goes with the session
  }
}

const nameOf = ([tag, words]) => `${tag}${words ? ` "${words.length > 30 ? `${words.slice(0, 29).trim()}…` : words}"` : ''}`;
const named = (l) => { const names = [...new Set(l.map(nameOf))]; return `${names.slice(0, 3).join(', ')}${names.length > 3 ? ', …' : ''}`; };
const grouped = (each, of) => { const by = new Map(); for (const x of each) { const k = of(x); if (k !== null) by.set(k, [...(by.get(k) || []), x]); } return [...by].sort((a, b) => b[1].length - a[1].length); };
const listed = (title, l, say, rest) => (l.length ? [title, ...l.slice(0, KINDS).map(([k, all]) => `- ${all.length} control${all.length > 1 ? 's' : ''} (${named(all)}): ${say(k)}`), ...(l.length > KINDS ? [`- ${l.length - KINDS} more kinds, ${l.slice(KINDS).reduce((n, [, all]) => n + all.length, 0)} controls: ${named(l.slice(KINDS).flatMap(([, all]) => all))}`] : []), ...rest] : rest);
/** The part of the page file. Pure. */
export function stateLines(r) {
  const { each } = r; const usual = (x) => /^(a|button|summary)$/.test(x[0]) ? x[3] !== 'pointer' : /^(input|textarea|select)$/.test(x[0]) ? !/^(text|auto|default|pointer)$/.test(x[3]) : x[3] !== 'pointer'; const still = each.filter((x) => x[5] === -1).length; const noRing = each.filter((x) => x[6] === -1); const tabs = each.filter((x) => x[4]);
  return [`Read at ${r.width} px on the live page, without the pointer or Tab: no check compares it, build it with the block. "→" = from rest to that state.${r.read < r.seen ? ` ${r.seen - r.read} of ${r.seen} controls were not read: no time left.` : ''}${r.moves ? ` ${r.moves} that change by themselves are left out.` : ''} What a script does when the mouse comes: actions/record.md`,
    ...listed('Under the pointer:', grouped(each, (x) => (x[5] >= 0 ? r.hover[x[5]] : null)), (k) => k, still ? [`- ${still} control${still > 1 ? 's' : ''}: nothing changes`] : []),
    ...listed('With the keyboard focus:', grouped(each, (x) => (x[6] >= 0 ? r.focus[x[6]] : null)), (k) => k, noRing.length ? [`- ${noRing.length} control${noRing.length > 1 ? 's' : ''} (${named(noRing)}): nothing is seen`] : []),
    ...listed('The pointer\'s shape, where it is not the usual one:', grouped(each, (x) => (usual(x) ? x[3] : null)), (k) => k, []),
    ...(tabs.length ? [`Links that open a new tab: ${tabs.length} (${named(tabs)})`] : [])];
}
/** A change in its pieces: { 'a part: color #000000 → #ffffff': '0.3' (seconds, or '') }. Ours is built of other elements: a part has no name here. */
function piecesOf(text) {
  const by = {}; for (const seg of text ? text.split('; ') : []) {
    const m = /^((?:its|the|a) [^:]*?)( ?::(?:before|after))?: |^(::(?:before|after)): /.exec(seg); const part = m ? `${m[1] ? 'a part' : ''}${m[2] || m[3] || ''}: `.replace(' ::', '::') : ''; const body = m ? seg.slice(m[0].length) : seg;
    const secs = / in ([\d.]+) s\b/.exec(body)?.[1] || ''; for (const x of body.replace(/ in [\d.]+ s\b/g, '').split(/, (?=[a-z][a-z-]+ )/)) by[`${part}${x}`] = secs;
  } return by;
}
/** What is not the same on ours: controls with the same words, in their order, one line for each piece. Pure. → { compared, lines } */
export function statesOff(live, ours) {
  const key = (x) => x[1].toLowerCase(); const by = new Map(); for (const x of ours.each) by.set(key(x), [...(by.get(key(x)) || []), x]); const off = []; let compared = 0;
  for (const x of live.each) {
    const y = x[1] && by.get(key(x))?.shift(); if (!y) continue; compared += 1; // eslint-disable-line no-continue
    for (const [k, kind, name] of [[5, 'hover', 'under the pointer'], [6, 'focus', 'with the keyboard focus']]) {
      if (x[k] === -2 || y[k] === -2) continue; const [a, b] = [piecesOf(live[kind][x[k]]), piecesOf(ours[kind][y[k]])]; // eslint-disable-line no-continue
      for (const [t, secs] of Object.entries(a)) if (!(t in b)) off.push([`${name}, missing here: ${t}${secs ? ` in ${secs} s` : ''}`, x]); else if (secs !== b[t]) off.push([`${name}, ${t}: ${b[t] ? `in ${b[t]} s` : 'at once'}, source: ${secs ? `in ${secs} s` : 'at once'}`, x]);
      for (const t of Object.keys(b)) if (!(t in a)) off.push([`${name}, only here: ${t}`, x]);
    }
    if (x[3] !== y[3]) off.push([`the pointer's shape: ${y[3]}, source: ${x[3]}`, x]); if (x[4] !== y[4]) off.push([y[4] ? 'opens a new tab, the source\'s does not' : 'opens no new tab, the source\'s does', x]);
  }
  const l = grouped(off, (x) => x[0]).map(([k, all]) => `${all.length} control${all.length > 1 ? 's' : ''} (${named(all.map((x) => x[1]))}): ${k}`); return { compared, lines: l };
}
