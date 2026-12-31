#!/usr/bin/env node
/* eslint-disable no-console, no-restricted-syntax, max-len, object-curly-newline */
/**
 * skills/dynamics/scripts/services.mjs — everything the live pages ask of a service, each once, and whether the feature list names it.
 *
 * Usage: node services.mjs [--capture stardust/current/pages] [--parity stardust/dynamics/parity.json] [--out stardust/dynamics/services.md]
 *
 * From the capture (`crawl.mjs --dynamics`), nothing is loaded: data requests, scripts and frames of other hosts, data requests of the site's own
 * domain, and forms. Companies that only measure or advertise are one line. A feature names a service when its text in parity.json holds the
 * service's address, host or name; `fixed` does too. What stays out on purpose: `"leftOut": [{ "service": "<name or address>", "why": "…" }]`.
 * Not in it: what a visitor's click starts, a service asked by the live site's server, and what the capture refused (see the capture's own notes).
 * Names, fails nothing: exit 0, 1 for an error. Read it when you write the feature list. close-run.mjs names what is still unnamed at the end.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vendorFor } from './lib.mjs';

const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const urlOf = (u, base) => { try { return new URL(u, base); } catch { return null; } };
/** The customer's own domain: the last two labels, three under a country's second level. */
export const domainOf = (host) => { const l = host.replace(/:\d+$/, '').split('.'); return l.slice(/^(co|com|org|net|gov|ac|edu|ne|or)$/.test(l.at(-2)) && l.at(-1).length === 2 ? -3 : -2).join('.'); };
/** Parts of the page's own machine: they carry no feature. */
const PLUMBING = /\/_next\/|\/_nuxt\/|csrf|\/i18n\/|manifest(\.json)?$|webmanifest$|\/cdn-cgi\/|\/\.well-known\/|\/wp-json\/oembed/i;
const MEASURES = /^(tag manager|analytics|marketing|RUM|experimentation|feedback)\b/;
/** What a player or a hosted form loads beside itself, on its own pages only. */
const BESIDE = [['video: YouTube', /(^|\.)(google\.com|gstatic\.com|googleapis\.com|doubleclick\.net|ggpht\.com)$/], ['form backend: hosted form vendor', /(^|\.)(live\.com|microsoft\.com|office\.com|office\.net)$/], ['form protection: captcha / antibot', /(^|\.)(google\.com|gstatic\.com)$/]];
const CONTACT = /mail|phone|tel\b|message|name|address|zip|postcode|subject/i;

/** pages: the captured pages' records with `html`. → [{ id, name, group: 'own' | 'form' | 'known' | 'unknown' | 'measure', does, pages: [slug], needles }] */
export function servicesOf(pages) {
  const rows = new Map(); const on = new Map(); // vendor role → its pages
  const add = (id, row, slug, does = null) => { const r = rows.get(id) || { id, ...row, does: new Set(), pages: new Set(), needles: new Set() }; if (does) r.does.add(does); r.pages.add(slug); if (row.fields) { r.fields = row.fields; r.paths = [...(r.paths || []), row.at]; } (row.needles || []).forEach((n) => r.needles.add(n)); rows.set(id, r); return r; };
  const later = [];
  for (const p of pages) {
    const d = p.dynamic || {}; const page = urlOf(p.finalUrl || p.url); if (!page) continue; // eslint-disable-line no-continue
    const site = domainOf(page.host); const bare = page.host.replace(/^www\./, '');
    const other = (host, path, does) => {
      if (domainOf(host).split('.')[0].startsWith(site.split('.')[0]) && does.startsWith('script')) return; // the customer's own file store
      if (/^www\.google\.com$|gstatic\.com$/.test(host) && does.startsWith('script')) return; // for whom, the request beside it says
      const v = vendorFor(host + path) || (/recaptcha/.test(path) ? vendorFor('recaptcha') : null); if (v?.class === '-') return; const domain = domainOf(host);
      if (!v) { later.push({ host, domain, slug: p.slug, does }); return; }
      if (!on.has(v.role)) on.set(v.role, new Set()); on.get(v.role).add(p.slug);
      if (BESIDE.some(([role, re]) => re.test(host) && role !== v.role)) { later.push({ host, domain, slug: p.slug, does, v }); return; }
      add(v.role, { name: v.role, group: MEASURES.test(v.role) ? 'measure' : 'known', needles: [domain, domain.split('.')[0]] }, p.slug, host);
    };
    const own = (host, path, does) => { const main = host.replace(/^www\./, '') === bare; const id = main ? path : host; add(id, { name: id, group: 'own', needles: [id, ...(path.length > 3 ? [path] : [])] }, p.slug, does); };
    for (const e of d.endpoints || []) {
      if (PLUMBING.test(e.path)) continue; // eslint-disable-line no-continue
      const main = e.host.replace(/^www\./, '') === bare; const asks = `${e.method} ${main ? '' : `${e.path} `}${e.contentType || 'no type'}${e.query?.length ? `, asked with ${e.query.slice(0, 5).join(', ')}` : ''}${e.status >= 400 ? `, answered ${e.status}` : ''}`;
      if (domainOf(e.host) === site) own(e.host, e.path, asks); else other(e.host, e.path, `data from ${e.host}`);
    }
    for (const s of d.thirdPartyScriptHosts || []) if (domainOf(s.host) !== site) other(s.host, '', `script from ${s.host}`);
    for (const [, src] of (p.html || '').matchAll(/<iframe\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)) { const u = urlOf(src.replaceAll('&amp;', '&'), page.href); if (u && /^https?:$/.test(u.protocol) && u.host !== page.host) { if (domainOf(u.host) === site) own(u.host, u.pathname, `a frame in the page, ${u.pathname}`); else other(u.host, u.pathname, `frame of ${u.host}`); } }
    for (const f of d.forms || []) {
      const names = f.fieldNames || []; const at = urlOf(f.action, page.href); const fields = names.length ? `asks for ${names.slice(0, 6).join(', ')}` : 'one field without a name';
      if (f.search && (!at || domainOf(at.host) === site)) add('search box', { name: 'search box', group: 'form', needles: ['search'] }, p.slug, f.hasAction ? `sends to ${at.pathname}` : null);
      else if (f.hasAction && at) { const v = vendorFor(at.host); const same = at.host === page.host; add(`form to ${at.host}${at.pathname}`, { name: `form to ${same ? '' : at.host}${at.pathname}`, group: 'form', needles: same ? [at.pathname] : [at.host + at.pathname, at.host, ...(v ? [v.role.split(': ')[1]] : [])], fields: names.join(), at: page.pathname }, p.slug, `${f.method} ${fields}`); }
      else if (f.method === 'post' || names.some((n) => CONTACT.test(n))) add(`form on ${page.pathname}`, { name: `form on ${page.pathname}, sent by script`, group: 'form', fields: names.join(), at: page.pathname }, p.slug, fields);
    }
  }
  for (const x of later) { // a player's own requests are the player's, where nothing else asks that host
    const everywhere = new Set(later.filter((y) => y.host === x.host).map((y) => y.slug)); const by = [...everywhere].every((s) => BESIDE.some(([role, re]) => re.test(x.host) && on.get(role)?.has(s)));
    if (!by) { if (x.v) add(x.v.role, { name: x.v.role, group: MEASURES.test(x.v.role) ? 'measure' : 'known', needles: [x.domain, x.domain.split('.')[0]] }, x.slug, x.host); else add(x.domain, { name: x.domain, group: 'unknown', needles: [x.domain] }, x.slug, x.does); }
  }
  return [...rows.values()].map((r) => ({ ...r, does: [...r.does], pages: [...r.pages], needles: [...new Set([...r.needles, r.id, ...(r.group === 'known' || r.group === 'measure' ? [r.name.split(': ')[1]] : [])])] }));
}

/**
 * A consent service that is on the page and drew nothing where the pages were captured: its box is there and empty. By country or address it can draw its question and a button for the
 * settings for others, and no picture of ours shows that. carried: the names of the services our pages load on the customer's domain (tags-check.mjs). → lines for the report, [] where
 * there is none. Pure.
 */
export function silentConsent(pages, carried = []) {
  const by = new Map(); for (const p of pages) for (const s of (p.dynamic || {}).thirdPartyScriptHosts || []) {
    const v = vendorFor(s.host); const m = (v?.box || v?.boxClass) && new RegExp(v.box ? `<([a-z]+)\\b[^>]*\\sid\\s*=\\s*["']?${v.box}["'\\s>][^>]*>` : `<([a-z]+)\\b[^>]*\\sclass\\s*=\\s*["'](?:[^"']*\\s)?${v.boxClass}[\\s"'][^>]*>`, 'i').exec(p.html || ''); if (!m) continue; // eslint-disable-line no-continue
    const row = by.get(v.role) || { with: 0, empty: 0 }; row.with += 1; if (new RegExp(`^\\s*</${m[1]}\\s*>`, 'i').test(p.html.slice(m.index + (m[0].endsWith('>') ? m[0].length : 0)))) row.empty += 1; by.set(v.role, row);
  }
  return [...by].filter(([, r]) => r.empty === r.with).map(([role, r]) => { const name = role.split(': ')[1]; return `Visitors in some countries see a cookie button of ${name} here. It was not shown where we captured, and the test site doesn't show it.${carried.includes(name) ? ' On your own domain the service shows it itself.' : ''} (Its box is empty on ${r.with} captured page${r.with > 1 ? 's' : ''}; that it goes by country is likely, not proven${carried.includes(name) ? '' : `; the new pages do not load ${name}: to do for the owner`})`; });
}

const flat = (path) => (path || '').replace(/\.html$|\/$/g, '');
/** The forms a `form-flow` check uses: the check names a page, so only where one form stands there. The same fields on another page = the same form. */
function formsUsed(services, features) {
  const forms = services.filter((s) => s.group === 'form' && s.paths); const at = (path) => forms.filter((s) => s.paths.some((p) => flat(p) === flat(path)));
  const used = features.flatMap((f) => f.checks || []).filter((c) => c.type === 'form-flow').map((c) => at(c.path)).filter((l) => l.length === 1).map(([s]) => s.fields);
  return new Set(used.filter(Boolean));
}
/** Which of them the feature list does not name. Pure. */
export function unnamed(services, parity) {
  const left = (parity.leftOut || []).filter((x) => x.service && x.why); const text = JSON.stringify([parity.features || [], parity.fixed || []]).toLowerCase(); const leftText = left.map((x) => String(x.service).toLowerCase());
  const kind = (s) => s.name.split(':')[0].toLowerCase(); const ofClass = { consent: /"consent"|"consent-gate"|cookie/, video: /"video-plays"/, search: /"search-query"|"search"/, maps: /"map"|\bmap\b/ };
  const used = formsUsed(services, parity.features || []);
  return services.filter((s) => {
    if (leftText.some((l) => s.needles.some((n) => l.includes(n.toLowerCase()) || (l.length > 4 && n.toLowerCase().includes(l))) || (s.group === 'measure' && /analytic|advert|measur|tracking|tags\b/.test(l)))) return false;
    if (s.needles.some((n) => n.length > 2 && text.includes(n.toLowerCase()))) return false;
    if (s.group === 'known' && ofClass[kind(s)]?.test(text)) return false;
    return !(s.fields && used.has(s.fields));
  });
}

/** One line each for the services given; the companies that only measure or advertise together. */
export function serviceLines(services) {
  const at = (r) => `${r.pages.length} page${r.pages.length > 1 ? 's' : ''}${r.pages.length < 4 ? ` (${r.pages.join(', ')})` : ''}`; const measure = services.filter((r) => r.group === 'measure'); const order = ['own', 'form', 'known', 'unknown'];
  return [...services.filter((r) => r.group !== 'measure').sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || b.pages.length - a.pages.length).map((r) => `${r.name}: ${r.does.slice(0, 3).join('; ') || 'asked by the page'}; ${at(r)}`),
    ...(measure.length ? [`analytics and advertising: ${measure.map((r) => `${r.name.split(': ')[1]} (${[...new Set(r.does.map((h) => domainOf(h.replace(/^.* (from|of) /, ''))))].slice(0, 5).join(', ')})`).join(', ')}; up to ${Math.max(...measure.map((r) => r.pages.length))} pages`] : [])];
}

/** The captured pages, with their saved HTML. */
export const pagesIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => { const p = readJson(join(dir, f), {}); const h = join(dir, f.replace(/json$/, 'html')); return { ...p, slug: p.slug || f.slice(0, -5), html: existsSync(h) ? readFileSync(h, 'utf8') : '' }; }).filter((p) => p.url) : []);
const PAGES = 'stardust/current/pages'; const PARITY = 'stardust/dynamics/parity.json'; const OUT = 'stardust/dynamics/services.md';
/** Reads the capture, writes the list, → { all, missing } as lines. */
export function writeServices({ capture = PAGES, parity = PARITY, out = OUT, carried = [] } = {}) {
  const captured = pagesIn(capture); const services = servicesOf(captured); if (!services.length) return { all: [], missing: [], silent: [], out }; const list = readJson(parity, null); const missing = unnamed(services, list || {}); const not = new Set(missing.map((s) => s.id));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `# What the live pages ask of a service\n\nFrom the capture. Each becomes a feature in parity.json, or stands in its \`leftOut\` with a reason: \`{ "service": "…", "why": "…" }\`.\n${[['Not in the feature list, not left out with a reason', services.filter((s) => not.has(s.id))], ['Named', services.filter((s) => !not.has(s.id))]].filter(([, l]) => l.length).map(([h, l]) => `\n## ${h}\n\n${serviceLines(l).map((x) => `- ${x}`).join('\n')}\n`).join('')}`);
  return { all: serviceLines(services), missing: serviceLines(missing), silent: silentConsent(captured, carried), out };
}

const real = (f) => { try { return realpathSync(f); } catch { return f; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) {
  const argv = process.argv.slice(2); const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv.includes('--help') || argv.includes('-h')) console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\n\/\*\*[\s\S]*?\*\//)[0].replace(/^\n\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim());
  else {
    try { const { all, missing } = writeServices({ capture: arg('capture'), parity: arg('parity'), out: arg('out') }); for (const l of missing) console.log(`not named — ${l}`); console.log(`services: ${all.length} asked by the live pages, ${missing.length} not in the feature list and not left out with a reason; ${arg('out') || OUT}`); } catch (e) { console.error(`services: ${e.message}`); process.exitCode = 1; }
  }
}
