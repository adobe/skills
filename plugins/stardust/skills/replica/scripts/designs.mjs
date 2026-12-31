/* eslint-disable max-len, no-await-in-loop, no-restricted-syntax, object-curly-newline, no-nested-ternary, no-continue */
/**
 * skills/replica/scripts/designs.mjs — places where the live page keeps several designs on top of each other and shows one: a card that changes by itself,
 * a carousel, a set of tabs. Every capture holds the page's timers, so all pictures of it show the same design, and a still picture in our page passes. A
 * library for check-once.mjs: a place found in the frozen page (page-file.mjs stacksOf) is a fault of ours until something was SEEN there. The freeze watches
 * the live page for WATCH_MS, untouched, with the place in view, once per page, and keeps the pictures of the designs that came (seenFile):
 *   it stood still: never another of the designs drawn, never more than STILL of the picture different. The page does not pass until somebody has read the live page's script and entered what it does (not-seen.mjs). What a control changes there is
 *     compared with the actions; whether it also changes by itself is known only from here. A design that stays for longer than that is not noticed, so it is
 *     said as "watched for 30 s", never as "does not change";
 *   it changed: ours, untouched, has to show two of the live designs at the width that was watched, and at the others to change by as much as two of them differ.
 * What a report says about it counts for nothing.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readSide, stackKeys, STOOD_STILL } from './page-file.mjs';

export const WATCH_MS = 30000; const STEP_MS = 500; const SETTLE_MS = 1500;
/** Of the place's pixels. STILL: a text cursor, a dot. SAME: nothing to see. FAR: no picture of a design differs so much from the same one of ours. */
const STILL = 0.01; const SAME = 0.001; const FAR = 0.25;
/** Such a place at the width that was watched, for not-seen.mjs: the page does not pass before it is answered. seen = seenFile's content. Pure. */
export const stillItems = (seen, w) => ((seen || {}).places || []).filter((p) => p.still && p.width === Number(w)).map((p) => ({ kind: 'still', name: p.name, text: `several designs in one place, ${p.name}: ${STOOD_STILL}` }));
export const seenFile = (out, slug) => join(out, 'designs', `${slug}.json`);

/** The places of one frozen page at one width, from the top: [{ key, name, holder, sels, nth, of, n, box }]. Pure. */
export function placesOf(snapshot) {
  if (!snapshot || !snapshot.elements || !snapshot.nodes) return [];
  return stackKeys(readSide(snapshot)).map(({ on, off, ...p }) => ({ ...p, n: off.length + 1, box: on.box.map(Math.round) }));
}
/**
 * What of a page is not settled by the live page. places: { width: placesOf }; seen: seenFile's content, { places: [{ key, width, still | after, most, shots, least | lost }] }.
 * → { open: { width: [{ ...place, seen: what is known of it, or null }] }, toWatch: the places nobody watched, each with the width to do it at }. Pure.
 */
export function unsettled(places, seen = null) {
  const known = new Map(((seen || {}).places || []).map((p) => [p.key, p])); const open = {}; const toWatch = new Map(); const best = (w) => (w === 1440 ? Infinity : w);
  for (const [w, list] of Object.entries(places)) for (const p of list) {
    const k = known.get(p.key) || null; if (k && k.still) continue; (open[w] ||= []).push({ ...p, seen: k });
    if ((!k || k.lost) && !(toWatch.has(p.key) && best(toWatch.get(p.key).width) >= best(Number(w)))) toWatch.set(p.key, { ...p, width: Number(w) });
  }
  return { open, toWatch: [...toWatch.values()] };
}

/**
 * In the live page: finds the places again, by the names of their designs (the page can be longer now, and a strip that runs has them side by side), then by
 * their size, and keeps their elements. → for each { y: where it stands now } or null.
 */
export function findInPage(places) {
  const named = (e, sel) => { const t = e.localName; const cls = [...e.classList]; return sel === t || (e.id && sel === `${t}#${e.id}`) || cls.some((a) => sel === `${t}.${a}` || cls.some((b) => sel === `${t}.${a}.${b}`)); }; // the frozen name: its id, or two of its classes
  const box = (e) => e.getBoundingClientRect(); const drawn = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const parents = [...document.body.querySelectorAll('*')].filter((e) => e.children.length > 2); const near = (l, y) => l.sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]; window.__sdPlaces = [];
  return places.map((p) => {
    const [x, y, w, h] = p.box; const at = (kids) => { const on = kids.find(drawn) || kids[0]; return { kids, y: box(on).y + scrollY }; };
    const byName = (parents.some((e) => named(e, p.holder)) ? parents.filter((e) => named(e, p.holder)) : parents).map((e) => [...e.children].filter((k) => p.sels.some((s) => named(k, s)))).filter((l) => l.length >= p.n && p.sels.every((s) => l.some((k) => named(k, s)))).map(at).filter((l) => l.kids.some((k) => box(k).width > 0)).sort((a, b) => a.y - b.y);
    const same = (k) => { const r = box(k); return [[r.x + scrollX, x], [r.width, w], [r.height, h]].every(([a, b]) => Math.abs(a - b) <= 4); };
    const hit = byName.length === p.of ? byName[p.nth - 1] : near(byName, y) || near(parents.map((e) => [...e.children].filter(same)).filter((l) => l.length > 2).map(at), y);
    window.__sdPlaces.push(hit ? hit.kids : null); return hit ? { y: hit.y } : null;
  });
}
/** In the live page: which designs of each place are drawn now. */
export const drawnInPage = () => (window.__sdPlaces || []).map((l) => (l ? l.map((e, i) => (e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? i : -1)).filter((i) => i >= 0) : null));

let eyes = null; const tools = () => { if (!eyes) { const need = createRequire(import.meta.url); const pm = need('pixelmatch'); eyes = { PNG: need('pngjs').PNG, match: pm.default || pm }; } return eyes; };
/** How much of two pictures of one place differs, 0 to 1; a pixel more or less at the edge is left out. */
export function apart(a, b, threshold = 0.1) {
  const { PNG, match } = tools(); const width = Math.min(a.width, b.width); const height = Math.min(a.height, b.height); if (Math.abs(a.width - b.width) > 3 || Math.abs(a.height - b.height) > 3) return 1;
  const cut = (p) => { if (p.width === width && p.height === height) return p; const o = new PNG({ width, height }); PNG.bitblt(p, o, 0, 0, width, height, 0, 0); return o; }; return match(cut(a).data, cut(b).data, null, width, height, { threshold }) / (width * height);
}
/** The smallest difference between two of these pictures: what makes one design another. */
export const leastApart = (shots) => Math.min(...shots.flatMap((a, i) => shots.slice(i + 1).map((b) => apart(a, b))));

/** The windows in which places are looked at: those that fit into one are watched together. at = [x, y, w, h] on the page. Pure. */
export function windowsOf(places, vh) {
  const out = []; let todo = [...places].sort((a, b) => a.at[1] - b.at[1]);
  while (todo.length) { const top = todo[0].at[1]; const group = todo.filter((p, i) => !i || p.at[1] + p.at[3] <= top + vh * 0.8); todo = todo.filter((p) => !group.includes(p)); const low = Math.max(...group.map((p) => p.at[1] + p.at[3])); out.push({ group, y: Math.max(0, (top + Math.min(low, top + vh)) / 2 - vh / 2) }); }
  return out;
}
/** Looks at places of a loaded page that nobody touches, window by window: `look(place, picture, seconds, designs drawn)` for each, twice a second, until it answers true or WATCH_MS are over. `gone(place)`: the page ends before it. */
async function watch(page, places, { look, gone, ms = WATCH_MS, alive = () => {}, live = false }) {
  const { PNG } = tools(); const { height: vh, width: vw } = page.viewportSize(); await page.mouse.move(0, 0);
  for (const { group, y } of windowsOf(places, vh)) {
    const from = await page.evaluate((to) => { window.scrollTo({ top: to, behavior: 'instant' }); return window.scrollY; }, y); await page.waitForTimeout(SETTLE_MS); // it slides in, its pictures come
    const open = []; for (const p of group) {
      const [x, top, w, h] = p.at; const l = Math.round(Math.max(0, x)); const t = Math.round(Math.max(0, top - from)); const c = { x: l, y: t, width: Math.min(vw, Math.round(x + w)) - l, height: Math.min(vh, Math.round(top - from + h)) - t };
      if (c.width > 0 && c.height > 0) open.push({ p, c }); else gone(p);
    }
    const begun = Date.now();
    for (let first = true; open.length && (first || Date.now() - begun < ms); first = false) {
      if (!first) await page.waitForTimeout(STEP_MS); alive(); const on = live ? await page.evaluate(drawnInPage) : []; const png = PNG.sync.read(await page.screenshot());
      for (const o of [...open]) { const pic = new PNG({ width: o.c.width, height: o.c.height }); PNG.bitblt(png, pic, o.c.x, o.c.y, o.c.width, o.c.height, 0, 0); if (look(o.p, pic, Math.round((Date.now() - begun) / 1000), on[o.p.i] || null)) open.splice(open.indexOf(o), 1); }
    }
  }
}
/**
 * Watches the live page. → [{ key, still: true } | { key, after: s until the first change, most: the most that differed, shots: a picture of each design that came, least } | { key, lost: true }]. least: leastApart of the shots.
 * A place that is not found again is watched where it was frozen, by its picture alone.
 */
export async function watchLivePlaces(page, places, { alive, ms } = {}) {
  const found = await page.evaluate(findInPage, places.map(({ box, holder, sels, n, nth, of }) => ({ box, holder, sels, n, nth, of }))); const r = new Map();
  const list = places.map((p, i) => ({ ...p, i, at: [p.box[0], found[i] ? found[i].y : p.box[1], p.box[2], p.box[3]] })); for (const p of list) r.set(p.key, { key: p.key, first: null, on: null, after: null, most: 0, shots: [], drawn: new Set(), last: null, since: 0 });
  await watch(page, list, { live: true, alive, ms, gone: (p) => { r.get(p.key).lost = true; }, look: (p, pic, s, on) => {
    const x = r.get(p.key); const id = on ? on.join() : null; if (!x.first) { x.first = pic; x.on = id; }
    const differs = apart(x.first, pic); x.most = Math.max(x.most, differs); if (x.after === null && (differs > STILL || id !== x.on)) x.after = Math.max(1, s);
    // a picture of a design, not of one that fades into the next: exactly one is drawn, and the look before showed the very same (between two short texts a whole fade is less than
    // STILL). One with moving parts never does that: it counts once it has been drawn alone for twice as long as a place takes to settle
    const same = x.last && id === x.id; const rests = same && apart(x.last, pic, 0.02) <= SAME; if (!same) x.since = Date.now(); x.last = pic; x.id = id;
    const settled = on ? on.length === 1 && (rests || Date.now() - x.since >= 2 * SETTLE_MS) : rests;
    if (settled && !(id !== null && x.drawn.has(id)) && x.shots.every((shot) => apart(shot, pic) > (id === null ? STILL : SAME))) { x.shots.push(pic); x.drawn.add(id); }
    return x.shots.length >= p.n;
  } });
  // what is said to stand still is settled for good: no other design was drawn, and what differs is no more than a cursor; or there is nothing to see of the change
  return [...r.values()].map(({ key, lost, after, most, shots, first }) => { if (lost) return { key, lost }; if (after === null || most <= SAME) return { key, still: true }; const all = shots.length ? shots : [first]; return { key, after, most, shots: all, ...(all.length > 1 && { least: leastApart(all) }) }; });
}
/**
 * Does ours change there as the live page does? A judge for one place at one width: (picture) => true once it has seen enough. designs = the live pictures when this width was
 * watched: ours has to come near two of them. One counts when it is the nearest and no farther than half of what the live designs differ, or than ours is from the
 * live one anyway (its letters have other edges). No such pictures: ours has to differ from its first look by half of what the live designs differ (or of the most that was
 * seen). Its first look is the first that stands still, for an entrance or a late picture is no change; what never stands still counts after 10 s. share = how much of this place the same letters cover, against the width that was watched.
 */
export function judgeOurs(seen, designs = [], share = 1) {
  const need = Math.max(SAME, ((seen.least || seen.most) / 2) * Math.min(1, share)); const met = new Set(); let first = null; let last = null; let looks = 0; let own = 0; let most = 0;
  const say = (pic) => {
    looks += 1; if (!first) { if ((!last || apart(last, pic) > Math.min(STILL, need)) && looks * STEP_MS < 10000) { last = pic; return false; } first = pic; } most = Math.max(most, apart(first, pic)); if (designs.length < 2) return most >= need;
    const [best] = designs.map((d, i) => ({ i, v: apart(pic, d) })).sort((a, b) => a.v - b.v); if (first === pic) own = best.v <= FAR ? best.v : 0; if (best.v <= Math.min(FAR, Math.max(need, 1.5 * own))) met.add(best.i); return met.size > 1;
  };
  say.changed = () => most > SAME; return say;
}
/** Watches ours. places: unsettled()'s of this width; judge(place) = judgeOurs. → [{ key, enough, changed }] */
export async function watchOurPlaces(page, places, judge, { ms } = {}) {
  const r = new Map(places.map((p) => [p.key, { say: judge(p), enough: false }]));
  await watch(page, places.map((p) => ({ ...p, at: p.box })), { ms, gone: () => {}, look: (p, pic) => { const x = r.get(p.key); x.enough = x.say(pic); return x.enough; } });
  return [...r].map(([key, x]) => ({ key, enough: x.enough, changed: x.say.changed() }));
}
/** Loads a page and brings it to the state it is watched in: its own timers, every part reached once. */
export async function openToWatch(page, go, tidy) {
  await go(); await page.waitForTimeout(SETTLE_MS); if (tidy) await tidy(page);
  await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight && y < 60000; y += 500) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => { setTimeout(r, 80); }); } window.scrollTo({ top: 0, behavior: 'instant' }); });
}
/** The reasons of one width. places: unsettled()'s of it; watched: watchOurPlaces' answer. Pure. */
export const stillReasons = (places, watched) => places.map((p) => {
  const where = `${p.n} designs stand in one place on the live page, one is seen: ${p.name} at ${p.box[0]},${p.box[1]} (${p.box[2]} × ${p.box[3]})`; const s = WATCH_MS / 1000;
  if (!p.seen) return `${where}. Whether it changes by itself nobody has seen: start the job freeze, it watches the live page there for ${s} s`;
  if (p.seen.lost) return `${where}. The live page could not be watched there: look at it by hand, or tell the owner that this place is not checked`;
  const mine = watched.find((x) => x.key === p.key); if (mine && mine.enough) return null;
  return `${where}. It changes by itself, seen after ${p.seen.after} s; ours ${mine && mine.changed ? 'changes there, but not from one of these designs to another' : `never changes there in ${s} s`}`;
}).filter(Boolean);
