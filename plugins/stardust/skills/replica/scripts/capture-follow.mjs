/* eslint-disable max-len */
/**
 * skills/replica/scripts/capture-follow.mjs — what stays in the window while a visitor scrolls (position: sticky or fixed).
 *
 * A picture of the whole page shows such an element once, at one place, also where ours never moves: a standing copy looks right. So while the page is
 * scrolled for its picture, both sides write down what keeps its place in the window: a header, a bar of links, a drawing beside a long list. What follows
 * the reader on the live page and stands on ours fails, with the likely cause. What only ours does is a line to look at. Nothing is loaded for it.
 *   live record:  follows [{ name, text, x, top, w, h, from, to }]   from / to = window.scrollY
 *   our record:   the same, and stands [{ name, why, from, to }]     (stitch-shot.mjs --follows <the live page's baseline.json>)
 * Not seen: what a script moves by hand, what is in a shadow root, a stretch under FAR px. An element of the live page that is not found on ours says
 * nothing here: that is for the checks of text and picture.
 */
export const FAR = 1200; // px of scrolling it must last on the live page; half of that is enough on ours
const STEP = 600;

/**
 * Was this picture put together when the second piece of a page under two windows high was still laid over the first (fixedLayers.top is not there)?
 * It can lack what is fixed: it is not compared with one that has it. `record` = a baseline.json or a capture.json. Pure.
 */
export const topLost = (record) => { const vh = Number(record.vh) || 900; return !!record.fixedLayers && !record.fixedLayers.top && record.height > vh && record.height < 2 * vh; };

/** Runs IN THE PAGE at every step of the scroll: how long has each sticky or fixed element been at the same place in the window? */
export function followStep() {
  const S = window.__sdFollow || (window.__sdFollow = { of: new Map(), y: null }); const y = window.scrollY; if (S.y !== null && Math.abs(y - S.y) < 50) return; const far = S.y === null ? 0 : y - S.y; S.y = y;
  const inSight = (e, b) => {
    if (b.width < 20 || b.height < 20 || b.bottom <= 0 || b.top >= innerHeight || b.right <= 0 || b.left >= innerWidth || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    if (getComputedStyle(e).pointerEvents === 'none') return true; // nobody can ask what lies over it
    return [0.5, 0.25, 0.75].some((k) => { const hit = document.elementFromPoint(b.left + b.width * k, Math.min(innerHeight - 1, Math.max(0, b.top + b.height / 2))); return !!hit && (e.contains(hit) || hit.contains(e)); });
  };
  for (const e of document.body.querySelectorAll('*')) {
    if (!/^(sticky|fixed)$/.test(getComputedStyle(e).position)) continue; const b = e.getBoundingClientRect(); const was = S.of.get(e); if (!inSight(e, b)) { if (was) was.run = null; continue; }
    const now = was || { best: null, run: null }; const goes = now.run && far > 0 && Math.abs(b.top - now.run.top) <= 2;
    now.run = goes ? { ...now.run, to: y } : { from: y, to: y, top: b.top }; if (!now.best || now.run.to - now.run.from > now.best.to - now.best.from) now.best = { ...now.run, x: b.left, w: b.width, h: b.height };
    if (!was) S.of.set(e, now);
  }
}

/**
 * Runs IN THE PAGE after the scroll. → { follows, stands }: what kept its place over `far` px, the outermost only; and which of `live` (the live record's)
 * stand here. Such a one is found by its words, a drawing by its size and place, a header by its tag, and is asked itself, at two places 600 px apart.
 */
export async function followEnd({ live, far }) {
  const S = window.__sdFollow || { of: new Map() }; const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 200); const textOf = (e) => squash(e.innerText); const styleOf = (e) => getComputedStyle(e);
  const PICTURE = 'img,svg,canvas,video'; const drawn = (e) => e.matches(PICTURE) || !!e.querySelector(PICTURE) || styleOf(e).backgroundImage !== 'none'; const own = (e) => (e.id ? `#${e.id}` : e.classList.length ? `.${e.classList[0]}` : ''); const nameOf = (e) => { const up = own(e) || !e.matches(PICTURE) ? null : e.parentElement && e.parentElement.closest('[id], [class]'); return `${e.localName}${own(e)}${up && up !== document.body ? ` in ${up.localName}${own(up)}` : ''}`; };
  const kept = [...S.of].filter(([e, v]) => v.best && v.best.to - v.best.from >= far && e.isConnected); const outer = kept.filter(([e]) => !kept.some(([o]) => o !== e && o.contains(e)));
  const follows = outer.map(([e, { best: b }]) => ({ e, r: { name: nameOf(e), text: textOf(e), x: Math.round(b.x), top: Math.round(b.top), w: Math.round(b.w), h: Math.round(b.h), from: Math.round(b.from), to: Math.round(b.to) } }))
    .filter(({ e, r }) => r.text || (drawn(e) && r.w * r.h < 0.8 * innerWidth * innerHeight)).map(({ r }) => r).slice(0, 12); // a plain box, or a picture behind the whole page, is nothing a reader sees stay
  if (!live) return { follows };
  const all = () => [...document.body.querySelectorAll('*')].filter((e) => { const b = e.getBoundingClientRect(); return b.width >= 20 && b.height >= 20 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); });
  const samePlace = (a, b) => Math.abs(a.top - b.top) <= 40 && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) >= 0.5 * Math.min(a.w, b.w);
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const wait = async (ms) => { await new Promise((ok) => { requestAnimationFrame(() => requestAnimationFrame(ok)); }); await new Promise((ok) => { setTimeout(ok, ms); }); };
  const cause = (e) => {
    let s = e; while (s && !/^(sticky|fixed)$/.test(styleOf(s).position)) s = s.parentElement; if (!s || s === document.body) return 'nothing here has position: sticky or fixed'; const ups = []; for (let a = s.parentElement; a; a = a.parentElement) ups.push(a);
    if (styleOf(s).position === 'fixed') { const held = ups.find((a) => { const c = styleOf(a); return c.transform !== 'none' || c.filter !== 'none' || c.perspective !== 'none' || /paint|layout|strict|content/.test(c.contain); }); return held ? `a transform, filter or contain on ${nameOf(held)} makes its position: fixed stand` : 'its position: fixed does not hold'; }
    // what the window itself takes over is no box that scrolls: the overflow of html, or of body where html has none
    const root = document.documentElement; const open = styleOf(root).overflowX === 'visible' && styleOf(root).overflowY === 'visible';
    const box = ups.find((a) => a !== root && !(a === document.body && open) && [styleOf(a).overflowX, styleOf(a).overflowY].some((o) => !/^(visible|clip)$/.test(o)));
    if (box) return `overflow: ${styleOf(box).overflowX === 'visible' ? styleOf(box).overflowY : styleOf(box).overflowX} on ${nameOf(box)} switches its position: sticky off (overflow: clip does not)`;
    if (styleOf(s).top === 'auto' && styleOf(s).bottom === 'auto') return 'its position: sticky has no top'; const up = s.parentElement.getBoundingClientRect(); return up.height - s.getBoundingClientRect().height < 600 ? `its position: sticky ends with ${nameOf(s.parentElement)}, which is hardly higher` : 'its position: sticky does not hold';
  };
  const at = window.scrollY; const goTo = (y) => window.scrollTo({ top: y, behavior: 'instant' }); const stands = []; let moved = false;
  for (const l of live) {
    if (follows.some((f) => (l.text && f.text === l.text) || samePlace(f, l))) continue;
    const seen = all(); const bar = l.top <= 20 && l.w >= 0.9 * innerWidth && l.from <= 300; const placed = (e, x, w) => { const b = e.getBoundingClientRect(); return near(b.left, l.x, x) && near(b.width, l.w, w); };
    let mine = l.text ? seen.filter((e) => e.textContent.length >= l.text.length / 2 && textOf(e) === l.text && (l.text.length >= 20 || placed(e, 24, Math.max(24, l.w * 0.2)))) : seen.filter((e) => {
      const b = e.getBoundingClientRect(); const y = b.top + window.scrollY; return placed(e, 12, 8) && near(b.height, l.h, 8) && y >= l.from + l.top - 360 && y <= l.from + l.top + 60 && !textOf(e) && drawn(e); // it began to follow in one of the live page's steps of 300 px
    });
    mine = mine.filter((e) => !mine.some((o) => o !== e && e.contains(o))); if (!mine.length && bar) mine = seen.filter((e) => e.localName === 'header').slice(0, 1); if (!mine.length) continue; // the innermost: whatever holds it moves it too
    const from = l.from + Math.max(0, (l.to - l.from - 600) / 2); moved = true; goTo(from); await wait(400); const [y1, first] = [window.scrollY, mine.map((e) => e.getBoundingClientRect().top)]; goTo(from + 600); await wait(400); const gone = window.scrollY - y1; if (gone < 300) continue;
    const stood = mine.filter((e, i) => near(e.getBoundingClientRect().top, first[i] - gone, 2)); if (stood.length === mine.length) stands.push({ name: nameOf(stood[0]), why: cause(stood[0]), from: l.from, to: l.to, w: l.w, h: l.h, x: l.x });
  }
  if (moved) { goTo(at); await wait(0); } return { follows, stands };
}

/** What follows on the live page and not on ours: the reasons. `live` and `ours` = the two records; one from before this says nothing. Pure. */
export const stoodStill = (live, ours) => (((live || {}).follows && (ours || {}).stands) || []).map((s) => `${s.name} (${s.w}×${s.h} at x ${s.x}) follows the reader on the live page from y ${s.from} to ${s.to}, ours stands: ${s.why}`);
/** What follows on ours only: one line to look at, or null. Pure. */
export function onlyOurs(live, ours) {
  const l = (live || {}).follows; if (!l || !(ours || {}).follows) return null; const place = (a, b) => Math.abs(a.top - b.top) <= 40 && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) >= 0.5 * Math.min(a.w, b.w);
  const own = ours.follows.filter((f) => f.to - f.from >= FAR + STEP && !l.some((x) => (x.text && x.text === f.text) || place(x, f))); return own.length ? `${own.slice(0, 3).map((f) => `${f.name} follows the reader from y ${f.from} to ${f.to}`).join('; ')}: on the live page nothing does there, look whether it should` : null;
}
/** What our capture asks of the page: half as long is enough. */
export const OURS_FAR = STEP;
/** The line of a page for that, once. Pure. */
export const followRepairs = (widths = {}) => Object.values(widths).map((x) => x.follows).filter(Boolean).slice(0, 1);
