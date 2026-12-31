/* eslint-disable max-len, no-continue, no-await-in-loop */
/**
 * skills/replica/scripts/capture-broken.mjs — a picture that is broken on the live site itself and works on ours is no fault of ours.
 *
 * Broken = the file answers 404 or 410, or what comes is no picture, in two loads of the page: the one that is frozen and, only where one was found, one
 * more in a context of its own. Never one that was refused (401, 403, 429), that a server error or the time cost us, or that had not come yet: those are faults
 * of the capture, and count as ever. So does a picture that comes with damaged colours: it is what visitors see.
 *   live record:  broken [{ src, alt, why, box: [x, y, w, h] | null }]     box = its place: a broken picture shrinks to its alt text, the largest element around
 *                 it that holds nothing else (no words, no other picture, no control) keeps the place. null = something else lies over it
 *   our record:   leaves [{ src, x, yA, yB, w, h, share }]                 the part of that place that a loaded picture of ours covers (yA there, yB on ours; share of the
 *                 place it covers). Only that part is left out of the comparison (pixel-compare.mjs --leave); the height, the texts and the total stay as they are
 * Imported by stitch-shot.mjs. Not seen: a picture of a style sheet, in a frame or a shadow root. Which picture of ours stands there is judged at the widths at which the live one works.
 */
import { readFileSync } from 'node:fs';

export const FAR_OFF = 40; // px our picture may stand higher or lower than its place: the shift the comparison allows as well
/** What the browser was answered for each picture of the main page: Map address → { status, type }. Asked on the browser's own protocol: it hides an answer from another host that is no picture from everybody else. */
export async function pictureAnswers(page) {
  const answers = new Map(); const asked = new Map();
  try {
    const cdp = await page.context().newCDPSession(page); await cdp.send('Network.enable');
    // the two events of a request come in either order: the second puts them together. A picture that redirects has several addresses under one id, and the last answer is that of each
    const got = new Map(); const add = (m, id, x) => { m.set(id, [...(m.get(id) || []), x]); const last = (got.get(id) || []).at(-1); if (last) for (const url of asked.get(id) || []) answers.set(url, last); };
    cdp.on('Network.requestWillBeSent', (e) => { if (e.type === 'Image') add(asked, e.requestId, e.request.url); });
    cdp.on('Network.responseReceivedExtraInfo', (e) => { const type = Object.entries(e.headers).find(([k]) => k.toLowerCase() === 'content-type'); add(got, e.requestId, { status: e.statusCode, type: type ? type[1] : '' }); });
  } catch { /* no protocol: nothing is known to be broken */ }
  return answers;
}
/** Runs IN THE PAGE, live and ours: the pictures it shows. broken = with answers, those that are broken; else, for `places`, ours that stand there. */
export async function picturesNow({ answers = null, places = null, far = 40 }) {
  const THING = 'img,svg,video,canvas,iframe,embed,object,input,button,select,textarea,a[href],[role="button"]'; const all = [...document.body.querySelectorAll('*')];
  const words = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()); const painted = (e) => getComputedStyle(e).backgroundImage !== 'none';
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); }; const drawn = (e) => (e.matches(THING) || words(e) || painted(e)) && seen(e);
  const at = (e) => { const b = e.getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; };
  const covered = (i, box, [x, y, w, h]) => all.some((e) => { if (e.contains(i) || box.contains(e) || !drawn(e)) return false; const [u, v, p, q] = at(e); return Math.min(x + w, u + p) - Math.max(x, u) > 2 && Math.min(y + h, v + q) - Math.max(y, v) > 2; });
  const images = all.filter((e) => e.localName === 'img' && seen(e)); const found = [];
  if (answers) {
    for (const i of images) {
      const src = i.currentSrc || i.src; const a = answers[src]; if (!a || !i.complete || i.naturalWidth) continue; const gone = a.status === 404 || a.status === 410;
      if (!gone && !(a.status >= 200 && a.status < 300 && await i.decode().then(() => false, () => true))) continue;
      const alone = (p) => !painted(p) && !words(p) && ![...p.querySelectorAll('*')].some((e) => (e.contains(i) ? e !== i && (words(e) || painted(e)) : drawn(e)));
      let box = i; for (let p = i.parentElement; p && p !== document.body && alone(p); p = p.parentElement) box = p;
      found.push({ src, alt: i.alt || '', why: gone ? `answers ${a.status}` : `answers with ${a.type || 'something'} that is no picture`, box: covered(i, box, at(box)) ? null : at(box) });
    }
    return found;
  }
  for (const { src, box } of places) {
    if (!box) continue; const [x, y, w, h] = box; let best = null;
    for (const i of images) {
      if (!i.complete || !i.naturalWidth) continue; const [u, v, p, q] = at(i); if (u < x - 3 || u + p > x + w + 3 || q > h + 3) continue;
      const yA = Math.max(y, Math.min(v, y + h - q)); const off = Math.abs(v - yA); if (off <= far && (!best || off < best.off) && !covered(i, i, [u, v, p, q])) best = { off, u, v, p, q, yA };
    }
    if (best) found.push({ src, x: Math.round(best.u), yA: Math.round(best.yA), yB: Math.round(best.v), w: Math.round(best.p), h: Math.round(best.q), share: Math.round((100 * best.p * best.q) / (w * h)) / 100 });
  }
  return found;
}
/** The live side. `again(places)` opens the page once more and gives { page, answers, close }; it is asked only where something is broken. → the ones broken in both loads. */
export async function brokenPictures(page, answers, again) {
  const now = await page.evaluate(picturesNow, { answers: Object.fromEntries(answers) }).catch(() => []); if (!now.length) return [];
  const twice = await again(now).then(async (x) => { const l = await x.page.evaluate(picturesNow, { answers: Object.fromEntries(x.answers) }); await x.close(); return l; }).catch(() => []); return now.filter((x) => twice.some((y) => y.src === x.src && y.why === x.why));
}
/** What a live record says of its broken pictures. Pure but for the read. */
export const brokenIn = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')).broken || []; } catch { return []; } };
/** Our side: where a loaded picture of ours stands in the place of a broken one. */
export const leavesOf = (page, places) => page.evaluate(picturesNow, { places, far: FAR_OFF }).catch(() => []);
/** As an argument of pixel-compare.mjs --leave. Pure. */
export const leaveArg = (leaves) => (leaves || []).map((l) => `${l.x}:${l.yA}:${l.w}:${l.h}@${l.yB}`).join(',');
const nameOf = (src) => { const n = src.split(/[?#]/)[0].split('/').pop() || src; try { return decodeURIComponent(n); } catch { return n; } };
/** For the owner: a line for each kind, the first files by name. A line that is the same at every width is told once. Pure. */
export function brokenNotes(broken, leaves, width = '') {
  const kinds = new Map();
  for (const b of broken || []) {
    const l = (leaves || []).find((x) => x.src === b.src); const at = l && l.share >= 0.5 ? '' : `${width}: `;
    const told = !l ? `Nothing is left out of the comparison: ${b.box ? 'ours shows no loaded picture in its place' : 'something else lies over its place'}` : `Ours shows it, its place is left out of the comparison${at ? `, only the ${Math.round(l.share * 100)} % of it that ours covers` : ''}`;
    const key = `${at}for the owner: broken on the live page itself (${b.why}): |. ${told}. Nothing to repair: never break or drop a picture of ours to match`; kinds.set(key, [...(kinds.get(key) || []), nameOf(b.src)]);
  }
  return [...kinds].map(([k, names]) => { const l = [...new Set(names)]; const [head, tail] = k.split('|'); return `${head}${l.slice(0, 5).join(', ')}${l.length > 5 ? ` and ${l.length - 5} more` : ''}${tail}`; });
}
