#!/usr/bin/env node
/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop, max-len, object-curly-newline */
/**
 * skills/dynamics/scripts/tags-check.mjs — do our pages start the customer's tags on the customer's domain as the live pages do, and nowhere else? Part of dynamics-check --require-operated.
 *
 * Usage: node tags-check.mjs --origin <our host> [--source <source site>] [--capture stardust/current/pages] [--auth-header … | --token-env SITE_TOKEN]
 *
 * For a site that keeps its design and moves to its own domain ("flow": "replica" in stardust/state.json, no stardust/martech-contract.json). What the live page loads, and how it ties that
 * to consent, comes from the capture (live-tags.mjs). Then our home page is opened under the customer's address: every file comes from our host, every other request gets an empty answer.
 * The browser has a second lock: it finds no host at all, so what no script of ours can catch (a beacon, a socket, a worker) reaches nobody either. No live page is opened.
 * PASS: the same ids as live, each once, in the live page's order; nothing before the visitor's yes where live waits for it, nothing after a no, and again for a visitor who comes back; nothing on our own host.
 * FAIL: an id missing or one more, a tag before the yes or after a no, a tag that loads although nobody can show that it waits for consent, a consent-check.js that always says no beside
 * tags that wait for it, code that calls a cookie service nothing loads.
 * Written and switched off is right where the capture can't show how consent holds: it passes, and it is the owner's first line.
 * Exit 0, 1 when it fails.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { arg, consentAnswer, goto, newContext, openBrowser, readJSON, resolveAuthHeader, vendorFor, vendors } from './lib.mjs';
import { deliveredCode } from './outside.mjs';
import { pagesIn } from './services.mjs';
import { hostsOf, idOf, plainOf, tagLines, tagsOf } from './live-tags.mjs';

/** A browser with these finds no host, not even this machine, and no proxy finds one for it. What Playwright answers itself still arrives. */
export const LOCK = ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'];
const NO = '^(no\\b.{0,20}|reject( all)?|decline( all)?|refuse( all)?|deny|disagree|(only|just) (necessary|essential|required).*|(strictly )?(necessary|essential|required)( cookies)? only|(accept|use|allow) (only )?(necessary|essential|required).*|continue without.*|(alle )?ablehnen|nur (notwendige|erforderliche|technisch).*|(tout )?refuser|continuer sans.*|rifiuta.*|rechazar.*|(alles )?weigeren|avvisa.*|afvis.*)$';
const nameOf = (v) => v.role.split(': ')[1]; const quiet = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** An answer with nothing in it, for everything that is not ours. */
function nothing(request) {
  const type = request.resourceType(); const origin = request.headers().origin; const headers = { 'access-control-allow-origin': origin || '*', ...(origin && { 'access-control-allow-credentials': 'true' }) };
  const [contentType, body] = { script: ['text/javascript', ''], document: ['text/html', '<!doctype html><title></title>'], stylesheet: ['text/css', ''], xhr: ['application/json', '{}'], fetch: ['application/json', '{}'] }[type] || [];
  return contentType ? { status: 200, headers, contentType, body } : { status: 204, headers };
}
/** A visitor of `as` whose files come from `origin` and who reaches nothing else. → { ctx, asked: [address of each script and frame asked elsewhere, in order] } */
export async function visitor(browser, { origin, as, authHeader = null, files = new Map() }) {
  const ctx = await newContext(browser, { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }); const asked = []; const own = new Set([as, ...hostsOf(as).map((h) => `https://${h}`)]);
  ctx.on('request', (q) => { const u = new URL(q.url()); if (/^http/.test(u.protocol) && !own.has(u.origin)) asked.push({ url: u.href, type: q.resourceType() }); }); // not in the route below: on our own address another guard (live-session keepIn) answers first
  const file = async (path) => {
    const r = await fetch(origin + path, { headers: authHeader ? { authorization: authHeader } : {} }); const headers = {}; for (const k of ['content-type', 'content-security-policy']) if (r.headers.has(k)) headers[k] = r.headers.get(k);
    return { status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) };
  };
  await ctx.route(() => true, async (route) => {
    const q = route.request(); const u = new URL(q.url()); if (!own.has(u.origin)) return route.fulfill(nothing(q)).catch(() => {});
    if (!['GET', 'HEAD'].includes(q.method())) return route.fulfill(nothing(q)).catch(() => {});
    const path = u.pathname + u.search; if (!files.has(path)) files.set(path, file(path)); try { return await route.fulfill(await files.get(path)); } catch { files.delete(path); return route.abort().catch(() => {}); }
  });
  return { ctx, asked };
}

/** The tags among the addresses asked for: [{ kind, vendor, id }], one for each request. Pure. */
export function tagsAsked(asked) {
  return asked.map((a) => ({ ...a, v: vendorFor(a.url) })).filter(({ v, type, url }) => v && type === 'script' && /^(tag manager|consent): /.test(v.role) && (!v.loaders || v.loaders.some((l) => new RegExp(l.match, 'i').test(url)))).map(({ v, url }) => ({ kind: v.role.startsWith('consent') ? 'consent' : 'container', vendor: nameOf(v), id: idOf(url) }));
}

const uncommented = (t) => t.replace(/\/\*[\s\S]*?\*\/|(^|[\s;{}])\/\/[^\n]*/g, '$1');
/** What the code alone shows: a question that can only be answered with no, and calls to a cookie service. → { deaf: sentence | null, calls: [{ vendor, global, file }] }. Pure. */
export function readCode(code) {
  const check = Object.entries(code).find(([f]) => /(^|\/)scripts\/consent-check\.js$/.test(f)); const fn = /function hasConsent\(\)\s*\{([\s\S]*?)\n\}/.exec(uncommented(check?.[1] || ''))?.[1]; const rows = vendors().filter((v) => v.globals);
  const deaf = !!fn && /return false;\s*$/.test(fn) && !/localStorage|cookie|martechConsent|dataset|querySelector|await/i.test(fn.replace(/URLSearchParams\([^)]*\)\.get\([^)]*\)/g, ''));
  const gated = uncommented(Object.entries(code).find(([f]) => /(^|\/)scripts\/consented\.js$/.test(f))?.[1] || '').trim(); const calls = [];
  for (const [file, text] of Object.entries(code)) { const t = uncommented(text); for (const v of rows) for (const g of v.globals) if (new RegExp(`\\b(window\\.${g}\\b|${g}\\s*(\\?\\.|\\.)\\s*\\w)`).test(t) && !new RegExp(`(class|function|const|let|var)\\s+${g}\\b`).test(t) && !calls.some((c) => c.vendor === nameOf(v) && c.file === file)) calls.push({ vendor: nameOf(v), global: g, file }); }
  return { deaf, gated: !!gated, calls };
}

/**
 * The verdict. live: tagsOf(). seen: { here, fresh, yes, back, no, noBack }: the tags each look asked for (null: that look was not made); `asks`: our page has a cookie question.
 * → { pass, detail, off, starts: [lines], notes: [lines], carries: [names of the cookie services that come with the page] }. Pure.
 */
export function judgeTags({ live, seen, code = {}, host = '', defaults = [], noButton = true, strict = false }) {
  const bad = []; const want = live.containers.map((c) => c.id); const ask = live.consent.filter((c) => c.by !== 'container'); const ids = (l) => (l || []).filter((x) => x.kind === 'container').map((x) => x.id); const name = (id) => { const c = live.containers.find((x) => x.id === id); return c ? `${c.vendor} ${id}` : id; };
  const looks = Object.entries(seen).filter(([, l]) => l); const all = looks.filter(([k]) => k !== 'here').flatMap(([, l]) => l); const text = Object.values(code).join('\n'); const written = (id) => text.includes(id.split('/').pop()); const read = readCode(code); const say = (l) => [...new Set(l)].join(', ');
  if (seen.here?.length) bad.push(`on our own address the page asks for ${say(seen.here.map((x) => `${x.vendor} ${x.id}`))}: tags load on the customer's domain only, each look of ours counts in the customer's figures`);
  const more = all.filter((x) => (x.kind === 'container' ? !want.includes(x.id) : !live.consent.some((c) => c.vendor === x.vendor))); if (more.length) bad.push(`${say(more.map((x) => `${x.vendor} ${x.id}`))} loads, and the live page itself does not load it`);
  const fresh = ids(seen.fresh); const twice = want.filter((id) => fresh.filter((x) => x === id).length > 1 || (seen.yes && ids(seen.yes).filter((x) => x === id).length > 1)); if (twice.length) bad.push(`${say(twice.map(name))} loads more than once on a page: every visit would count double`);
  const early = want.filter((id) => fresh.includes(id)); const later = want.filter((id) => ids(seen.yes).includes(id)); const waits = !early.length && want.length > 0 && later.length === want.length; const any = early.length || later.length; const off = want.length + ask.length > 0 && !any && !all.length; const shown = want.map(name);
  const lost = (list) => want.filter((id) => !list.includes(id)); let how = '';
  if (waits && live.how !== 'after-yes' && live.how !== 'unknown') bad.push(`${say(shown)} waits for an answer to our own cookie question, and on the live page it loads at once: ${live.why}`);
  else if (waits) {
    how = 'nothing before the visitor\'s yes, all of it after'; if (ids(seen.no).length || ids(seen.noBack).length) bad.push(`${say([...ids(seen.no), ...ids(seen.noBack)].map(name))} loads after the visitor's no`); if (seen.back && lost(ids(seen.back)).length) bad.push(`a visitor who said yes and comes back gets no ${say(lost(ids(seen.back)).map(name))}`);
    how += seen.no ? ', nothing after a no' : noButton ? '' : ' (no button for a no found by its words: not tried)';
  } else if (live.how === 'after-yes') bad.push(early.length ? `${say(early.map(name))} loads before the visitor's answer, and the live page waits for a yes` : later.length ? `after the visitor's yes ${say(lost(later).map(name))} does not load` : `${say(shown)} does not load on ${host}, not even after a yes${seen.yes ? '' : ': our page shows no cookie question that can be answered'}`);
  else if (live.how === 'unknown') {
    if (any) bad.push(`${say([...early, ...later].map(name))} loads on ${host} although nobody can show that it waits for the consent the live page asks for: ${live.why}. Let it wait for our own cookie question, or switch it off`);
    else if (want.some((id) => !written(id)) || !(want.length || ask.length)) bad.push(`${say(want.filter((id) => !written(id)).map(name))} is nowhere in the code: write it, switched off (live-tags.mjs --write)`);
  } else if (live.how !== 'nothing') {
    const have = (seen.fresh || []).filter((x) => x.kind === 'consent').map((x) => x.vendor); const none = [...ask.filter((c) => !have.includes(c.vendor)).map((c) => c.vendor), ...lost(early).map(name)];
    if (none.length) bad.push(`${say(none)} does not load on ${host}${text && want.some(written) ? ', though the code names it' : ''}. On the live page it loads at once: ${live.why}`);
    else if (ask.length && want.length) { const first = seen.fresh[0]?.kind; if (first !== live.first) bad.push(`the ${first === 'container' ? 'container loads before the cookie service' : 'cookie service loads before the container'}, on the live page it is the other way round`); }
    const same = (x) => JSON.stringify(Object.entries(typeof x === 'string' ? plainOf(x) : x).sort()); if (!none.length && live.setsDefault?.some((d) => !defaults.some((x) => same(x) === same(d)))) bad.push(`the live page tells the container before it starts what holds without an answer (${live.setsDefault.join(', ')}), ours ${defaults.length ? 'says something else' : 'does not'}`);
    how = `at once, as on the live page (${live.why})`;
  }
  const serves = (v) => all.some((x) => x.vendor === v) || (early.length > 0 && live.consent.some((c) => c.vendor === v && c.by === 'container')); const dead = read.calls.filter((c) => !serves(c.vendor)); const lacking = live.consent.filter((c) => c.by !== 'container' && !c.self).map((c) => c.vendor); const waitsForOwner = off && live.how === 'unknown' && !bad.length;
  if (read.deaf && (live.how !== 'nothing' || read.gated)) bad.push(`scripts/consent-check.js always says no, so nothing in scripts/consented.js can ever run on ${host}. Let it ask our real cookie question, or take both files and their import out`);
  if (dead.length && !waitsForOwner) bad.push(...dead.map((c) => `${c.file} calls ${c.global} of ${c.vendor}, and nothing loads that service: whatever hangs on it does nothing`));
  const notes = []; if (waitsForOwner && dead.length) notes.push(`until it is switched on, ${say(dead.map((c) => `what calls ${c.vendor} in ${c.file}`))} does nothing`);
  if (waitsForOwner && lacking.length) notes.unshift(`${say(lacking)} is not in that file: only the live page's own code holds its settings. Until it asks its question on the new pages, the switch stays off`);
  if (live.how === 'no-question' && !bad.length) notes.unshift('no question about cookies was seen. The capture looked from one place only: the live site may ask visitors from other countries. Is that so, the question has to be here too before the move');
  if (live.unseen) notes.push(`the live page has a cookie question, and ${live.unseen}: tags that load only after a yes are not known, and not here. Look at the live site once`);
  if (live.direct?.length) notes.push(`the live page itself also loads ${live.direct.join(', ')}. Not carried over: put it into the tag manager, or say that it stays out`);
  if (live.data?.length && want.length) notes.push(`the live page tells the container ${live.data.join(', ')}. The new pages do not: a tag that uses one is to be looked at in the container`);
  if (!waitsForOwner && !bad.length && want.length && strict && live.containers.some((c) => c.boot === 'gtm')) notes.push('the new pages forbid code made from text (the security rule in head.html, without \'unsafe-eval\'). A Custom JavaScript variable of the container stays undefined there, tags that use one are to be looked at in the container. Allowing it is the owner\'s decision');
  const starts = tagLines(live); const detail = bad.length ? bad.join(' | ') : live.how === 'nothing' ? 'the live page loads no tag manager and no cookie service, ours neither' : waitsForOwner ? `written and switched off: ${starts.join('; ')}. ${live.why[0].toUpperCase()}${live.why.slice(1)}` : `on ${host}: ${starts.join('; ')}. It loads ${how}; on our own address nothing`;
  return { pass: !bad.length, detail, off: waitsForOwner, starts, notes, carries: bad.length || waitsForOwner ? [] : live.consent.map((c) => c.vendor) };
}

/** What the owner reads. The switched-off one is the first line of all. Pure. */
export function ownerTags(row, host) {
  if (!row?.pass) return []; if (!row.starts?.length) return (row.notes || []).map((n) => n[0].toUpperCase() + n.slice(1)); const list = row.starts.join('; ');
  return [row.off ? `**The site's tags are written and switched OFF**: ${list}. ${row.why[0].toUpperCase()}${row.why.slice(1)}, so nobody could show that they wait for the visitor's consent. Before ${host} points to the new site, make sure that the live site's cookie question is there and that they wait for it as they do today, then set \`ON = true\` in scripts/martech.js: until then no visit is counted` : `**These start by themselves on ${host}**, as they do today, and on no test address: ${list}`, ...(row.notes || []).map((n) => n[0].toUpperCase() + n.slice(1))];
}

/** Opens our home page as a visitor of the customer's address. → the row for dynamics-check, or null where the live page has no tags and nothing of ours is wrong. */
export async function checkTags({ origin, source, capture = 'stardust/current/pages', authHeader = null, headed = false, path = '/', wait = 7000, live = tagsOf(pagesIn(capture)), code = deliveredCode() }) {
  const as = new URL(source).origin; const host = new URL(source).hostname; const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: !headed, args: LOCK } }); const files = new Map(); let defaults = []; let noButton = true; const want = live.containers.length;
  const row = (r) => ({ feature: 'tags of the live site', class: 'T', type: 'tags', thirdParty: '', ms: 0, why: live.why, host, ...r });
  try {
    const visit = async (at) => { const v = await visitor(browser, { origin, as: at, authHeader, files }); const page = await v.ctx.newPage(); let from = 0; const look = async (ms = wait) => { await quiet(ms); const l = tagsAsked(v.asked.slice(from)); from = v.asked.length; return l; }; const open = async () => { from = v.asked.length; const r = await goto(page, at + path, { waitUntil: 'load', timeout: 60000 }); if (!r?.ok()) throw new Error(`${path} answers ${r?.status()}`); return look(); }; return { ...v, page, look, open }; };
    const here = (async () => { const v = await visit(new URL(origin).origin); const l = await v.open(); await v.ctx.close(); return l; })();
    const first = (async () => {
      const v = await visit(as); const fresh = await v.open(); defaults = await v.page.evaluate((name) => { const l = window[name] || []; const at = l.findIndex((x) => x.event === 'gtm.js'); return JSON.parse(JSON.stringify((at < 0 ? l : l.slice(0, at)).filter((x) => x[0] === 'consent' && x[1] === 'default').map((x) => x[2] || {}))); }, live.layer).catch(() => []); let yes = null; let back = null;
      if (fresh.length || !want) { await v.ctx.close(); return { fresh, yes, back }; }
      if (await consentAnswer(v.page)) { yes = await v.look(3000); if (yes.length) back = await v.open(); } await v.ctx.close(); return { fresh, yes, back };
    })();
    const [h, f] = await Promise.all([here, first]); let no = null; let noBack = null;
    if (f.yes?.length) {
      const v = await visit(as); await v.open(); const button = await v.page.evaluateHandle((re) => [...document.querySelectorAll('button, a, [role=button], input[type=button], input[type=submit]')].find((e) => new RegExp(re, 'i').test((e.innerText || e.value || '').replace(/\s+/g, ' ').trim()) && e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) || null, NO); const at = button.asElement();
      if (at) { await at.click({ timeout: 3000 }).catch(() => { noButton = false; }); no = await v.look(3000); noBack = await v.open(); } else noButton = false; await v.ctx.close();
    }
    const strict = /script-src/i.test(code['head.html'] || '') && !/unsafe-eval/i.test(code['head.html']); const r = judgeTags({ live, seen: { here: h, ...f, no, noBack }, code, host, defaults, noButton, strict });
    return live.how === 'nothing' && r.pass && !r.notes.length ? null : row(r);
  } catch (e) { return row({ pass: false, detail: `our page could not be opened as ${host}: ${String(e.message).split('\n')[0]}` }); } finally { await browser.close().catch(() => {}); }
}

const real = (f) => { try { return realpathSync(f); } catch { return f; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\n\/\*\*[\s\S]*?\*\//)[0].replace(/^\n\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim());
  else {
    const origin = (arg('origin') || '').replace(/\/$/, ''); const source = arg('source') || (existsSync('stardust/state.json') ? readJSON('stardust/state.json').site?.originUrl : null); if (!origin || !source) { console.error('usage: tags-check.mjs --origin <our host> [--source <source site>]'); process.exit(2); }
    const r = await checkTags({ origin, source, capture: arg('capture', 'stardust/current/pages'), authHeader: resolveAuthHeader() }); console.log(r ? `${r.pass ? (r.off ? 'PASS, for the owner' : 'PASS') : 'FAIL'} — ${r.detail}` : 'PASS — no tag manager and no cookie service on the live page, none here'); if (r) for (const l of ownerTags(r, r.host)) console.log(`for the owner — ${l}`); process.exitCode = r && !r.pass ? 1 : 0;
  }
}
