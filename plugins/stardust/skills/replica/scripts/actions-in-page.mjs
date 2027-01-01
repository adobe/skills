/* eslint-disable no-restricted-syntax, max-len, no-use-before-define, no-continue, no-undef */
/**
 * skills/replica/scripts/actions-in-page.mjs
 *
 * The browser side of the action check (actions-use.mjs drives it, actions-compare.mjs judges it): which controls a visitor
 * sees, what is visible now, and the lock that keeps every form on the page. watchActions and installActions run in the
 * page, the second one with the functions it shares with others (withAnswers). A library: no CLI.
 */

import { existsSync } from 'node:fs';

const LOCK = ['../../stardust/scripts/live-lock.mjs', '../stardust/live-lock.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!LOCK) throw new Error('actions-in-page: live-lock.mjs not found (looked in ../../stardust/scripts/ and ../stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
/** What keeps every press from changing anything for the site: the network stop and the names. One file for all skills. */
export const { lockChanges, pressFacts, sayStopped, waitedFor, whyNot, wouldChange } = await import(LOCK.href);

/**
 * Before the page's own code, in every frame: remembers which elements listen to a click or a pointer, and holds back
 * every form once it is armed. The live side is armed after its picture (armScript), so its load is what it always was.
 */
export function watchActions(armed) {
  if (window.__sdActions) return;
  const S = { sent: [], listens: new WeakMap() }; try { performance.setResourceTimingBufferSize(4000); } catch { /* not here */ } // what it loads is asked for later (live-lock.mjs); 250 is the browser's own limit
  Object.defineProperty(window, '__sdActions', { value: S });
  const on = () => armed || window.__sdArmed === true;
  const add = EventTarget.prototype.addEventListener;
  const pointer = /^(click|mousedown|pointerdown|touchstart|mouseenter|mouseover|pointerenter)$/;
  EventTarget.prototype.addEventListener = function addEventListener(type, ...rest) {
    try { if (this instanceof Element && pointer.test(type)) S.listens.set(this, true); } catch { /* another frame's element */ }
    return add.call(this, type, ...rest);
  };
  const note = (form, how) => {
    let to = form.getAttribute('action') || ''; try { to = new URL(to, document.baseURI).href; } catch { /* as it is written */ }
    S.sent.push({ how, to: to.slice(0, 200), method: String(form.getAttribute('method') || 'get').toLowerCase() });
  };
  add.call(window, 'submit', (e) => { if (!on()) return; e.preventDefault(); e.stopImmediatePropagation(); note(e.target, 'event'); }, true);
  // A link to another page, once the actions are used: its click is stopped here, first of all. A site that changes the page by script asks whether it was (every router does), and
  // no lock on the network sees such a change. At the change of the address it would be too late: the new page is drawn before or without it. `its`: the page's own code stopped it, so it leads nowhere
  add.call(window, 'click', (e) => {
    S.click = null; if (!on() || !window.__sdAct || S.free || window !== window.top) return; const a = e.composedPath().find((n) => n.localName === 'a' && typeof n.href === 'string' && n.hasAttribute('href'));
    if (!a || !/^https?:$/.test(a.protocol) || (a.target && !/^_(self|top|parent)$/i.test(a.target)) || (a.origin === location.origin && a.pathname === location.pathname)) return;
    const c = { a, its: false }; S.click = c; e.preventDefault(); const its = () => { c.its = true; };
    Object.defineProperties(e, { preventDefault: { value: its }, returnValue: { get: () => false, set: (v) => { if (v === false) its(); } } });
  }, true);
  /** The link of the last click, if that was stopped: { to: where it would have gone, its }. */
  S.stopped = () => { const c = S.click; S.click = null; return c && { to: c.a.href.split('#')[0], its: c.its }; };
  const native = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function submit() { if (on()) note(this, 'script'); else native.call(this); };
}
export const watchScript = (armed) => `(${watchActions})(${armed === true});`;
export const armScript = 'window.__sdArmed = true;';

// ---- a closed <details>: the same two functions, letter for letter, stand in diff/scripts/clip-probe.mjs (test/shut-answer.test.mjs) ----
/**
 * In the page: how the answer of a <details> is closed to a visitor. '' = it is not; 'all' = nothing in it is drawn; 'box' = it is cut to no size, and
 * only what is laid out against something further out is seen. The browser closes it by itself, unless the page's own styles for ::details-content say
 * otherwise: made visible and cut to height 0, or open for good. That box is no element, so no walk through the elements meets it.
 */
export function answerShut(d) {
  if (!CSS.supports('selector(::details-content)')) return d.open ? '' : 'all';
  const s = getComputedStyle(d, '::details-content');
  if (s.display === 'none' || s.contentVisibility === 'hidden' || Number(s.opacity) === 0 || /inset\((100|50)%/.test(s.clipPath)) return 'all';
  return s.display !== 'contents' && /hidden|clip|scroll|auto/.test(`${s.overflowX} ${s.overflowY}`) && (parseFloat(s.height) <= 2 || parseFloat(s.width) <= 2) ? 'box' : '';
}
/** In the page, with answerShut: does an element stand in the closed answer of a <details>? Its first <summary> does not, whatever else is closed. */
export function inShutAnswer(e) {
  for (let at = e; at; at = at.getRootNode().host) {
    for (let d = at.parentElement?.closest('details'); d; d = d.parentElement?.closest('details')) {
      const how = answerShut(d); if (!how) continue; let c = at; let out = '';
      for (; ; c = c.parentElement) { const { position } = getComputedStyle(c); if (out === 'absolute' && position !== 'static') out = ''; if (/fixed|absolute/.test(position) && out !== 'fixed') out = position; if (c.parentElement === d) break; }
      if (c !== d.querySelector(':scope > summary') && (how === 'all' || !out)) return true;
    }
  }
  return false;
}
/** In the page: a control that is there and cannot be used now, a slider's arrow at its end. */
export function switchedOff(e) { return e.disabled === true || e.getAttribute('aria-disabled') === 'true' || /(^|[\s_-])(swiper-button-disabled|slick-disabled|is-disabled)([\s_-]|$)/.test(e.getAttribute('class') || ''); }
/** A function that runs in the page together with these, as text for page.evaluate. */
export const withAnswers = (fn) => `(() => { ${answerShut}\n${inShutAnswer}\n${switchedOff}\n${pressFacts}\n return (${fn})(); })()`;

/**
 * Asks every frame of the page. One whose document has not come (a film that never answers) says nothing, not even an error, and holds up whoever waits for it: it gets `ms`,
 * then it counts as `none`. What has to be in it for certain is an init script of the context: that is there when its document comes.
 */
export const inFrames = (page, script, none, arg, ms = 2000) => Promise.all(page.frames().map((f) => { let t; return Promise.race([f.evaluate(script, arg).catch(() => none), new Promise((ok) => { t = setTimeout(ok, ms, none); })]).finally(() => clearTimeout(t)); }));

/** In the page, with switchedOff, when its picture is taken: how far every box is scrolled, and which controls are switched off. startNow asks for it again. */
export function markStart() {
  const S = { boxes: new Map(), controls: new Map() }; window.__sdStart = S;
  const walk = (root) => root.querySelectorAll('*').forEach((e) => {
    if (e !== document.body) S.boxes.set(e, [e.scrollLeft, e.scrollTop]); if (e.shadowRoot) walk(e.shadowRoot);
    if (e.matches('button,input,select,a,[role=button],[role=tab],[aria-disabled],[class*=disabled]')) S.controls.set(e, switchedOff(e));
  }); walk(document.body);
}
/** In the page, with switchedOff: what is not as it was then, [{ box, x, y, w, h, from, to }] and [{ control, x, y, w, h, off: is it now }]. What shows no box says nothing. */
export function startNow() {
  const out = []; const S = window.__sdStart; const at = (e) => { const b = e.getBoundingClientRect(); return e.isConnected && b.width > 2 && b.height > 2 ? { x: Math.round(b.left), y: Math.round(b.top + scrollY), w: Math.round(b.width), h: Math.round(b.height) } : null; }; if (!S) return out;
  S.boxes.forEach((from, e) => { const to = [e.scrollLeft, e.scrollTop]; if (from.every((v, i) => Math.abs(v - to[i]) <= 1)) return; const b = at(e); if (b) out.push({ box: `${e.localName}${e.id ? `#${e.id}` : e.classList.length ? `.${e.classList[0]}` : ''}`, ...b, from: from.map(Math.round), to: to.map(Math.round) }); });
  S.controls.forEach((was, e) => { const off = switchedOff(e); const b = off !== was && at(e); if (b) out.push({ control: String(e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || e.className).replace(/\s+/g, ' ').trim().slice(0, 40), ...b, off }); });
  return out;
}

/** Once, on the loaded page: window.__sdAct, what actions-use.mjs asks. Places are page coordinates in px. */
export function installActions() {
  if (window.__sdAct) return;
  const clean = (t) => String(t || '').replace(/[\s\u200b\u00ad]+/g, ' ').trim();
  // consent tools, accessibility tools, walls of social posts: another company's, not the page's own work. A tool also writes its state on the page itself (<html class="show--consent">): that is no part of it
  const FOREIGN = ['[class*="es-button-base"]', '[class*="embedsocial" i]', '#onetrust-consent-sdk', '#onetrust-pc-sdk', '.ot-sdk-show-settings', '[id^="ot-sdk"]', '#CybotCookiebotDialog', '#usercentrics-root',
    '#cc-main', '#ccc', '#ccc-icon', '[class^="ccc-"]', '[id*="trustarc"]', '[id*="truste"]', '[class*="cookie-control" i]', '[class*="cookiecontrol" i]', '[id*="cookie-control" i]', '[class*="consent" i]', '[id*="consent" i]',
    '[id*="userway" i]', '[class*="userway" i]', '[class*="uwy" i]', '[id*="accessib" i][class*="widget" i]'].map((s) => `${s}:not(html):not(body)`).join();
  const WALL = '[class*=storystream i],[id*=storystream i],[class*=stackla i],[class*=flockler i],[class*=taggbox i],[class*=curalate i],[class*=instagram i]';
  const FOREIGN_WORDS = /\bcookie[- ]?(control|pref|setting|consent|notice)|(manage|set|tailor|your|accept|reject)( \w+)? cookies?\b|accessibility (tool|menu|widget)|enable accessibility/i;
  // the footer's button for the cookie window often has one word only, and its window would then lie over everything used after it. A link to the site's own page of that name, a tab and an opener are the page's own
  const opensCookies = (e, kind) => /^(button|plain)$/.test(kind) && /^cookies?$/i.test(spoken(e)) && where(e) === 'footer' && !goes(link(e)) && !(link(e) && chapter(link(e))) && !e.matches('summary,[role=tab],[aria-expanded],[aria-selected],[aria-pressed]');
  const listens = (e) => window.__sdActions?.listens.has(e);
  const up = (e) => e.parentElement || e.getRootNode().host || null;

  // ---- visible to a visitor: painted, on the page, not cut to nothing by an ancestor. What an ancestor lets through is worked out once per look
  let windows = new Map(); let styles = new Map(); let pins = new Map();
  const fresh = () => { windows = new Map(); styles = new Map(); pins = new Map(); };
  const styleOf = (e) => {
    let c = styles.get(e);
    if (!c) { const s = getComputedStyle(e); const none = s.display === 'contents'; // no box of its own: it holds nothing and cuts nothing
      c = none ? { position: 'static', x: 'visible', y: 'visible', path: 'none', boxed: false, clip: 'auto', cursor: s.cursor, back: s.backgroundColor } : { position: s.position, x: s.overflowX, y: s.overflowY, path: s.clipPath, boxed: /^inset\([^-]*\)/.test(s.clipPath) || (s.display !== 'inline' && /paint|content|strict/.test(s.contain)), clip: s.clip, cursor: s.cursor, back: s.backgroundColor }; styles.set(e, c); }
    return c;
  };
  const NONE = [0, 0, 0, 0];
  const meet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  const holder = (e) => { // the nearest ancestor that can cut it off
    const { position } = styleOf(e); if (position === 'fixed') return null;
    let p = up(e); if (position === 'absolute') while (p && p !== document.body && styleOf(p).position === 'static') p = up(p);
    return p && p !== document.body && p !== document.documentElement ? p : null;
  };
  const tabRow = (e) => e.matches('[role=tablist]') || e.querySelectorAll(':scope > [role=tab], :scope > button, :scope > li > button, :scope > li[role=tab]').length > 1;
  // what is fixed to the window (its container is no other box, a transformed one for example) is never reached by scrolling the page: gone when it stands above or wholly below the window
  const pinned = (e) => styleOf(e).position === 'fixed' && e.offsetParent === null; const sunk = (e) => e.getBoundingClientRect().top >= innerHeight - 1.5;
  const around = (e) => { const h = holder(e); return h ? through(h) : pinned(e) ? [0, 0, innerWidth, sunk(e) ? 0 : 1e7] : [0, -scrollY, innerWidth, 1e7]; };
  const through = (e) => { // the part of the page an element's children can be seen in: [left, top, right, bottom]
    if (windows.has(e)) return windows.get(e);
    let r = around(e); const s = styleOf(e);
    if (s.path !== 'none' && /inset\((100|50)%|inset\([^)]* 100%/.test(s.path)) r = NONE;
    else if (s.position === 'absolute' && /^rect\((0|1)px,? (0|1)px,? (0|1)px/.test(s.clip)) r = NONE;
    else if (s.x !== 'visible' || s.y !== 'visible' || s.boxed) { // cut off sideways, in height (overflow-y: clip leaves the other one visible), or both
      const b = e.getBoundingClientRect(); const wide = s.x === 'visible' && !s.boxed; const high = s.y === 'visible' && !s.boxed; const cut = meet(r, [wide ? -1e7 : b.left, high ? -1e7 : b.top, wide ? 1e7 : b.right, high ? 1e7 : b.bottom]); const some = cut[2] - cut[0] > 2 && cut[3] - cut[1] > 2;
      // what a visitor reaches by scrolling a panel counts; a row of tabs is moved sideways the same way
      r = /auto|scroll/.test(s.y) && b.height > 2 && cut[3] - cut[1] > 2 ? [cut[0], -1e7, cut[2], 1e7] : cut;
      if (/auto|scroll/.test(s.x) && some && e.scrollWidth > e.clientWidth + 2 && tabRow(e)) r = [-1e7, r[1], 1e7, r[3]];
    }
    windows.set(e, r); return r;
  };
  const shown = (e) => {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) return false;
    if (through(e) === NONE && styleOf(e).path === 'none') return false;
    const r = meet(around(e), [b.left, b.top, b.right, b.bottom]); return r[2] - r[0] > 1.5 && r[3] - r[1] > 1.5 && !inShutAnswer(e);
  };
  const pinOf = (e) => { if (!pins.has(e)) { const h = pinned(e) ? null : holder(e); pins.set(e, pinned(e) ? e : h && pinOf(h)); } return pins.get(e); }; // the fixed box it stands in
  const all = () => {
    const out = [];
    const walk = (root) => root.querySelectorAll('*').forEach((e) => { if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|BR)$/i.test(e.tagName) || e.ownerSVGElement) return; out.push(e); if (e.shadowRoot) walk(e.shadowRoot); });
    walk(document.body); return out;
  };

  // ---- words and links
  const own = (e) => (e.localName === 'details' && answerShut(e) ? '' : clean([...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' ')));
  const link = (e) => e.closest('a[href]');
  const goes = (a) => !!a && !/^(#|javascript:|$)/i.test(a.getAttribute('href') || '');
  const turns = (a) => { try { const u = new URL(a.href); return goes(a) && u.origin === location.origin && u.pathname === location.pathname && u.search !== location.search && !!u.search; } catch { return false; } }; // another part of this page's own list
  /** A link to a place in this page: the name of the place, or null. */
  const chapter = (a) => {
    try { const u = new URL(a.href); if (!u.hash || (!/^#/.test(a.getAttribute('href')) && u.href.split('#')[0] !== location.href.split('#')[0])) return null; const k = decodeURIComponent(u.hash.slice(1)); return k && k !== 'top' ? k : null; } catch { return null; }
  };
  const named = (k) => document.getElementById(k) || document.getElementsByName(k)[0];
  /** The first words a visitor reads at a place; null when the page has no such place. */
  const wordsAt = (k) => {
    const from = named(k); if (!from) return null; let s = '';
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); walk.currentNode = from;
    for (let n = walk.nextNode(); n && s.length < 160; n = walk.nextNode()) if (n.nodeValue.trim() && n.parentElement.checkVisibility({ visibilityProperty: true }) && !inShutAnswer(n.parentElement) && !n.parentElement.closest('script,style,noscript')) s += ` ${n.nodeValue}`;
    return clean(s).slice(0, 160);
  };
  /** No such place: the headings that share a word with the link or the place's name, nearest first. One of them may be meant, under an id of its own. */
  const headsLike = (k, said) => {
    const bits = (t) => new Set(clean(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)); const want = bits(`${k} ${said}`);
    return [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => { const has = bits(h.textContent); return { id: h.id, t: clean(h.textContent).slice(0, 120), n: [...has].filter((w) => want.has(w)).length / (has.size || 1) }; }).filter((h) => h.n).sort((a, b) => b.n - a.n).slice(0, 5).map(({ n, ...h }) => h);
  };
  /** How far down the page is scrolled when it stands at a chapter, by the page's own rules; null when there is no such place. */
  const startOf = (k) => { const e = named(k); return e ? Math.round(e.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(e).scrollMarginTop) || 0) - (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0)) : null; };
  const chapters = (e) => { // the list a chapter link stands in, however deep
    let p = up(e); while (p && p !== document.body && [...p.querySelectorAll('a[href*="#"]')].filter(chapter).length < 3) p = up(p);
    for (let l = p?.closest('ul,ol'); l; l = up(l)?.closest('ul,ol')) p = l; return p || e;
  };
  const text = (e) => { // what is written on it now
    if (e.matches('input,select,textarea')) return ''; let s = '';
    const walk = (n) => n.childNodes.forEach((c) => {
      if (c.nodeType === 3) s += c.nodeValue;
      else if (c.nodeType === 1 && !/^(SVG|STYLE|SCRIPT)$/i.test(c.tagName) && c.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) && !inShutAnswer(c)) { const r = c.getBoundingClientRect(); if (r.width > 1.5 && r.height > 1.5) walk(c); s += ' '; }
    });
    walk(e); return clean(s);
  };
  const spoken = (e) => clean(e.getAttribute('aria-label') || e.getAttribute('title') || e.querySelector('img[alt]')?.alt || e.querySelector('[aria-label]')?.getAttribute('aria-label') || e.textContent);
  const where = (e) => {
    if (e.closest('footer,[role=contentinfo]')) return 'footer'; const main = e.closest('main,article');
    if (!main && e.closest('header,[role=banner],nav,[role=navigation]')) return 'header';
    for (let p = e; p && p !== document.body; p = up(p)) if (/(^|[\s_-])(footer)([\s_-]|$)/i.test(`${p.id} ${p.getAttribute('class') || ''}`)) return 'footer';
    return e.getBoundingClientRect().top + scrollY < 180 && !main ? 'header' : 'page';
  };

  const S = { ids: new WeakMap(), els: [], ignore: new Set(), held: new Set() };
  // a part of the page that plays by itself, a demo that starts again and again (plays): its element → the words seen in it while nobody touched the page
  const stages = new Map(); const stageOf = (n) => { if (stages.size) for (let p = n.nodeType === 1 ? n : n.parentElement; p; p = up(p)) if (stages.has(p)) return p; return null; };
  // where such parts stood, { box, words, els: its elements, anew, left }: a page can make one anew, with all that is around it, when it comes back into view. What stands in that place with known words, and is made of them for the greater part, is the
  // same part again; its element is the largest one that fits in the place. Not what is fixed or belongs to a menu or a window: that lies over it
  const grounds = []; const norm = (k, t) => `${k} ${t}`.replace(/\d+/g, '#');
  const again = (e, r) => {
    const x = r.x + r.w / 2; const y = r.y + r.h / 2; const g = r.t.length > 2 && grounds.find((o) => x > o.box[0] - 8 && x < o.box[2] + 8 && y > o.box[1] - 8 && y < o.box[3] + 8 && o.words.has(norm(r.k, r.t)));
    if (!g || pinOf(e) || e.closest('header,nav,dialog,[role="dialog"]')) return; let top = e;
    for (let p = e; p && p !== document.body; p = up(p)) { const b = p.getBoundingClientRect(); if (b.left < g.box[0] - 8 || b.right > g.box[2] + 8 || b.top + scrollY < g.box[1] - 8 || b.bottom + scrollY > g.box[3] + 8) break; top = p; }
    const said = [top, ...top.querySelectorAll('*')].map(own).filter((w) => w.length > 2); if (said.filter((w) => g.words.has(norm('text', w))).length * 2 >= said.length) { stages.set(top, g.words); g.anew += 1; if (g.els.some((x) => !x.isConnected)) g.left += 1; g.els = [top]; }
  };
  /** How often each such part was known again under another element, and how often the one before had left the page by then. */
  S.anew = () => grounds.map(({ anew, left }) => ({ anew, left }));
  const id = (e) => { if (!S.ids.has(e)) { S.ids.set(e, S.els.length); S.els.push(e); } return S.ids.get(e); };

  /**
   * Words in a drawing made of elements: the page itself says that nobody reads them, by aria-hidden or as one picture (role="img"). → its name, true without one, null for
   * words a visitor reads: with a heading, a paragraph, a label, a table or a control in it or around it, it is content that is only marked so.
   */
  const drawn = (e) => {
    const box = e.closest('[role="img"],[aria-hidden="true"]'); const real = 'h1,h2,h3,h4,h5,h6,[role="heading"],p,label,table,blockquote,figcaption,a[href],button,input,select,textarea'; if (!box || box.querySelector(real) || box.closest(real)) return null;
    return (box.getAttribute('role') === 'img' && clean(box.getAttribute('aria-label') || (box.getAttribute('aria-labelledby') || '').split(/\s+/).map((k) => (k && document.getElementById(k)?.textContent) || '').join(' ')).slice(0, 400)) || true;
  };
  // ---- what can be seen: words, pictures, fields, players, and layers with a colour of their own
  const row = (e) => {
    const tag = e.tagName.toLowerCase(); const t = own(e); let k = null; let words = t; let name = ''; let b;
    if (/^(input|select|textarea)$/.test(tag)) { if (e.type === 'hidden') return null; k = 'field'; const typed = tag === 'textarea' || (tag === 'input' && !/^(checkbox|radio|range|color|file|image|password|submit|button|reset)$/.test(e.type)) ? e.value : ''; // the value a box sends, and the name of a field, no visitor sees: where something stands in it, that is read, and its hint is gone
      if (typed) name = clean(e.getAttribute('aria-label') || e.labels?.[0]?.textContent).slice(0, 80); words = clean(typed || e.placeholder || e.getAttribute('aria-label') || (tag === 'select' ? e.selectedOptions[0]?.text : /^(checkbox|radio|range|color|file|image|password)$/.test(e.type) ? '' : e.value)); }
    else if (t) k = 'text';
    else if (/^(img|svg|video|iframe|canvas)$/.test(tag)) { k = tag === 'svg' ? 'img' : tag; words = clean(e.alt || ''); }
    else if (/^(fixed|absolute)$/.test(styleOf(e).position) && !/, 0\)$|transparent/.test(styleOf(e).back) && e.offsetWidth * e.offsetHeight > 6000) k = 'layer';
    else return null;
    if (!shown(e)) return null;
    if (k === 'text') { const range = document.createRange(); range.selectNodeContents(e); b = range.getBoundingClientRect(); if (b.width < 2) b = e.getBoundingClientRect(); } else b = e.getBoundingClientRect();
    const a = link(e); const of = k === 'text' ? drawn(e) : null; // a picture's alternative text can hold all the words of a drawing
    return { id: id(e), k, t: words.slice(0, k === 'img' ? 4000 : 400), ...(of ? { drawn: of } : {}), ...(name ? { name } : {}), x: Math.round(b.left), y: Math.round(b.top + scrollY), w: Math.round(b.width), h: Math.round(b.height), ...(goes(a) ? { href: a.href } : {}) };
  };
  S.rows = () => { fresh(); const m = {}; for (const e of all()) { if (e.closest(FOREIGN)) continue; const r = row(e); if (r) { m[r.id] = r; if (pinOf(e)) S.held.add(e); if (grounds.length && !stageOf(e)) again(e, r); } }
    if (stages.size) for (const r of Object.values(m)) if (stageOf(S.els[r.id])) r.s = 1; return m; };
  /** Of what was seen before: what now stands outside the window with the box that is fixed to it, { its id: the id of that box }. */
  S.out = () => { fresh(); const m = {}; S.held.forEach((e) => { if (!e.isConnected || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return; const b = e.getBoundingClientRect(); if (b.width < 2 || (b.bottom > 1.5 && b.top < innerHeight - 1.5)) return; const p = pinOf(e); if (p && !shown(e)) m[id(e)] = id(p); }); return m; };
  S.pin = (i) => { const e = S.els[i]; if (!e?.isConnected) return null; fresh(); const p = pinOf(e); return p ? id(p) : null; };
  // The page was left without a navigation: the address is another page's, and most of what stood between header and footer is gone. A panel with an address of its own leaves it there
  const from = location.pathname; const core = all().filter((e) => own(e) && e.checkVisibility() && where(e) === 'page');
  const isLeft = () => location.pathname !== from && core.filter((e) => e.isConnected && e.checkVisibility()).length <= core.length / 2;
  S.state = () => ({
    left: isLeft(), scroll: Math.round(scrollY), height: document.documentElement.scrollHeight, path: location.pathname + location.search + location.hash, step: window.navigation?.currentEntry?.index ?? 0,
    // `plays`: not one whose file is broken or missing; `waits`: it starts by itself as soon as enough of it is here
    media: [...document.querySelectorAll('video,audio')].filter((v) => !v.closest(FOREIGN)).map((v) => { const works = !v.error && v.networkState !== 3; return { id: id(v), plays: !v.paused && works, waits: v.paused && v.autoplay && works && v.networkState !== 0 }; }),
  });

  // ---- the controls
  // a link or words beside a hidden block of links, in a box of their own: a menu that opens when it is pointed at
  const opener = (e) => {
    const at = e.getBoundingClientRect(); if (at.top + scrollY > 260 || at.height > 120 || !at.width) return false;
    if (!own(e) && !(e.matches('a') && text(e))) return false;
    let p = up(e);
    for (let i = 0; i < 2 && p && p !== document.body; i += 1, p = up(p)) {
      const others = [...p.querySelectorAll('a[href]')].filter((x) => x !== e && !e.contains(x)); if (!others.length) continue;
      const hidden = others.filter((x) => !shown(x));
      return hidden.length >= 2 && hidden.length === others.length && shown(e) && !hidden.every((x) => x.closest('[class*="slide" i],[class*="carousel" i],[class*="swiper" i]'));
    }
    return false;
  };
  // the arrow of a menu entry: a button without words beside the entry's own link; together they are one control
  const arrowOf = (e) => {
    if (!e.matches('button[aria-expanded],[role=button][aria-expanded],button[aria-controls]') || text(e)) return null;
    const li = e.closest('li'); if (!li) return null; const a = [...li.querySelectorAll('a[href]')].find((x) => x.closest('li') === li && text(x));
    return a && !a.contains(e) && shown(a) && Math.abs(a.getBoundingClientRect().top - e.getBoundingClientRect().top) < 60 ? a : null;
  };
  const ofForm = (e) => { const f = e.closest('form'); return !!f && !f.querySelector('main,header,nav,h1'); }; // some sites put the whole page into one
  const kindOf = (e) => {
    const a = link(e); const leads = goes(a) && !chapter(a); if (e.matches('[role=option]')) return 'choice';
    if (e.matches('input,textarea,select')) return e.type === 'hidden' ? null : /^(checkbox|radio)$/.test(e.type) ? 'choice' : /^(submit|image)$/.test(e.type) ? 'send' : /^(button|reset)$/.test(e.type) ? 'button' : 'field';
    if (e.matches('button,summary,[role=button],[role=tab],[role=switch],[role=combobox],[role=slider]') && !leads) return 'button';
    if (a && !leads) return 'button';
    if (a && turns(a)) return 'page';
    if (e.matches('[aria-expanded],[aria-haspopup]:not([aria-haspopup=false])')) return leads ? 'hover' : 'button';
    if (opener(e)) return 'hover';
    if (a) return null;
    // no control by its name, but one for a visitor: the hand over it, or an icon that listens
    if (!e.closest('button,[role=button],summary,label:not(:scope)') && styleOf(e).cursor === 'pointer' && (listens(e) || (e.tagName === 'LABEL' && e.control) || styleOf(up(e) || e).cursor !== 'pointer')
      && ![...e.querySelectorAll('a[href]')].some((x) => goes(x) && shown(x))) return ofForm(e) ? 'choice' : 'plain'; // an entry of a form's own list
    const small = (n) => n > 8 && n < 90;
    return listens(e) && small(e.offsetWidth) && small(e.offsetHeight) && !e.closest('a[href],button,[role=button],summary,label') && !e.querySelector('a[href],button,input,[role=button]') ? 'plain' : null;
  };
  // one control for one thing: a wrapper gives way to the control inside it
  const single = (list) => list.filter((c) => !list.some((o) => o !== c && c.e.contains(o.e) && !(c.kind === 'hover' && o.kind === 'plain') && (c.kind !== 'button' || o.kind !== 'plain')))
    .filter((c, _, l) => !['plain', 'choice'].includes(c.kind) || c.e.matches('input') || !l.some((o) => o !== c && o.e.contains(c.e)));
  /** Of controls found at different places of the page, { id, kind } each: the ids of those that are one with another. A tall wrapper is near the window before the button inside it is. */
  S.doubles = (found) => { const l = found.map((c) => ({ ...c, e: S.els[c.id] })); const kept = new Set(single(l)); return l.filter((c) => !kept.has(c)).map((c) => c.id); };
  /** How a control is made, without what it says: its elements in turn, a drawing as one. Two of a list are made alike, whatever stands on them. */
  const madeOf = (e) => { const walk = (n) => `${n.tagName.toLowerCase()}${/^svg$/i.test(n.tagName) || !n.children.length ? '' : `(${[...n.children].map(walk).join()})`}`; return `${walk(e)} ${e.getAttribute('role') || ''}${e.hasAttribute('aria-expanded') ? ' opens' : ''}`; };
  // what chooses among others, a tab, a filter, an entry of a menu: by its role or state, or by what the page calls it or the box it stands in
  const chooses = (e) => { if (e.matches('[aria-pressed],[aria-selected],[role=radio],[role=switch]') || e.closest('nav,form,fieldset,[role=navigation],[role=menu],[role=menubar],[role=tablist],[role=radiogroup],[role=toolbar]')) return true;
    for (let i = 0, p = e; i < 4 && p && p !== document.body; i += 1, p = up(p)) if (/(^|[\s_-])(tabs?|filters?|facets?|sort|sorting|pagination|pager|menu)([\s_-]|$)/i.test(`${p.id} ${p.getAttribute('class') || ''}`)) return true; return false; };
  /** Every control a visitor sees. `among`: only these row ids and what surrounds them (what an action has just shown); `view`: only what is near the window. */
  S.controls = (among, view) => {
    fresh(); const near = (e) => { const b = e.getBoundingClientRect(); return b.width > 1.5 && b.height > 1.5 && b.bottom > -50 && b.top < innerHeight + 50; };
    const news = among && new Set(among); const isNew = (e) => !news || news.has(S.ids.get(e)) || [...e.querySelectorAll('*')].some((c) => news.has(S.ids.get(c)));
    // the button that sends a form can be drawn by CSS alone and has no row then: it came with the form's fields, where all of those are new
    const cameWith = (e) => { if (!news || !e.form || !/^(submit|image)$/.test(e.type)) return false; const fields = [...e.form.elements].filter((f) => kindOf(f) === 'field' && shown(f)); return fields.length > 0 && fields.every((f) => news.has(S.ids.get(f))); };
    const list = [];
    for (const e of all()) {
      if (view && !near(e)) continue; const a = link(e); if (a && a !== e) continue;
      let kind = kindOf(e); const word = kind === 'button' ? arrowOf(e) : null;
      if (!kind || !shown(e) || !(isNew(e) || (word && isNew(word)) || cameWith(e))) continue;
      if (kind === 'button' && !e.matches('button,summary,input,a') && e.offsetWidth * e.offsetHeight > 120000) continue; // a whole section that calls itself a button
      const facts = /^(button|plain|hover)$/.test(kind) ? pressFacts(word || e) : null; if (facts?.sends || (kind === 'button' && e.form && e.type === 'submit')) kind = 'send';
      list.push({ e, kind, word, facts });
    }
    // an entry and its arrow: the arrow opens it on a phone, the entry where there is a mouse
    for (const c of [...list]) if (c.word) { const entry = list.find((o) => o.e === c.word); if (entry) list.splice(list.indexOf(innerWidth < 900 ? entry : c), 1); }
    const seen = [];
    return single(list).flatMap(({ e, kind, word, facts }) => {
      const b = e.getBoundingClientRect(); const x = Math.round(b.left + b.width / 2); const y = Math.round(b.top + scrollY + b.height / 2);
      if (seen.some((s) => Math.abs(s[0] - x) < 4 && Math.abs(s[1] - y) < 4)) return []; seen.push([x, y]);
      const form = e.form || e.closest('form'); const a = link(e); const to = a && chapter(a);
      return [{
        id: id(e), kind, text: text(word || e).slice(0, 120), says: spoken(word || e).slice(0, 120), at: where(e), x, y, w: Math.round(b.width), h: Math.round(b.height),
        foreign: !!e.closest(FOREIGN) || FOREIGN_WORDS.test(spoken(e)) || opensCookies(e, kind) || !!e.closest(WALL), off: switchedOff(e), ...(facts ? { facts } : {}), among: id(to ? chapters(e) : up(e.closest('li') || e) || e),
        ...(/^(button|plain|hover)$/.test(kind) && !chooses(e) ? { made: madeOf(e), full: clean(e.innerText || e.textContent).slice(0, 2000) } : {}),
        ...(!form && !a && e.matches('[role=option]:not(input)') ? { loose: true } : {}), // a choice with no form around it; what opened its list may still stand in one
        ...(form ? { action: new URL(form.getAttribute('action') || '', document.baseURI).href } : {}), ...(to ? { to, there: wordsAt(to), toY: startOf(to), ...(!named(to) && { heads: headsLike(to, a.textContent) }) } : goes(a) ? { href: a.href } : {}),
      }];
    });
  };
  /** Links that show now and lead to a place of the page that is not there. A closing cross that comes only with a card is met here, also where no time is left to go through the page again. */
  S.nowhere = () => (fresh(), all().some((e) => { const k = e.localName === 'a' && chapter(e); return k && !named(k) && shown(e); }) ? S.controls(null).filter((c) => c.to && c.there === null && !c.foreign).map(({ text: t, says, to, x, y }) => ({ text: t, says, to, x, y })) : []);
  // the trail back up (breadcrumb), another one on every page. Only one that is nothing but links: with any control in it, it is part of the header like the rest
  const TRAIL = ['[aria-label*="breadcrumb" i]', '[aria-labelledby*="breadcrumb" i]', '[itemtype*="BreadcrumbList" i]', ...['nav', 'ol', 'ul'].map((t) => `${t}[class*="breadcrumb" i]`)].join();
  const trails = (h) => {
    const own = h.closest(TRAIL); const l = [...(own ? [own] : []), ...h.querySelectorAll(TRAIL)]; if (!l.length) return new Set(); fresh(); // what is remembered of the page's styles is of this moment alone, before and after
    const only = l.filter((t) => ![...t.querySelectorAll('*')].some(kindOf)).flatMap((t) => [...t.querySelectorAll('a[href]')]); fresh(); return new Set(only);
  };
  /** The header with everything in it, hidden panels too: on two pages with the same one its menus need to be used once. A trail is left out: nothing in it is used, and its links are compared as links on every page. */
  S.header = () => {
    const heads = [...document.querySelectorAll('header,[role=banner],nav')].filter((e) => !e.closest('main,article,footer') && !e.closest(FOREIGN)); const out = new Set();
    heads.forEach((h) => { const trail = trails(h); h.querySelectorAll('a[href],button,summary,input,[aria-expanded]').forEach((e) => {
      if (trail.has(e)) return;
      const b = e.getBoundingClientRect(); let to = ''; try { to = goes(e.closest('a[href]')) ? new URL(e.href).host + new URL(e.href).pathname : ''; } catch { /* no address */ } // "#" is another address on every page
      out.add(`${e.tagName}|${clean(e.textContent).slice(0, 80)}|${e.getAttribute('aria-label') || ''}|${to}|${Math.round(b.left / 4)},${Math.round(b.width / 4)}`);
    }); });
    return [...out].sort().join('\n');
  };

  // ---- pressing
  const intoView = (e, b, side) => e.scrollIntoView({ block: b.height > innerHeight ? 'start' : 'center', inline: side ? 'center' : 'nearest', behavior: 'instant' });
  S.shows = (i) => { fresh(); const e = S.els[i]; return !!e?.isConnected && !!shown(e); };
  S.here = (i) => !!S.els[i]?.isConnected;
  S.bring = (i) => {
    const e = S.els[i]; if (!e?.isConnected) return false; const b = e.getBoundingClientRect(); const mid = b.left + b.width / 2; const side = mid < 0 || mid > innerWidth;
    if (b.top >= 0 && b.bottom <= innerHeight && !side) return false; intoView(e, b, side); return true;
  };
  const byWord = new WeakSet(); // arrows that were pressed on the word of their entry
  /** Where to press it, [x, y] in the window; null when it does not show or something else lies over it. */
  S.point = (i) => {
    fresh(); const e = S.els[i]; if (!e?.isConnected || !shown(e)) return null;
    let b = e.getBoundingClientRect(); if (b.top < 0 || b.bottom > innerHeight) { intoView(e, b, false); b = e.getBoundingClientRect(); }
    const l = Math.max(b.left, 0); const r = Math.min(b.right, innerWidth); const word = arrowOf(e); let onWord = null; // a row pressed as a whole: its arrow lets the press through, to the entry's own link
    for (const [px, py] of [[0.5, 0.5], [0.5, 0.25], [0.2, 0.5], [0.8, 0.5]]) {
      const x = l + (r - l) * px; const y = b.top + Math.min(b.height * py, 40); let hit = document.elementFromPoint(x, y);
      while (hit?.shadowRoot) { const n = hit.shadowRoot.elementFromPoint(x, y); if (!n || n === hit) break; hit = n; }
      if (hit && word?.contains(hit)) onWord ||= [x, y];
      const over = hit?.closest('button,summary,[role=button]'); // its own button, laid over the word
      if (over && !over.contains(e) && !e.contains(over) && spoken(e) && spoken(over).toLowerCase().includes(spoken(e).toLowerCase()) && over.closest('li')?.contains(e)) return [x, y];
      if (hit && (e.contains(hit) || hit.contains(e))) { const a = hit.closest('a[href]'); if (!a || a.contains(e) || !e.contains(a) || e.tagName === 'LI') return [x, y]; }
    }
    if (onWord) byWord.add(e); return onWord;
  };
  /**
   * What lies over a control that cannot be pressed: { by, at } in words that name the block and the section it stands in, with the place on the page, or { by } alone where nothing does and it
   * is not to be seen or outside the window. null = a press would reach it.
   */
  S.over = (i) => {
    fresh(); const e = S.els[i]; if (!e?.isConnected) return null; if (!shown(e)) return { by: 'it does not show' }; if (S.point(i)) return null; const b = e.getBoundingClientRect();
    if (b.right <= 0 || b.left >= innerWidth || b.bottom <= 0 || b.top >= innerHeight) return { by: 'it stands outside the window' }; const l = Math.max(b.left, 0); const r = Math.min(b.right, innerWidth); let first = null;
    for (const [px, py] of [[0.5, 0.5], [0.5, 0.25], [0.2, 0.5], [0.8, 0.5]]) {
      const x = l + (r - l) * px; const y = b.top + Math.min(b.height * py, 40); let hit = document.elementFromPoint(x, y); while (hit?.shadowRoot) { const n = hit.shadowRoot.elementFromPoint(x, y); if (!n || n === hit) break; hit = n; }
      if (hit && !e.contains(hit) && !hit.contains(e)) { first = { hit, x, y }; break; }
    }
    if (!first) return null; const name = (n) => `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${[...n.classList].slice(0, 2).map((c) => `.${c}`).join('')}`; const { hit, x, y } = first; const block = hit.closest?.('[data-block-name]'); const section = hit.closest?.('main .section');
    const all = section ? [...document.querySelectorAll('main .section')] : []; const where = [block && block !== hit ? `in the block "${block.dataset.blockName}"` : '', section && section !== hit ? `section ${all.indexOf(section) + 1} of ${all.length}` : ''].filter(Boolean).join(', ');
    return { by: `${name(hit)}${where ? ` (${where})` : ''}`, at: [Math.round(x), Math.round(y + scrollY)] };
  };
  /** The first of these that can be pressed now, or null: the pins of a map can lie on top of each other. */
  S.firstOpen = (ids) => ids.find((i) => S.point(i)) ?? null;
  /** A place in the window where nothing is to be pressed, outside this box: [x, y] or null. */
  S.empty = (box) => {
    for (const py of [0.95, 0.8, 0.6, 0.4]) for (const px of [0.02, 0.98, 0.5, 0.25, 0.75]) {
      const x = innerWidth * px; const y = innerHeight * py; if (box && x > box.x - 24 && x < box.r + 24 && y + scrollY > box.y - 24 && y + scrollY < box.b + 24) continue;
      let hit = document.elementFromPoint(x, y); while (hit?.shadowRoot) { const n = hit.shadowRoot.elementFromPoint(x, y); if (!n || n === hit) break; hit = n; }
      if (hit && !hit.closest('a,button,input,select,textarea,label,summary,iframe,video,[role=button],[role=tab],[onclick]') && getComputedStyle(hit).cursor !== 'pointer') return [x, y];
    }
    return null;
  };
  /** Does what lies over it belong to one of these rows (an open panel: they are in it, or it is the box around them)? */
  S.under = (i, among) => {
    const e = S.els[i]; if (!e?.isConnected) return false; const b = e.getBoundingClientRect(); const own = among.map((j) => S.els[j]).filter((x) => x?.isConnected);
    let hit = document.elementFromPoint(Math.min(Math.max(b.left + b.width / 2, 0), innerWidth - 1), b.top + Math.min(b.height / 2, 40)); while (hit?.shadowRoot) { const n = hit.shadowRoot.elementFromPoint(b.left + b.width / 2, b.top + Math.min(b.height / 2, 40)); if (!n || n === hit) break; hit = n; }
    return !!hit && !hit.contains(e) && !e.contains(hit) && own.some((x) => x.contains(hit) || hit.contains(x));
  };
  /** The mouse at [x, y] pressed this control: is it on something else now, or on what appeared? */
  S.strays = (i, [x, y], among) => {
    let hit = document.elementFromPoint(x, y); while (hit?.shadowRoot) { const n = hit.shadowRoot.elementFromPoint(x, y); if (!n || n === hit) break; hit = n; } if (!hit) return false;
    const e = S.els[i]; const news = new Set(among.map((j) => S.els[j])); let on = false; const word = byWord.has(e) && arrowOf(e); for (let n = hit; n; n = up(n)) { if (n === e || n === word) return on; if (news.has(n)) on = true; } return true;
  };
  /** One of many small things of a kind laid out by hand, as the markers of a map: does another lie over it, or is it outside the map's window? Then waiting does not free it. */
  S.lies = (i) => {
    fresh(); const e = S.els[i]; if (!e?.isConnected || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) return false;
    const small = (n) => { const r = n.getBoundingClientRect(); return r.width < 200 && r.height < 200; }; const kin = (p, q) => p.tagName === q.tagName && p.getAttribute('class') === q.getAttribute('class');
    if (!shown(e)) { for (let p = e, n = 0; p && n < 4 && small(p); p = up(p), n += 1) if (styleOf(p).position === 'absolute' && [...(p.parentNode?.children || [])].filter((q) => kin(p, q)).length > 3) return true; return false; }
    const line = (n) => { const l = []; for (let p = n; p; p = up(p)) l.unshift(p); return l; }; const mine = line(e);
    return [[0.5, 0.5], [0.5, 0.25], [0.2, 0.5], [0.8, 0.5]].every(([px, py]) => {
      const x = b.left + b.width * px; const y = b.top + b.height * py; let hit = document.elementFromPoint(x, y); while (hit?.shadowRoot) { const n = hit.shadowRoot.elementFromPoint(x, y); if (!n || n === hit) break; hit = n; }
      if (!hit) return false; const other = line(hit); const k = mine.findIndex((n, j) => n !== other[j]); const [p, q] = [mine[k], other[k]];
      return !!p && !!q && kin(p, q) && small(p) && small(q) && other.slice(k).some((n) => kindOf(n));
    });
  };
  /** How far below the upper edge of the window a chapter starts. */
  S.topOf = (k) => { const e = named(k); return e ? Math.round(e.getBoundingClientRect().top) : null; };
  /** The control after it was used: where it is now and what it says of itself. */
  S.after = (i) => { const e = S.els[i]; if (!e) return null; const b = e.getBoundingClientRect(); return { y: Math.round(b.top + scrollY + b.height / 2), shows: b.width > 0, open: e.getAttribute('aria-expanded') === 'true' }; };

  // ---- calm: nothing was changed for a moment, no animation with an end is running and every box stands where it stood, in FRAMES drawn pictures at least: a busy
  // machine draws none for a while, and a strip on its way then seems to stand. Open shadow roots count:
  // neither the document's own list of animations nor an observer on it reaches into one. What never rests is left out
  let last = performance.now(); const busy = new Map(); const seen = new WeakSet();
  let changed = 0; let touched = 0; const observer = new MutationObserver((l) => { for (const m of l) { if (m.type === 'childList') changed += 1; if (S.ignore.has(m.target) || stageOf(m.target)) continue; busy.set(m.target, (busy.get(m.target) || 0) + 1); touched += 1; last = performance.now(); } });
  let trees = []; let known = -1; // the walk through the document is made after a change only, and once more at the end
  const roots = () => { // the document and every open shadow root of now; one that is new was only just filled
    known = changed; const out = []; const add = (root) => {
      if (!seen.has(root)) { seen.add(root); observer.observe(root === document ? document.documentElement : root, { subtree: true, childList: true, attributes: true, characterData: true }); last = performance.now(); }
      out.push(root); root.querySelectorAll('*').forEach((e) => { if (e.shadowRoot) add(e.shadowRoot); });
    };
    add(document); trees = out; return out;
  };
  roots(); const drifts = new WeakMap(); // moves without an end, seen while nobody touched the page: each since when
  const place = (e) => { const b = e.getBoundingClientRect(); return b.width > 1.5 && b.height > 1.5 ? [b.left + scrollX, b.top + scrollY, b.left, b.top, b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth] : null; };
  const boxes = (of = all(), whole = false) => { const m = new Map(); for (const e of of) { const p = place(e); if (p && (whole || p[4])) m.set(e, p); } return m; };
  const drifting = (e) => { for (let p = e; p; p = up(p)) if (drifts.has(p)) return true; return false; };
  // what is fixed to the window stands still in it while the page scrolls
  const moving = (a, b) => [...b].filter(([e, q]) => { const p = a.get(e); return p && [0, 2].every((i) => Math.abs(p[i] - q[i]) > 0.3 || Math.abs(p[i + 1] - q[i + 1]) > 0.3) && !drifting(e); }).map(([e]) => e);
  const drift = (e) => { if (!drifts.has(e)) drifts.set(e, performance.now()); };
  // what moved in the last look for calm, or since the look before it: `left` = where everything in the window stood then
  let left = new Map(); let swung = new Set(); let before = { at: 0, swung, rested: left };
  S.glance = () => { left = boxes(); }; // what has just come into view
  S.mark = () => { if (window.__sdActions) window.__sdActions.click = null; before = { at: performance.now(), swung, rested: left }; }; // now it is used
  /** Which of these moved before that already? Also one of which nobody knows, since it was out of view. */
  S.swayed = (ids) => ids.filter((i) => { const e = S.els[i]; if (!e || !before.rested.has(e)) return true; for (let p = e; p; p = up(p)) if (before.swung.has(p) || drifts.get(p) < before.at) return true; return false; });
  let stood = null;
  S.watch = (step) => { // 'begin', then 'look' as often as wanted, then 'end'
    if (step === 'begin') { busy.clear(); stood = boxes(all(), true); return; } if (stood) moving(stood, boxes(stood.keys(), true)).forEach(drift); if (step === 'look') return; for (const [e, n] of busy) if (n > 1) S.ignore.add(e); stood = null; };
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }); const FRAMES = 4; const nextFrame = window.requestAnimationFrame.bind(window); let blind = document.hidden; let lastDraw = -1e4; // blind: a page behind another one draws nothing, or one picture now and then, whatever it says of itself; two in a row, and it draws again
  const loading = (i) => { if (i.complete) return false; const b = i.getBoundingClientRect(); return b.width > 2 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth && i.checkVisibility({ visibilityProperty: true }); };
  const fresher = () => { const n = trees.length; roots(); return trees.length > n; }; // a shadow root can be given to an element without any change
  /** A page learns that it was scrolled when its next frame is drawn: on a busy machine that is later than any fixed wait. One that draws none is waited for once, here or in calm. */
  S.drawn = () => new Promise((ok) => { const was = blind; const end = setTimeout(() => { blind = true; ok(); }, 1000); nextFrame((a) => nextFrame((b) => { clearTimeout(end); if (b - a < 250) blind = false; ok(); })); if (was) { clearTimeout(end); ok(); } });
  S.calm = async (max = 1800, hold = 100, more = 2000, marks = true) => { // more: ms on top while the page still scrolls; marks: what still moves at the end is taken for a move without an end
    const t = performance.now(); let y = scrollY; let rolled = -1e4; let was = boxes(); let of = touched; let moved = []; let shifted = -1e4; const swings = new Set(moving(left, was)); let frames = 0; let ticks = true; let drew = t; const tick = () => { frames += 1; drew = performance.now(); if (drew - lastDraw < 250) blind = false; lastDraw = drew; if (ticks) nextFrame(tick); }; nextFrame(tick); let since = 0; let from = 0; // from = the frame in which something last changed
    const done = (rests) => { left = was; swung = swings; ticks = false; return rests; }; await wait(40); // a smooth scroll stands still for a moment on a busy machine: rolled = when it last moved
    while (performance.now() - t < max + (performance.now() - rolled < 200 ? more : 0)) {
      if (known !== changed) roots(); const at = boxes(was.keys()); moved = moving(was, at); if (moved.length) { moved.forEach((e) => swings.add(e)); shifted = performance.now(); at.forEach((b, e) => was.set(e, b)); }
      const moves = trees.flatMap((r) => r.getAnimations()).some((a) => a.playState === 'running' && a.effect && Number.isFinite(a.effect.getComputedTiming().endTime) && !S.ignore.has(a.effect.target) && !(a.effect.target && stageOf(a.effect.target)));
      if (Math.abs(scrollY - y) > 0.5) rolled = performance.now(); y = scrollY; const rolls = performance.now() - rolled < 200; const pictures = trees.some((r) => [...(r.images || r.querySelectorAll('img'))].some(loading)) && performance.now() - t < max - 60;
      const latest = Math.max(last, shifted); if (latest !== since) { since = latest; from = frames; } if (performance.now() - drew > 1000) blind = true; const seen = blind || frames - from >= FRAMES;
      if (!moves && !rolls && !pictures && seen && performance.now() - latest > hold) {
        if (of === touched && !fresher()) return done(true); of = touched; boxes().forEach((b, e) => { if (!was.has(e)) was.set(e, b); }); // what came meanwhile is watched for one more moment
      }
      await wait(30);
    }
    if (marks) moved.forEach(drift); return done(false);
  };
  /**
   * Nobody touches the page: which parts of it play by themselves, and what do they say? Looked at until nothing new has come for `quiet` ms (another number in the same words is nothing new), `most` ms at most, and 4 s where nothing changes.
   * What came, went or got other words lies in groups, by its place (what only moves is `drifts`' own); a group plays when it changed at three moments or more, and still did towards the end: what loads, comes into view or counts up once does
   * not, nor does what lies in one of the boxes `avoid` { x, y, r, b }. Its element is the smallest one around all of the group, unless that is most of the page: then each changed thing has its own. → the parts found now: { x, y, w, h, of: its element, words: [{ k, t }] }
   */
  S.plays = async (most, quiet, avoid = []) => {
    const hits = new Map(); const over = new Map(); const line = (i) => { if (over.has(i)) return; const l = []; for (let p = S.els[i]; p; p = up(p)) l.push(p); over.set(i, l); }; // those around it, while it is there
    const begin = performance.now(); let was = S.rows(); Object.values(was).forEach((r) => line(r.id)); const said = new Set(); let fresh = begin; let last = begin;
    const hit = (r, o = r) => {
      last = performance.now(); const h = hits.get(r.id) || { at: new Set(), words: new Map(), box: [r.x, r.y, r.x + r.w, r.y + r.h] }; hits.set(r.id, h); h.at.add(Math.round((last - begin) / 150));
      for (const q of [r, o]) { const key = `${q.k} ${q.t}`; h.words.set(key, { k: q.k, t: q.t }); const one = key.replace(/\d+/g, '#'); if (!said.has(one)) { said.add(one); fresh = last; } h.box = [Math.min(h.box[0], q.x), Math.min(h.box[1], q.y), Math.max(h.box[2], q.x + q.w), Math.max(h.box[3], q.y + q.h)]; }
    };
    while (performance.now() - begin < most && performance.now() - fresh < (hits.size ? quiet : 4000)) {
      await wait(150); const now = S.rows();
      for (const r of Object.values(now)) { line(r.id); const o = was[r.id]; if (r.s) continue; if (!o) hit(r); else if (o.t !== r.t) hit(r, o); }
      for (const o of Object.values(was)) if (!o.s && !now[o.id]) hit(o);
      was = now;
    }
    const took = performance.now() - begin; let groups = [...hits].map(([i, h]) => ({ ids: [i], ...h }));
    for (let i = 0; i < groups.length; i += 1) for (let j = i + 1; j < groups.length; j += 1) { // those that touch are one, 24 px apart at most
      const [p, q] = [groups[i], groups[j]]; if (p.box[0] - 24 > q.box[2] || q.box[0] - 24 > p.box[2] || p.box[1] - 24 > q.box[3] || q.box[1] - 24 > p.box[3]) continue;
      groups[i] = { ids: [...p.ids, ...q.ids], at: new Set([...p.at, ...q.at]), words: new Map([...p.words, ...q.words]), box: [0, 1, 2, 3].map((n) => Math[n < 2 ? 'min' : 'max'](p.box[n], q.box[n])) }; groups.splice(j, 1); i = -1; break;
    }
    groups = groups.filter((g) => !avoid.some((b) => g.box[0] < b.r && g.box[2] > b.x && g.box[1] < b.b && g.box[3] > b.y) && g.at.size >= 3 && Math.max(...g.at) * 150 > took / 2); const out = []; const area = (b) => Math.max(1, b[2] - b[0]) * Math.max(1, b[3] - b[1]);
    for (const g of groups) {
      const lines = g.ids.map((i) => over.get(Number(i)).filter((e) => e.isConnected)).filter((l) => l.length); if (!lines.length) continue;
      const one = lines[0].find((e) => lines.every((l) => l.includes(e))); const b = one && one.getBoundingClientRect();
      const own = one && !/^(html|body|main)$/i.test(one.localName) && b.width * b.height <= 4 * area(g.box) ? [one] : [...new Set(lines.map((l) => l[0]))];
      const words = [...g.words.values()]; own.forEach((e) => { stages.set(e, new Set([...(stages.get(e) || []), ...[...g.words.keys()].map((k) => k.replace(/\d+/g, '#'))])); drift(e); });
      const whole = own.length > 1 ? [] : [own[0].getBoundingClientRect()].map((r) => [r.left, r.top + scrollY, r.right, r.bottom + scrollY]); grounds.push({ box: [0, 1, 2, 3].map((n) => Math[n < 2 ? 'min' : 'max'](g.box[n], ...whole.map((r) => r[n]))), words: new Set([...g.words.keys()].map((k) => k.replace(/\d+/g, '#'))), els: own, anew: 0, left: 0 });
      out.push({ x: Math.round(g.box[0]), y: Math.round(g.box[1]), w: Math.round(g.box[2] - g.box[0]), h: Math.round(g.box[3] - g.box[1]), of: own.length > 1 ? `${own.length} elements` : `${own[0].localName}${[...own[0].classList].slice(0, 2).map((c) => `.${c}`).join('')}`, words });
    }
    return out;
  };
  /** Which of these stand in such a part? For one of them: the words seen there, or null. */
  S.staged = (ids) => ids.filter((i) => S.els[i] && stageOf(S.els[i])); S.says = (i) => { const p = S.els[i] && stageOf(S.els[i]); return p ? [...stages.get(p)] : null; };
  Object.defineProperty(window, '__sdAct', { value: S });
}
