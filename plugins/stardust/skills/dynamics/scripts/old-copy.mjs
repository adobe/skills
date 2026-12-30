/* eslint-disable max-len, object-curly-newline */
/**
 * old-copy.mjs — the published host (aem.live) may hand out a code file from before the last push, out of its cache, for up to two hours. Which files, and until when: for
 * dynamics-check, when a feature works on the preview and fails there. A library, no CLI.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** When a copy runs out, from the headers of its answer: max-age less age, or null where they do not say. Pure. */
export function untilOf(headers = {}, now = Date.now()) {
  const m = /(?:s-maxage|max-age)=(\d+)/i.exec(headers['cache-control'] || ''); if (!m) return null; const left = +m[1] - (+headers.age || 0); return left > 0 ? new Date(now + left * 1000).toISOString() : null;
}
/** The code files that the published host answers otherwise than the preview → [{ file, until, body, type }], body and type = the preview's, the file of now. */
export async function oldCopies({ live, origin, headers = {}, get = (u) => fetch(u, { headers: { ...(u.startsWith(origin) && headers) }, signal: AbortSignal.timeout(20000) }) }) {
  const files = ['blocks', 'scripts', 'styles'].filter((d) => existsSync(d)).flatMap((d) => readdirSync(d, { recursive: true }).filter((f) => /\.(m?js|css)$/.test(f)).map((f) => join(d, f).split('\\').join('/'))); const out = [];
  const one = async (file) => { try { const [a, b] = await Promise.all([`${origin}/${file}`, `${live}/${file}`].map(get)); if (!a.ok || !b.ok) return; const [x, y] = await Promise.all([a, b].map(async (r) => Buffer.from(await r.arrayBuffer()))); if (!x.equals(y)) out.push({ file, until: untilOf(Object.fromEntries(b.headers)), body: x, type: a.headers.get('content-type') || undefined }); } catch { /* no answer proves nothing */ } };
  const left = [...files]; await Promise.all(Array.from({ length: 8 }, async () => { while (left.length) await one(left.shift()); })); // eslint-disable-line no-await-in-loop
  return out.sort((p, q) => (p.file < q.file ? -1 : 1));
}
/** In words, for the report. Pure. */
export const sayOld = (l) => `the published host still gives an old copy of ${l.slice(0, 5).map(({ file, until }) => `${file} (${until ? `until ${until.slice(0, 16).replace('T', ' ')} UTC` : 'it does not say until when'})`).join(', ')}${l.length > 5 ? ` and ${l.length - 5} more` : ''}`;
