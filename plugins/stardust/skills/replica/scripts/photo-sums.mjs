/* eslint-disable max-len, object-curly-newline */
/**
 * A checksum of each photo of a live page, of the bytes the browser was given for it, so that two captures of one page can be told apart: did the picture service answer with another file, or did we draw the
 * same file in another way? Kept in baseline.json as photos: ["<sum> <bytes> <address>"], one line each, in the order of the addresses. An address that was answered twice with other bytes stands there twice.
 * Imported by stitch-shot.mjs. The bytes are read from the browser's own protocol: nothing is asked of the site a second time. Not in the list: drawings (SVG), what a script or the page itself holds
 * (data:, blob:), pictures in frames, counting pixels, and an answer the browser no longer has.
 */
import { createHash } from 'node:crypto';

const LEAST = 200; // bytes: anything smaller is a counting pixel or an empty place, no photo
/** Watches the page from before it is opened. → take(ms): the list as it is then; what is still being read after `ms` is left out. Never throws: a capture does not fail for this. */
export async function watchPhotos(page) {
  const rows = new Set(); const open = new Set(); const asked = new Map(); const photo = new Map();
  try {
    const cdp = await page.context().newCDPSession(page); await cdp.send('Network.enable');
    // a picture that redirects keeps its id: the address the page wrote is the first one
    cdp.on('Network.requestWillBeSent', (e) => { if (e.type === 'Image' && /^https?:/.test(e.request.url) && !asked.has(e.requestId)) asked.set(e.requestId, e.request.url); });
    cdp.on('Network.responseReceived', (e) => { if (asked.has(e.requestId) && e.response.status === 200 && /^image\/(?!svg)/i.test(e.response.mimeType || '')) photo.set(e.requestId, asked.get(e.requestId)); });
    cdp.on('Network.loadingFinished', ({ requestId }) => {
      const url = photo.get(requestId); if (!url) return; photo.delete(requestId);
      const one = cdp.send('Network.getResponseBody', { requestId }).then(({ body, base64Encoded }) => { const b = Buffer.from(body, base64Encoded ? 'base64' : 'utf8'); if (b.length >= LEAST) rows.add(`${createHash('sha256').update(b).digest('hex').slice(0, 16)} ${b.length} ${url}`); }, () => { /* the browser no longer has it */ }).finally(() => open.delete(one));
      open.add(one);
    });
  } catch { return async () => null; } // no protocol: nothing is known
  return async (ms = 2000) => { let t; await Promise.race([Promise.all(open), new Promise((r) => { t = setTimeout(r, ms); })]); clearTimeout(t); const at = (r) => r.split(' ').slice(2).join(' '); return [...rows].sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : a < b ? -1 : 1)); };
}
