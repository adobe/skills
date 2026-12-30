#!/usr/bin/env node
/* eslint-disable no-console, no-restricted-syntax, max-len, object-curly-newline */
/**
 * skills/dynamics/scripts/live-tags.mjs — the tag managers and cookie services the live page loads, and the file that loads the same ones here.
 *
 * Usage: node live-tags.mjs [--write] [--capture stardust/current/pages] [--state stardust/state.json]
 *
 * For a site that keeps its design and moves to its own domain (skill replica): whoever moves the domain gets the tags they had, not one more. From the capture
 * alone (`crawl.mjs --dynamics`), nothing is loaded. It says which container and which cookie service the page loads, with their ids, and how the live page ties
 * them to the visitor's consent:
 *   container-asks  the container brings the cookie question along and asks by itself: it loads at once
 *   service         the page loads the cookie service and the container, both before any answer: both load at once, in the live page's order
 *   after-yes       the site's own question decides: the container loads after the visitor's yes, never after a no
 *   no-question     the live page asks for nothing: the container loads at once
 *   unknown         the capture does not show how consent holds: the container is written and stays off
 * --write writes scripts/martech.js (never over one that is there). It loads on the customer's hosts only. `const ON = false` in it is the one switch.
 * It has to be started: `import('./martech.js')` in loadLazy() of scripts/scripts.js; with after-yes the site's own cookie panel calls its allowTags() after a yes,
 * and on every later page of a visitor who said yes. tags-check.mjs (part of dynamics-check --require-operated) proves it under the customer's address.
 * Exit 0, 1 for an error or when --write finds the file.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readJSON, vendorFor } from './lib.mjs';
import { pagesIn } from './services.mjs';

const urlOf = (u) => { try { return new URL(u); } catch { return null; } };
const isContainer = (v) => /^tag manager: /.test(v?.role || ''); const isConsent = (v) => /^consent: /.test(v?.role || ''); const nameOf = (v) => v.role.split(': ')[1];
/** What tells one container from another: its id, or its address. */
export const idOf = (src) => { const u = urlOf(src); return !u ? src : u.searchParams.get('id') || (/\/(gtm|js)$/.test(u.pathname) ? '' : u.host + u.pathname); };
/** The customer's hosts, with and without www. Another subdomain is one host. */
export const hostsOf = (originUrl) => { const h = urlOf(originUrl)?.hostname; if (!h) return []; const bare = h.replace(/^www\./, ''); return h !== bare || bare.split('.').length === (/\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(bare) ? 3 : 2) ? [bare, `www.${bare}`] : [h]; };

/** A default for Google's consent mode that the page itself sets: its text, only when it is plain data. */
function consentDefault(html) {
  for (const [, code] of html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) { const m = /gtag\s*\(\s*['"]consent['"]\s*,\s*['"]default['"]\s*,\s*(\{[^{}]*\})\s*\)/.exec(code); if (m && !/google_tag_manager/.test(code)) return /^\{[\s\w'",:[\]-]*\}$/.test(m[1]) ? m[1].replace(/\s+/g, ' ') : null; }
  return undefined;
}
const COOKIE_WORDS = /(cookie|consent|privacy)[\s-]*(settings|preferences|choices)|manage (your )?cookies/i;

/**
 * pages: the captured pages with `html`. → { how, why, containers: [{ vendor, id, src, boot }], consent: [{ vendor, src, id, idAttr, self, by }], first: 'consent' | 'container', brought: [names the container loads],
 * direct: [names of what the page loads to measure beside it], frames: [ids], layer, data: [names of what the page tells the container], setsDefault: [texts] }. Pure.
 */
export function tagsOf(pages) {
  const containers = new Map(); const consent = new Map(); const brought = new Set(); const frames = new Set(); const direct = new Set(); const seen = []; const data = new Set(); let setsDefault = []; let layer = 'dataLayer'; let unread = false;
  for (const p of pages) {
    const html = p.html || ''; const s = p.dynamic?.scripts; const own = []; if (s?.layer) layer = s.layer; for (const k of s?.data || []) data.add(k); const d = s?.defaults ? s.defaults.map((x) => JSON.stringify(x)) : consentDefault(html); if (d === null) unread = true; else if (d?.length && !setsDefault.length) setsDefault = [d].flat();
    const rows = s ? s.list : [...html.matchAll(/<script\b[^>]*\ssrc\s*=\s*["']([^"']+)["']/gi)].map(([, x]) => urlOf(x.startsWith('//') ? `https:${x}` : x.replaceAll('&amp;', '&'))?.href).filter(Boolean).map((src) => ({ src, by: null, after: null }));
    for (const [i, r] of rows.entries()) {
      const v = vendorFor(r.src); if (!v) continue; // eslint-disable-line no-continue
      const via = (r.by || []).map((h) => vendorFor(h)).find(isContainer) || (r.by || []).some((h) => [...containers.values()].some((c) => new URL(c.src).host === h)); const id = idOf(r.src);
      if (isContainer(v) && !via && !/\bgtm=/.test(r.src)) { const loader = (v.loaders || []).find((l) => new RegExp(l.match, 'i').test(r.src)); if (v.loaders && !loader) continue; if (s || loader?.boot !== 'gtag') { if (!containers.has(id)) containers.set(id, { vendor: nameOf(v), id, src: r.src, boot: loader?.boot || null, ...(loader?.boot === 'gtag' && { config: s?.configs?.length ? s.configs : [[id, null]] }) }); own.push({ kind: 'container', i, after: r.after }); } } // eslint-disable-line no-continue
      else if (isConsent(v)) { if (!consent.has(nameOf(v))) consent.set(nameOf(v), { vendor: nameOf(v), src: v.cmp?.src || r.src, id: v.cmp ? (new RegExp(`\\s${v.cmp.idAttr}=["']([^"']+)`).exec(html) || [])[1] || null : null, idAttr: v.cmp?.idAttr || null, self: !!v.cmp, by: s ? (via ? 'container' : 'page') : null }); if (!own.some((x) => x.kind === 'consent')) own.push({ kind: 'consent', i, after: r.after }); }
      else if (via) brought.add(isContainer(v) ? `${nameOf(v)} ${id}` : nameOf(v)); else if (s && /^(analytics|marketing|RUM|experimentation|feedback)\b/.test(v.role) && (r.by || []).every((h) => h === urlOf(p.finalUrl || p.url)?.host)) direct.add(nameOf(v) || v.role);
    }
    for (const [id] of html.matchAll(/\bGTM-[A-Z0-9]{4,10}\b/g)) frames.add(id);
    seen.push({ own, answered: !!s?.answered, remembered: !!s?.remembered, known: !!s, words: COOKIE_WORDS.test(html) });
  }
  const inFrame = [...frames].filter((id) => !containers.has(id)); const services = [...consent.values()]; const all = [...containers.values()];
  const facts = { containers: all.length ? all : inFrame.map((id) => ({ vendor: 'Google Tag Manager', id, src: `https://www.googletagmanager.com/gtm.js?id=${id}`, boot: 'gtm' })), consent: services, first: 'consent', brought: [...brought].sort(), direct: [...direct].filter((x) => !brought.has(x)).sort(), frames: all.length ? [] : inFrame, layer, data: [...data], setsDefault };
  const say = (how, why) => ({ how, why, ...facts });
  if (!facts.containers.length && !services.length) return say('nothing', 'the live page loads no tag manager and no cookie service');
  if (!seen.some((x) => x.known)) return say('unknown', 'the capture does not say who loads what, and when: it was made by an older version');
  if (!all.length && inFrame.length) return say('unknown', `the live page loads ${inFrame.join(', ')} in a frame of its own, not in the page`);
  if (unread) return say('unknown', 'the live page sets a default for consent in its own code, and it is no plain data');
  const answered = seen.filter((x) => x.answered); const judged = answered.length ? answered : seen; const boxes = judged.flatMap((x) => x.own.filter((o) => o.kind === 'container')); const late = boxes.length > 0 && boxes.every((o) => o.after === true); const early = boxes.every((o) => !o.after);
  if (services.length && !all.length) return say(services.every((c) => c.self) ? 'service' : 'unknown', services.every((c) => c.self) ? 'the live page loads its cookie service, and no tag manager' : `${services[0].vendor} is started with settings that only the live page's own code holds`);
  if (services.length && services.every((c) => c.by === 'container')) return say(early ? 'container-asks' : 'unknown', early ? `the container brings ${services.map((c) => c.vendor).join(' and ')} along` : 'the live page loads the container after the answer, and the question comes with the container');
  if (services.length) {
    const pairs = seen.filter((x) => x.own.some((o) => o.kind === 'consent') && x.own.some((o) => o.kind === 'container')).map((x) => x.own.find((o) => o.kind === 'consent').i < x.own.find((o) => o.kind === 'container').i); facts.first = pairs.length && pairs.every((x) => !x) ? 'container' : 'consent';
    const weak = services.filter((c) => !c.self || !c.id); return !early ? say('unknown', `the live page waits with the container for an answer in ${services[0].vendor}, and the capture does not say for which`) : weak.length ? say('unknown', `${weak[0].vendor} is started with settings that only the live page's own code holds`) : say('service', `the live page loads ${services.map((c) => c.vendor).join(' and ')} and the container before any answer`);
  }
  if (answered.length) return late ? say('after-yes', 'the live page loads the container only after the answer to its own question') : say('unknown', 'the live page asks a question of its own and loads the container before the answer: what the answer changes is not in the capture');
  return seen.some((x) => x.words) ? say('unknown', 'the live page has settings for cookies, and the capture answered no question of it') : say('no-question', 'the live page asks for no consent');
}

/** In words, one line each: what starts on the customer's domain. */
export const tagLines = (t) => [...(t.first === 'container' ? [] : t.consent.filter((c) => c.by !== 'container')).map((c) => `${c.vendor}${c.id ? ` (${c.id})` : ''}, the cookie question`), ...t.containers.map((c) => `${c.vendor} ${[c.id, ...(c.config || []).map(([id]) => id).filter((id) => id !== c.id)].join(', ')}${t.consent.some((x) => x.by === 'container') ? `, which brings ${t.consent.filter((x) => x.by === 'container').map((x) => x.vendor).join(' and ')} along` : ''}`), ...(t.first === 'container' ? t.consent.filter((c) => c.by !== 'container').map((c) => `${c.vendor}${c.id ? ` (${c.id})` : ''}, the cookie question`) : [])];

/** A text of plain data, as it stands in a page or in JSON. */
export const plainOf = (text) => { try { return JSON.parse(text); } catch { try { return JSON.parse(text.replace(/'/g, '"').replace(/([{,]\s*)([\w-]+)\s*:/g, '$1"$2":').replace(/,\s*([}\]])/g, '$1')); } catch { return { text }; } } };
/** What a page says goes into code of ours as text only: it can close neither a string nor a comment. */
const quote = (s) => `'${String(s).replace(/['\\]/g, '\\$&').replace(/[\n\r\u2028\u2029]/g, ' ')}'`;
const literal = (x) => (Array.isArray(x) ? `[${x.map(literal).join(', ')}]` : x && typeof x === 'object' ? `{ ${Object.entries(x).map(([k, v]) => `${/^[a-z_$][\w$]*$/i.test(k) ? k : quote(k)}: ${literal(v)}`).join(', ')} }` : typeof x === 'string' ? quote(x) : String(x));

const WORDS = { 'container-asks': 'It asks for consent by itself.', service: 'The cookie service comes with the page, as before.', 'after-yes': 'It loads after the visitor\'s yes: the cookie panel calls allowTags().', 'no-question': 'The site asks for no consent.', unknown: 'OFF: nobody could show that it waits for consent as the site did.' };
/** scripts/martech.js for these facts. Pure. */
export function codeOf(t, hosts) {
  const q = quote; const wait = t.how === 'after-yes'; const needs = (b) => t.containers.some((c) => c.boot === b);
  const box = t.containers.map((c) => (c.boot === 'gtag' ? `  gtag('js', new Date());\n${(c.config || [[c.id]]).map(([id, more]) => `  gtag('config', ${q(id)}${more ? `, ${literal(more)}` : ''});\n`).join('')}` : c.boot === 'gtm' ? '  layer().push({ \'gtm.start\': Date.now(), event: \'gtm.js\' });\n' : '') + `  load(${q(c.src)});\n`).join('');
  const ask = t.consent.filter((c) => c.self && c.by !== 'container').map((c) => `  load(${q(c.src)}${c.id ? `, { ${q(c.idAttr)}: ${q(c.id)} }` : ''});\n`).join('');
  return `/*
 * The tags the site has always loaded, on its own address only: visits of a test address are not counted.
${tagLines(t).map((l) => ` * ${l.replace(/\*\//g, '* /').replace(/\s+/g, ' ')}\n`).join('')} * ${WORDS[t.how]}
 */
const HOSTS = [${hosts.map(q).join(', ')}];
// The one switch. false: nothing is loaded anywhere.
const ON = ${t.how !== 'unknown'};
const own = ON && HOSTS.includes(window.location.hostname);
let started = false;

function load(src, attributes = {}) {
  const script = document.createElement('script');
  script.async = true;
  Object.entries(attributes).forEach(([name, value]) => script.setAttribute(name, value));
  script.src = src;
  document.head.append(script);
}
${needs('gtm') || needs('gtag') || t.setsDefault.length ? `
function layer() {
  window.${t.layer} = window.${t.layer} || [];
  return window.${t.layer};
}
` : ''}${needs('gtag') || t.setsDefault.length ? `
function gtag() {
  // eslint-disable-next-line prefer-rest-params
  layer().push(arguments);
}
` : ''}
/** ${wait ? 'The visitor said yes, now or on an earlier visit.' : 'Loads them, once.'} */
export function allowTags() {
  if (!own || started) return;
  started = true;
${t.setsDefault.map((d) => `  gtag('consent', 'default', ${literal(plainOf(d))});\n`).join('')}${t.first === 'container' ? box + ask : ask + box}}
${wait ? '' : '\nallowTags();\n'}`;
}

const real = (f) => { try { return realpathSync(f); } catch { return f; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) {
  const argv = process.argv.slice(2); const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
  if (argv.includes('--help') || argv.includes('-h')) console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\n\/\*\*[\s\S]*?\*\//)[0].replace(/^\n\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim());
  else {
    const t = tagsOf(pagesIn(arg('capture', 'stardust/current/pages'))); const hosts = hostsOf(readJSON(arg('state', 'stardust/state.json'), {}).site?.originUrl); const FILE = 'scripts/martech.js';
    console.log(`live-tags: ${t.how} — ${t.why}`); for (const l of tagLines(t)) console.log(`  ${l}`); if (t.brought.length) console.log(`  the container brings along: ${t.brought.join(', ')}`);
    if (argv.includes('--write') && t.how !== 'nothing') {
      if (!hosts.length) { console.error('live-tags: the customer\'s host is not known: site.originUrl in stardust/state.json'); process.exitCode = 1; } else if (existsSync(FILE)) { console.error(`live-tags: ${FILE} is there already and stays as it is`); process.exitCode = 1; } else { writeFileSync(FILE, codeOf(t, hosts)); console.log(`live-tags: wrote ${FILE}${t.how === 'unknown' ? ', switched off' : ''}. Start it: import('./martech.js') in loadLazy() of scripts/scripts.js${t.how === 'after-yes' ? '; the cookie panel calls its allowTags() after a yes, and for a visitor who said yes before' : ''}`); }
    }
  }
}
