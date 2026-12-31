/* eslint-disable max-len, no-restricted-syntax */
/* global document, window, getComputedStyle, requestAnimationFrame, setTimeout */
/**
 * menu-reach.mjs — does the mouse reach the links and buttons of our header, menu and footer? A menu that lies behind its own bar looks in a picture just as one that works, and a
 * press by script gets to it too. So the browser is asked what lies on top, at three places of each one: at rest and one screen down. The live page is the measure: what is covered
 * there too is no fault. Nobody asked it that while it was recorded, so its saved page is laid out once more, offline, and only for what is covered on ours; its answer counts
 * where the link stands as it was recorded. Not judged: links of the content, what only the live page's scripts lay over something, an entry that is reached at two of the three places.
 * A library, no CLI. Imported by check-once.mjs, which asks ours (also for stitch-shot.mjs), asks the saved page and judges.
 */
import { savedSheets } from './page-file.mjs';

/**
 * Runs IN THE PAGE: → [{ text, href?, where, at: [middle, 25 %, 75 % of it: reached?], over?, off?, behind?, box }] of each visible link and button of header, menu and footer; `every` = of the
 * whole page, `here` = only what is in the window now. It scrolls to the others and is back before anything of it is painted.
 */
export function reachInPage({ every = false, here = false } = {}) {
  const OWN = 'header, footer, nav, [role=banner], [role=contentinfo], [role=navigation]'; const WHAT = 'a[href], button, summary, [role=button], input[type=submit], input[type=button]'; const x0 = window.scrollX; const y0 = window.scrollY; const W = document.documentElement.clientWidth; const H = window.innerHeight;
  const all = []; const walk = (root) => { for (const e of root.querySelectorAll('*')) { if (e.matches(WHAT)) all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } }; walk(document); const up = (e) => e.parentElement || e.getRootNode().host || null; const upTo = (e, is) => { for (let n = e; n; n = up(n)) if (is(n)) return n; return null; };
  // a fixed layer that a visitor sees (a note, a question about cookies, a chat) is closed or answered, and stands in the picture: what lies under it counts. One that nobody sees is a cover
  const drawn = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && (!!e.innerText.trim() || !!e.querySelector('img, svg, video, canvas, iframe') || !/^(transparent|rgba\(.*, 0\))$/.test(getComputedStyle(e).backgroundColor) || getComputedStyle(e).backgroundImage !== 'none');
  const layers = new Map(); const layer = (e) => { if (layers.has(e)) return layers.get(e); const is = getComputedStyle(e).position === 'fixed' && !e.matches(OWN) && !e.querySelector(OWN) && drawn(e); layers.set(e, is); return is; };
  const top = (e, x, y) => { let hit = document.elementsFromPoint(x, y).find((n) => { const l = upTo(n, layer); return !l || !!upTo(e, (k) => k === l); }) || null; while (hit && hit.shadowRoot) { const n = hit.shadowRoot.elementFromPoint(x, y); if (!n || n === hit) break; hit = n; } return hit; };
  const shown = (e) => { // its largest line, without what the boxes around it cut away
    const [r] = [...e.getClientRects()].sort((p, q) => q.width * q.height - p.width * p.height); if (!r) return null; let [l, t, right, b] = [r.left, r.top, r.right, r.bottom]; let { position } = getComputedStyle(e);
    for (let n = up(e); n && n !== document.body && n !== document.documentElement; n = up(n)) {
      const s = getComputedStyle(n); const holds = s.transform !== 'none' || s.filter !== 'none'; if ((position === 'fixed' && !holds) || (position === 'absolute' && s.position === 'static' && !holds)) continue; // eslint-disable-line no-continue -- this one doesn't cut it
      const c = n.getBoundingClientRect(); if (s.overflowX !== 'visible') { l = Math.max(l, c.left); right = Math.min(right, c.right); } if (s.overflowY !== 'visible') { t = Math.max(t, c.top); b = Math.min(b, c.bottom); } if (/^inset\((?:50|100)%/.test(s.clipPath)) return null; position = s.position;
    }
    l = Math.max(l, 0); right = Math.min(right, W); return right - l >= 4 && b - t >= 4 ? { l, w: right - l, y: (t + b) / 2, h: b - t } : null;
  };
  const inside = (b) => !!b && b.y >= 1 && b.y <= H - 2; const back = () => { if (window.scrollY !== y0) window.scrollTo({ top: y0, left: x0, behavior: 'instant' }); }; const name = (e) => `${e.localName}${e.id ? `#${e.id}` : e.classList && e.classList.length ? `.${e.classList[0]}` : ''}`;
  const words = (e) => (e.innerText || e.value || e.getAttribute('aria-label') || e.title || (e.querySelector('img[alt]') || { alt: '' }).alt || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const out = []; for (const e of all) {
    const part = upTo(e, (n) => n.matches(OWN)); if ((!every && (!part || upTo(e, (n) => n.localName === 'main'))) || e.disabled || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue; // eslint-disable-line no-continue
    let b = shown(e); if (!b || (here && !inside(b))) continue; if (!inside(b)) { window.scrollTo({ top: window.scrollY + b.y - H / 2, left: x0, behavior: 'instant' }); b = shown(e); if (!inside(b)) { back(); continue; } } // eslint-disable-line no-continue
    let over = null; const at = [0.5, 0.25, 0.75].map((k) => { const hit = top(e, b.l + b.w * k, b.y); const link = hit && e.href && hit.closest('a[href]'); if (hit && (upTo(hit, (n) => n === e) || (link && link.href === e.href))) return true; over ||= hit; return false; });
    const under = over && upTo(e, (n) => n !== over && over.contains(n) && Number(getComputedStyle(n).zIndex) < 0); // what puts it behind the box that it stands in
    out.push({ text: words(e), ...(e.href ? { href: e.href } : {}), where: upTo(e, (n) => n.matches('footer, [role=contentinfo]')) ? 'footer' : 'header', at, ...(over ? { over: name(over) } : {}), ...(over && getComputedStyle(e).pointerEvents === 'none' ? { off: true } : {}), ...(under ? { behind: `z-index: ${getComputedStyle(under).zIndex} on ${name(under)}` } : {}), box: [b.l, b.y - b.h / 2 + window.scrollY, b.w, b.h].map(Math.round) }); back();
  }
  return out;
}
/** Runs IN THE PAGE: to this height, and until what moves there has come to rest, `most` ms at the longest. → where it is. */
export async function goInPage({ to, most }) {
  window.scrollTo({ top: to, behavior: 'instant' }); const frames = () => new Promise((ok) => { requestAnimationFrame(() => requestAnimationFrame(ok)); }); await frames();
  const end = performance.now() + most; const runs = () => document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime < 5000 && a.effect.target && a.effect.target.closest('header, nav')); while (runs() && performance.now() < end) await new Promise((ok) => { setTimeout(ok, 30); }); // eslint-disable-line no-await-in-loop
  return window.scrollY;
}
const REST_MS = 700; const reached = (x) => x.at.filter(Boolean).length; const lost = (x) => !x.at[0] && reached(x) < 2;
/** Our page, when all else was read; `used` = somebody works on in it, so it comes to rest again at its top: → { asked, rest: [what the mouse doesn't reach], down: [the same one screen further down, only what is reached at rest] }. */
export async function askReach(page, used = true) {
  const l = await page.evaluate(reachInPage, {}); const rest = l.filter(lost); const y = await page.evaluate(goInPage, { to: 900, most: REST_MS }); const key = (x) => `${x.text} ${x.href}`; let down = [];
  try { if (y > 50) down = (await page.evaluate(reachInPage, { here: true })).filter((x) => x.where === 'header' && lost(x) && !rest.some((r) => key(r) === key(x))); } finally { await page.evaluate(goInPage, { to: 0, most: used ? REST_MS : 0 }); } return { asked: l.length, rest, down };
}

const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60); const pathOf = (h, base) => { try { const u = new URL(h, base); return `${u.pathname.replace(/\/(index(\.html?)?)?$/, '')}${u.hash}`.toLowerCase(); } catch { return null; } };
/** The live page's own entry for one of ours, as it was recorded at this width: by its words, else by its address, else by its place. null = the live page doesn't show it. Pure. */
export function liveTwin(x, items, url) {
  const l = items.filter((i) => i.state === 'visible' && /^(link|button)$/.test(i.kind) && i.w >= 4 && i.h >= 4); const t = squash(x.text); const same = t ? l.filter((i) => squash(i.text) === t) : []; const to = x.href && pathOf(x.href, url);
  const linked = same.length || !to ? same : l.filter((i) => i.href && pathOf(i.href, url) === to); const mid = (i) => [i.x + i.w / 2, i.y + i.h / 2]; const [cx, cy] = mid({ x: x.box[0], y: x.box[1], w: x.box[2], h: x.box[3] });
  const by = linked.length ? linked : l.filter((i) => Math.abs(mid(i)[0] - cx) <= 12 && Math.abs(mid(i)[1] - cy) <= 12); const far = (i) => (i.inChrome ? 0 : 1e6) + Math.abs(i.x - x.box[0]) + Math.min(300, Math.abs(i.y - x.box[1])); return by.sort((p, q) => far(p) - far(q))[0] || null;
}
/** What the saved page says about such an entry: → the places that are reached there, 0 to 3; null = it doesn't stand there as it was recorded, so nothing is known. Pure. */
export function liveSays(twin, there, url) {
  const near = (a, b, d) => Math.abs(a - b) <= d; const l = there.filter((x) => (!twin.text || squash(x.text) === squash(twin.text) || (twin.href && x.href && pathOf(x.href, url) === pathOf(twin.href, url))) && near(x.box[0], twin.x, 12) && near(x.box[2], twin.w, 12) && near(x.box[3], twin.h, 12) && (twin.y > 600 || near(x.box[1], twin.y, 24))); return l.length ? Math.max(...l.map(reached)) : null;
}
/** The saved page of the source at this width, from its files alone: nothing is asked from anybody. { newPage, goto } = browser.mjs. → the entries it shows (reachInPage). */
export async function savedReach({ newPage, goto }, browser, { html, url, width, files, kept }) {
  const { sheets } = savedSheets(html, url, files, kept); const bare = html.replace(/<(script|noscript|template)\b[^>]*>[\s\S]*?<\/\1>|<style\b[^>]*>[\s\S]*?<\/style>|<link\b[^>]*>|<base\b[^>]*>|<meta\b[^>]*http-equiv[^>]*>/gi, ''); const css = `<style>${sheets.join('\n</style><style>\n').replace(/@import[^;]*;/gi, '')}</style>`;
  const body = /<\/head>/i.test(bare) ? bare.replace(/<\/head>/i, () => `${css}</head>`) : css + bare; const page = await newPage(browser, { viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  try { await page.route('**/*', (r) => (r.request().isNavigationRequest() && r.request().frame() === page.mainFrame() ? r.fulfill({ contentType: 'text/html; charset=utf-8', body }) : r.abort())); await goto(page, url, { waitUntil: 'load', timeout: 20000 }); return await page.evaluate(reachInPage, { every: true }); } finally { await page.close().catch(() => {}); }
}
/** What of ours is to be asked on the saved page: covered at rest, and shown on the live page. Pure. */
export const toAsk = (reach, live) => (reach ? reach.rest.map((x) => ({ x, twin: liveTwin(x, live.items, live.url) })).filter(({ twin }) => twin) : []);
/**
 * → { faults, notes } of one width, one for each thing that lies over them. `there` = savedReach, null = the page could not be laid out. An entry that no place of ours reaches fails also where
 * the saved page says nothing: the live page shows it. Not one that our own style switches off (`off`: pointer-events: none, as for a title that opens a list on a phone only): there it is a
 * note. One screen down only what the live page's own bar shows there too (its `follows`). Pure.
 */
export function unreached(reach, live, there) {
  if (!reach) return { faults: [], notes: [] }; const bad = []; const open = []; const none = (x) => !reached(x);
  for (const { x, twin } of toAsk(reach, live)) { const says = there && liveSays(twin, there, live.url); if (says == null ? none(x) : says >= 2) (says == null && x.off ? open : bad).push({ ...x, when: '', known: says != null }); }
  const bars = (live.follows || []).filter((f) => f.top <= 20 && f.w >= 0.9 * live.width).map((f) => ` ${String(f.text || '').replace(/\s+/g, ' ').trim().toLowerCase()} `);
  for (const x of reach.down) if (x.text && none(x) && bars.some((b) => b.includes(` ${squash(x.text)} `))) (x.off ? open : bad).push({ ...x, when: ' once the page is scrolled one screen down' });
  const kinds = (l) => { const by = new Map(); for (const x of l) { const k = `${x.where}|${x.off || x.over || ''}|${x.behind || ''}|${x.when}|${!!x.known}`; by.set(k, [...(by.get(k) || []), x]); } return [...by.values()]; };
  const names = (l) => `${l.slice(0, 6).map((x) => `"${x.text || x.href || 'a button'}"`).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''} in the ${l[0].where}${l[0].when}`;
  const faults = kinds(bad).map((l) => { const [{ off, over, behind, known }] = l; const them = l.length > 1 ? 'them' : 'it'; return `the mouse does not reach ${names(l)}: ${off ? `pointer-events: none switches ${them} off` : `${over || 'nothing that takes a click'} lies over ${them}${behind ? ` (${behind} puts ${them} behind it, also where the position is static inside a flex or grid box)` : ''}`}. A click there never gets to ${them}, ${known ? 'on the live page it does' : `and the live page shows ${them} there`}`; });
  return { faults, notes: kinds(open).map((l) => `${live.width}: ${names(l)}: switched off by pointer-events: none, and nothing here says whether the live page answers a click there: look at it once`) };
}
