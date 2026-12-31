/* eslint-disable max-len */
/**
 * skills/replica/scripts/served-from.mjs — near which point of its delivery network the live site answered us, kept with every picture taken of it.
 *
 * Some sites show something else in another country: a cookie question, a price, a language. A picture of the live page is then right only for the place it was
 * taken from, and a page built elsewhere fails against it though nothing is wrong with it. Most networks name the point an answer came from, by its airport code
 * (`…-FRA`). It is read from answers that come anyway: nothing is asked for it. The freeze writes it into baseline.json, the project keeps the codes it has seen, and
 * the check says in one line when a set of live pictures shares none of them. It decides nothing, and it is no proof of a country: only the nearest point.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const SERVED_FILE = 'stardust/replica/served-from.json';
export const NOT_KNOWN = 'not known';
const read = (f) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; } catch { return null; } };
/**
 * headers of one answer, names in lower case → [network, code] or null. An answer can pass through two networks and keeps the lines of both, also `server`: the inner one may name
 * a point near the server, on the other side of the world. This order is right either way round: the last cache of x-served-by is near us also where another network stands
 * before it, and cf-ray is only read where it is alone. Pure.
 */
export function pointIn(h = {}) {
  const last = /^cache-.*-([A-Z]{3})$/.exec((h['x-served-by'] || '').split(',').pop().trim()); if (last) return ['fastly', last[1]];
  const pop = /^([A-Z]{3})\d/.exec(h['x-amz-cf-pop'] || ''); if (pop) return ['cloudfront', pop[1]]; const ray = /-([A-Z]{3})$/.exec(h['cf-ray'] || ''); return ray ? ['cloudflare', ray[1]] : null;
}
/** On a page, before it is opened: collects the first point of each network from the answers of this load. → () => { network: code }, or NOT_KNOWN. */
export function watchPoints(page) {
  const seen = {}; page.on('response', (r) => { try { const p = pointIn(r.headers?.()); if (p && !seen[p[0]]) [, seen[p[0]]] = p; } catch { /* an answer that is gone */ } }); return () => (Object.keys(seen).length ? { ...seen } : NOT_KNOWN);
}
/** Adds what this project has seen to its list: { network: [codes] }. points = watchPoints' answer or the pair of pointIn. */
export function keepPoints(points, file = SERVED_FILE) {
  const l = Array.isArray(points) ? [points] : points && typeof points === 'object' ? Object.entries(points) : []; const all = read(file) || {}; let fresh = false;
  for (const [net, code] of l) if (!(all[net] || []).includes(code)) { all[net] = [...(all[net] || []), code]; fresh = true; } if (!fresh) return;
  try { mkdirSync(dirname(file), { recursive: true }); const part = `${file}.${process.pid}`; writeFileSync(part, `${JSON.stringify(all)}\n`); renameSync(part, file); } catch { /* only not kept */ }
}
/** What this project has seen, or null. */
export const pointsHere = (file = SERVED_FILE) => read(file);
/** pictures = `servedFrom` of the live pictures a check compares with, here = pointsHere(). One line when networks that both name share no point, else ''. Pure. */
export function placesLine(pictures, here) {
  const there = {}; for (const p of pictures) if (p && typeof p === 'object') for (const [net, code] of Object.entries(p)) (there[net] ||= new Set()).add(code); const both = Object.keys(there).filter((net) => (here || {})[net]?.length); if (!both.length || both.some((net) => here[net].some((c) => there[net].has(c)))) return '';
  const say = (l) => [...new Set(l)].join(', '); return `the live pictures were answered from ${say(both.flatMap((n) => [...there[n]]))}, this project from ${say(both.flatMap((n) => here[n]))} (airport codes of the nearest delivery point, no proof of a country): a site can show another thing in another country, a cookie question for example. What differs only by that is no fault of ours`;
}
