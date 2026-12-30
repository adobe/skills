/* eslint-disable no-await-in-loop, no-restricted-syntax, max-len, object-curly-newline */
/**
 * outside.mjs — what our pages load from other addresses, and whether it answers there (dynamics-check --require-operated).
 *
 * Recorded in the browser's own network log, blocked requests included: every script, data request, WebSocket and frame of another
 * host, and everything of any kind from the source's own address. Third-party pictures, fonts and style sheets are left out, so is what
 * a foreign frame loads inside itself. Not seen: what a web worker asks for, and a window a click opens.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathPattern, openBrowser, newContext, attachOriginAuth, uncounted, goto } from './lib.mjs';
import { errorAnswer, idsIn } from './service-link.mjs';

const KINDS = ['Script', 'XHR', 'Fetch', 'EventSource', 'WebSocket', 'Frame'];
/** The platform's own measuring script: it comes on some page views only. */
const PLATFORM = ['rum.hlx.page', 'ot.aem.live'];
const OUTSIDE = ['embedded', 'data'];
/** Small answers are read for an error in them (service-link.mjs errorAnswer). */
const ERROR_MAX = 20000;
const scrollThrough = (page) => page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight && y < 60000; y += 700) { window.scrollTo(0, y); await new Promise((k) => { setTimeout(k, 60); }); } });
const urlOf = (u) => { try { return new URL(u); } catch { return null; } };
const bare = (h) => String(h || '').replace(/^www\./, '');
/** The source's own address, with and without www. Another subdomain of the customer is another host. */
export const isOld = (host, source) => !!source && bare(host) === bare(source);

/** Why a request failed. refused: the service answered and does not serve this address, as far as the browser can tell. failed: anything else. Pure. */
export function causeOf({ status = 0, cors = '', allows = '', blocked = '', error = '' }) {
  if (blocked === 'csp') return { state: 'failed', why: 'blocked by our own security rules (CSP)' };
  if ([401, 403].includes(status)) return { state: 'refused', why: `answers ${status}` };
  if (status >= 400) return { state: 'failed', why: `answers ${status}` };
  if (/^(Preflight)?(MissingAllowOriginHeader|AllowOriginMismatch)$/.test(cors)) return { state: 'refused', why: allows ? `allows only ${allows}` : 'does not allow our address (CORS)', allows };
  if (/^corp-not-same/.test(blocked) || error === 'net::ERR_BLOCKED_BY_RESPONSE') return { state: 'refused', why: 'does not allow our address to embed it' };
  return { state: 'failed', why: cors ? `CORS: ${cors}` : blocked ? `blocked: ${blocked}` : error || 'no answer' };
}

/** File stores that give the permission only to a request that names an origin. */
const ON_REQUEST = /^AmazonS3$/i;
/**
 * May an answer our page was allowed to read be refused to a visitor elsewhere? A shared cache may keep it (`cached`), and the permission may not be the
 * same for everyone (`sign`): then a cache in another place can hold a copy without it, or one for another address. headers: of the answer. → the sign,
 * or null. Not seen: a service that gives `*` on request only and shows none of these signs. Never tested by asking without an origin: a cache that has
 * no copy yet would keep that answer, and refuse the customer's own visitors. Pure.
 */
export function mayDiffer(headers = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])); const allows = (h['access-control-allow-origin'] || '').trim(); const rule = h['cache-control'] || ''; const vary = h.vary || '';
  const cached = !/no-store|private/i.test(rule) && vary.trim() !== '*' && (/\bpublic\b|s-maxage=[1-9]/i.test(rule) || 'age' in h || /hit|miss/i.test(h['x-cache'] || '') || /^(hit|miss|expired|stale|updating|revalidated)$/i.test(h['cf-cache-status'] || ''));
  if (!allows || !cached) return null;
  if (allows !== '*') return `a cache may keep it, and it allows only ${allows}`;
  if (/(^|,)\s*origin\s*(,|$)/i.test(vary)) return 'a cache may keep it, and its permission depends on who asks (Vary: Origin)';
  return ON_REQUEST.test((h.server || '').trim()) ? `a cache may keep it, and ${h.server.trim()} gives the permission only to a request that names an origin` : null;
}

/** dropped: the page itself gave the request up, or was closed first. */
const outcome = (e, status, allows) => (!e || (e.canceled && !e.blocked && !e.cors) ? { state: 'dropped' } : e.failed || status >= 400 ? causeOf({ ...e, status, allows }) : { state: 'ok' });

/** Records what the pages of `ctx` ask of other hosts, from now on. ours: our hosts; source: the source's host. → take(): what was asked since the last time, [{ host, address, type, page, state, why, allows }]; read it when the pages are closed. */
export async function watchOutside(ctx, { ours, source = null }) {
  let seen = []; const make = ctx.newPage.bind(ctx); const own = new Set(ours);
  ctx.newPage = async () => {
    const page = await make(); const cdp = await ctx.newCDPSession(page); const frames = new Map(); const asked = new Map(); const early = new Map();
    const mine = (id) => { const f = frames.get(id); if (!f) return false; return f.host ? own.has(f.host) : !f.parent || mine(f.parent); };
    const add = (id, f) => frames.set(id, { ...frames.get(id), ...f });
    const end = (id, r) => { const q = asked.get(id); if (q && !q.end) q.end = r; }; // its answer's headers can come later than its end
    cdp.on('Page.frameAttached', (e) => add(e.frameId, { parent: e.parentFrameId }));
    cdp.on('Page.frameNavigated', ({ frame: f }) => add(f.id, { parent: f.parentId, host: (urlOf(f.url) || {}).host || '' }));
    const ask = (id, url, type, frameId, method = 'GET') => {
      const u = urlOf(url); asked.delete(id); if (!u || !/^(https?|wss?):$/.test(u.protocol) || type === 'Document' || !mine(frameId)) return;
      if (own.has(u.host) || PLATFORM.includes(u.host) || !(KINDS.includes(type) || isOld(u.host, source))) return;
      const q = { host: u.host, address: `${u.origin}${u.pathname}`, url: u.href, type, page: (urlOf(page.url()) || {}).pathname || '', needs: () => method === 'GET' && named.has(id) }; asked.set(id, q); seen.push(q); if (early.has(id)) { headers(q, early.get(id)); early.delete(id); }
    };
    cdp.on('Network.requestWillBeSent', (e) => { if (e.redirectResponse) end(e.requestId, {}); ask(e.requestId, e.request.url, e.type, e.frameId, e.request.method); });
    cdp.on('Network.responseReceived', (e) => { const q = asked.get(e.requestId); if (q) { q.status = e.response.status; if (q.type === 'EventSource') end(e.requestId, {}); } }); // an event stream has no end
    // the headers of an answer come on their own, before the request is named or after its end: without them a refusal has no name
    const headers = (q, e) => { q.status = e.statusCode; q.allows = Object.entries(e.headers).find(([n]) => n.toLowerCase() === 'access-control-allow-origin')?.[1] || ''; q.differs = mayDiffer(e.headers); };
    // only a request that names an origin needs the permission (data, module scripts): that too comes on its own, before the request is named or after
    const named = new Set(); cdp.on('Network.requestWillBeSentExtraInfo', (e) => { if (Object.keys(e.headers).some((n) => n.toLowerCase() === 'origin')) named.add(e.requestId); });
    cdp.on('Network.responseReceivedExtraInfo', (e) => { const q = asked.get(e.requestId); if (q) headers(q, e); else early.set(e.requestId, e); });
    const close = page.close.bind(page); page.close = async (o) => { for (let i = 0; i < 20 && [...asked.values()].some((q) => q.reading || (q.end?.cors && q.allows === undefined)); i += 1) await new Promise((k) => { setTimeout(k, 50); }); return close(o); };
    cdp.on('Network.loadingFinished', (e) => {
      end(e.requestId, {}); const q = asked.get(e.requestId); if (!q || q.status !== 200 || !['XHR', 'Fetch', 'Script'].includes(q.type) || e.encodedDataLength > ERROR_MAX) return; // a refusal can come as a good answer
      q.reading = true; cdp.send('Network.getResponseBody', { requestId: e.requestId }).then((b) => { q.said = b.base64Encoded ? null : errorAnswer(b.body); }).catch(() => {}).finally(() => { q.reading = false; });
    });
    cdp.on('Network.loadingFailed', (e) => end(e.requestId, { failed: true, canceled: e.canceled, cors: e.corsErrorStatus?.corsError || '', blocked: e.blockedReason || '', error: e.errorText }));
    cdp.on('Network.webSocketCreated', (e) => ask(e.requestId, e.url, 'WebSocket', [...frames.keys()][0]));
    cdp.on('Network.webSocketHandshakeResponseReceived', (e) => { const q = asked.get(e.requestId); if (q) q.status = e.response.status; end(e.requestId, { failed: e.response.status !== 101 }); });
    cdp.on('Network.webSocketFrameError', (e) => end(e.requestId, { failed: true, error: e.errorMessage }));
    // a frame's document can move to another process, out of this log: Playwright follows it
    const inPage = (q) => { try { return q.isNavigationRequest() && !!q.frame().parentFrame() && mine([...frames.keys()][0]) && !q.frame().parentFrame().parentFrame(); } catch { return false; } };
    page.on('request', (q) => { if (inPage(q)) ask(q, q.url(), 'Frame', [...frames.keys()][0]); });
    page.on('response', (a) => { const q = asked.get(a.request()); if (q) { q.status = a.status(); end(a.request(), {}); } });
    page.on('requestfailed', (q) => { const f = asked.get(q); const error = q.failure()?.errorText || ''; if (f) f.end = { failed: true, canceled: error === 'net::ERR_ABORTED', error }; });
    // what our own security rules stop is never asked: the page itself says so
    await page.exposeBinding('stardustBlocked', ({ frame }, u, rule) => { const id = `rule ${asked.size} ${u}`; const type = /^script/.test(rule) ? 'Script' : /^(frame|child)/.test(rule) ? 'Frame' : /^connect/.test(rule) ? 'Fetch' : 'Other'; if (frame === page.mainFrame()) { ask(id, u, type, [...frames.keys()][0]); end(id, { failed: true, blocked: 'csp' }); } });
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => { if (e.disposition === 'enforce') window.stardustBlocked(e.blockedURI, e.effectiveDirective); }));
    await cdp.send('Page.enable'); await cdp.send('Network.enable');
    const walk = ({ frame: f, childFrames = [] }) => { add(f.id, { parent: f.parentId, host: '' }); childFrames.forEach(walk); }; walk((await cdp.send('Page.getFrameTree')).frameTree);
    return page;
  };
  return () => { const l = seen; seen = []; return l.map(({ end: e, status = 0, allows = '', needs, differs, reading, said, ...q }) => ({ ...q, allows, ...(differs && needs() && { differs }), ...(said && { said }), ...outcome(e, status, allows) })); };
}

/**
 * An answer of only an error (service-link.mjs errorAnswer) is a refusal of our address when the source's page is given the content: the same address, or
 * one with the same id. Its page is loaded once for that. list: what our pages asked for, changed in place; sourceOf(path) = the source's page. → the function that does it
 */
export function errorsProved({ sourceOf, headed = false, turn = (fn) => fn() }) {
  const looks = new Map();
  const look = async (browser, path) => {
    const url = sourceOf(path); if (!url) return []; const ctx = await newContext(browser, { viewport: { width: 1440, height: 900 } });
    try {
      const take = await watchOutside(ctx, { ours: [new URL(url).host] }); const page = await ctx.newPage(); await goto(page, url, { waitUntil: 'load', timeout: 60000 }); await scrollThrough(page); await page.waitForTimeout(4000); await page.close(); return take();
    } catch { return []; } finally { await ctx.close().catch(() => {}); }
  };
  return async (list) => {
    const said = list.filter((y) => y.said && y.state === 'ok'); const open = [...new Set(said.map((x) => x.page))].filter((p) => !looks.has(p));
    if (open.length) await turn(async () => { const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: !headed } }); try { for (const p of open) looks.set(p, await look(browser, p)); } finally { await browser.close().catch(() => {}); } });
    for (const x of said) {
      const ids = idsIn(x.url);
      const there = looks.get(x.page).filter((y) => y.host === x.host && (y.address === x.address || idsIn(y.url).some((i) => ids.includes(i)))); const good = there.some((y) => y.state === 'ok' && !y.said);
      if (good) Object.assign(x, { state: 'refused', proved: true, why: `answers 200 with only an error, ${x.said}, and gives the source's page the content` }); else x.note = `answers only ${x.said}, ${there.length ? 'to the source\'s page too' : 'and nobody knows whether the source\'s page is given more'}`;
    }
  };
}

/** In the page: the addresses its elements name, loaded or not (a lazy picture, one for another width). Links to other pages are none. */
export function namedInPage() {
  const all = (s) => [...document.querySelectorAll(s)]; const set = (v) => (v || '').split(/,\s+/).map((x) => x.trim().split(/\s+/)[0]);
  return [...all('[src]').map((e) => e.getAttribute('src')), ...all('[srcset]').flatMap((e) => set(e.getAttribute('srcset'))), ...all('[poster]').map((e) => e.getAttribute('poster')),
    ...all('link[href]').filter((e) => /stylesheet|icon|preload/.test(e.rel)).map((e) => e.getAttribute('href')), ...all('object[data]').map((e) => e.getAttribute('data')),
    ...[...document.styleSheets].flatMap((s) => { try { return [...s.cssRules].flatMap((r) => [...r.cssText.matchAll(/url\("([^"]+)"\)/g)].map((m) => new URL(m[1], s.href || document.baseURI).href)); } catch { return []; } })]
    .filter(Boolean).map((u) => { try { return new URL(u, document.baseURI).href; } catch { return ''; } }).filter((u) => /^http/.test(u));
}

/** Did the source page get an answer from this address, or does it name it? From the capture (`current/pages`): the data addresses that answered, and the saved pages. */
export function sourceUses(dir) {
  const files = existsSync(dir) ? readdirSync(dir) : []; const data = new Set(); let html = null;
  for (const f of files.filter((x) => x.endsWith('.json'))) { try { for (const e of JSON.parse(readFileSync(join(dir, f), 'utf8')).dynamic?.endpoints || []) if (e.status >= 200 && e.status < 400) data.add(e.host + e.path); } catch { /* not a page */ } }
  return (address) => {
    const u = new URL(address); if (data.has(u.host + pathPattern(u.pathname))) return true;
    html = html || files.filter((x) => x.endsWith('.html')).map((f) => readFileSync(join(dir, f), 'utf8'));
    return u.pathname !== '/' && html.some((t) => t.includes(u.host + u.pathname));
  };
}

/** Containers bring the other services along: a page with Google Tag Manager names no analytics host. */
const CONTAINER = /googletagmanager\.com\/gtm|\bGTM-[A-Z0-9]{4,}\b|assets\.adobedtm\.com|tiqcdn\.com|ensighten\.com|tagcommander\.com/;
/** Where a measuring host is built in, though no page asks for it here: → (host) => 'it stands in scripts/x.js', 'it comes with the tag container in …', or null. files: { path: text }; contract: hosts of the project's martech contract. Comments do not count. Pure. */
export function measuringInCode(files, contract = []) {
  const code = Object.entries(files).map(([f, t]) => [f, t.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, ' ')]);
  return (host) => {
    const own = code.find(([, t]) => t.includes(host)); if (own) return `it stands in ${own[0]}`; if (contract.some((h) => host === h || host.endsWith(`.${h}`))) return 'it stands in stardust/martech-contract.json';
    const box = code.find(([, t]) => CONTAINER.test(t)); return box && !CONTAINER.test(`${host}/gtm`) ? `it comes with the tag container in ${box[0]}` : /googletagmanager\.com$/.test(host) && box && /\bGTM-[A-Z0-9]{4,}\b/.test(box[1]) ? `its container id stands in ${box[0]}` : null;
  };
}
/** The code a visitor gets: → { path: text }. */
export function deliveredCode(roots = ['scripts', 'blocks', 'head.html']) {
  const out = {}; const add = (f) => { if (!existsSync(f)) return; if (statSync(f).isDirectory()) readdirSync(f).sort().forEach((x) => add(join(f, x))); else if (/\.(m?js|html|json)$/.test(f)) out[f] = readFileSync(f, 'utf8'); }; roots.forEach(add); return out;
}

const short = (l, n = 4) => `${[...new Set(l)].slice(0, n).join(', ')}${new Set(l).size > n ? ` and ${new Set(l).size - n} more` : ''}`;
/**
 * A refusal nobody but the owner can lift: the service names the source as the address it allows, or the source's page uses this same address. A 401 or 403
 * to a request of our own code can be a key we do not send: that is not certain, so it counts only for a feature that runs their code.
 */
export const byOwner = (x, kind, { source, uses }) => x.state === 'refused' && (x.proved || isOld((urlOf(x.allows) || {}).host, source) || (uses(x.address) && (kind === 'embedded' || !/^answers/.test(x.why))));

/**
 * The verdict. seen: what the pages asked for, each with `where` (preview | live), `round` and `feature` (null: the look at every page). tried: the rounds made, ['preview 1', …].
 * measuring: of the named hosts, those that only measure: our tools keep every request to them in the browser (live-session keepIn), so a page that asks is the proof. On a test
 * address none has to, but then it must be built: inCode(host) = where it stands in what is delivered (measuringInCode), or null.
 * → rows [{ feature, type, pass, owner, detail }]. owner: the run cannot repair it, the owner has to allow our address. Pure.
 */
export function judgeOutside({ seen, features, known = [], measuring = [], inCode = () => null, source = null, tried = [], uses = () => false }) {
  const rows = []; const at = (l) => short(l.map((x) => x.page)); const named = new Set([...known, ...features.flatMap((f) => (f.outside || []).map((o) => o.host))]);
  const old = seen.filter((x) => isOld(x.host, source));
  if (old.length) rows.push({ feature: 'other hosts', type: 'old-address', pass: false, detail: `loaded from the site's old address, gone when the domain moves: ${short(old.map((x) => `${x.address} on ${x.page}`), 6)}` });
  const loose = seen.filter((x) => !isOld(x.host, source) && ![...named].some((h) => h === x.host || (known.includes(h) && x.host.endsWith(`.${h}`))));
  for (const host of new Set(loose.map((x) => x.host))) { const l = loose.filter((x) => x.host === host); rows.push({ feature: 'other hosts', type: 'not-named', pass: false, detail: `${host} is loaded on ${at(l)} (${short(l.map((x) => x.type.toLowerCase()))}) and no feature in parity.json names it in \`outside\`` }); }
  for (const f of features) {
    for (const o of f.outside || []) {
      const row = (pass, detail, owner = false, refusals = []) => rows.push({ feature: f.feature, id: f.id, class: f.class, status: f.status, type: 'outside', host: o.host, kind: o.kind, pass, owner, allow: o.owner, detail, ...(owner && { refused: [...new Map(refusals.map((x) => [`${x.page} ${x.address}`, { page: x.page, address: x.address }])).values()] }) });
      if (!o.host || !OUTSIDE.includes(o.kind) || !o.owner) { row(false, `outside needs { host, kind: "embedded" | "data", owner: what the owner has to allow }: ${JSON.stringify(o)}`); continue; }
      const l = seen.filter((x) => x.host === o.host && (!x.feature || x.feature === f.id)); const real = l.filter((x) => !x.made && x.state !== 'dropped');
      const what = o.kind === 'embedded' ? `embedded from ${o.host}` : `data from ${o.host}`;
      const refused = real.filter((x) => byOwner(x, o.kind, { source, uses })); const bad = real.filter((x) => x.state !== 'ok' && !refused.includes(x));
      const say = (y) => short(y.map((x) => `${x.address} ${x.why}${x.state === 'refused' && !refused.includes(x) ? ', which can be our mistake: the source is not recorded to use this address the same way' : ''} (${x.where})`), 3);
      if (measuring.includes(o.host)) {
        const built = l.length ? null : inCode(o.host);
        if (l.length) row(true, `${o.host} only measures: asked for on ${at(l)}, and no request left this browser. On a test address it has to stay off. Whether it counts is seen on the customer's own domain`);
        else if (built) row(true, `${o.host} only measures: ${built}, and no page asks for it on a test address, as it should be. It waits for the customer's own domain, whether it counts is seen there`);
        else row(false, `${o.host}: named, but neither a page nor the code asks for it`);
      } else if (!l.length) row(false, `${what}: named, but no page asks for it`);
      else if (bad.length) row(false, `${what}: ${say(bad)}`);
      else if (!real.length && l.some((x) => !x.made)) row(false, `${what}: asked, but the page was closed or gave up before an answer came (${short(l.map((x) => x.address), 3)})`);
      else if (!real.length) row(true, `${what}: only a form's send, caught by this check. The service was not tried`);
      else if (!tried.some((t) => t.startsWith('live'))) row(false, `${what}: not tried on the published host (--live)`);
      else if (refused.length) row(false, `${what}, does not load from the new address: refused in ${new Set(refused.map((x) => `${x.where} ${x.round}`)).size} of ${tried.length} rounds. ${say(refused)}`, true, refused);
      else {
        const apart = [...new Map(real.filter((x) => x.differs).map((x) => [x.address, `${x.address}: ${x.differs}`])).values()]; const all = `${what}: every request answered (${real.length}, in ${tried.length} rounds: ${tried.join(', ')})`;
        const odd = short(real.filter((x) => x.note).map((x) => `${x.address} ${x.note}`), 3);
        row(true, odd ? `${all}. LOOK: ${odd}` : apart.length ? `${all}, but it depends on the place: some visitors may see it empty until the owner sends the permission with every answer. ${short(apart, 3)}` : all); if (apart.length) rows.at(-1).place = true;
      }
    }
  }
  return rows;
}

/**
 * A widget whose service does not give its data: does the page show a link to the service instead? One load of each page with such a widget, with the
 * service's data refused in this browser; its script still loads. seen: what the pages asked for (watchOutside). → rows, `repair` = no link: ours, but no
 * failure. A frame (a film player) is left out: its page cannot see into it.
 */
export async function withoutData({ origin, features, seen, authHeader = null, headed = false, wait = 12000 }) {
  const due = features.flatMap((f) => (f.outside || []).filter((o) => o.kind === 'embedded').map((o) => { const l = seen.filter((x) => x.host === o.host && (!x.feature || x.feature === f.id)); const hosts = (f.outside || []).map((x) => x.host); return { f, o, hosts, at: l.find((x) => x.type === 'Script' && seen.some((y) => y.page === x.page && hosts.includes(y.host) && ['XHR', 'Fetch'].includes(y.type))) }; })).filter((x) => x.at);
  if (!due.length) return []; const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: !headed } }); const rows = [];
  try {
    for (const { f, o, hosts, at } of due) {
      const ctx = await newContext(browser, { viewport: { width: 1440, height: 900 } }); let refused = 0; let link = null; let why = ''; await attachOriginAuth(ctx, origin, authHeader); await uncounted(ctx, origin);
      await ctx.route((u) => hosts.includes(u.host), (r) => { if (!['xhr', 'fetch'].includes(r.request().resourceType())) return r.fallback(); refused += 1; return r.abort('accessdenied'); });
      try {
        const page = await ctx.newPage(); await goto(page, origin + at.page, { waitUntil: 'load', timeout: 60000 });
        for (const end = Date.now() + wait; !link && Date.now() < end;) {
          await page.evaluate(() => { const y = window.scrollY + 700; window.scrollTo(0, y > document.documentElement.scrollHeight - window.innerHeight + 699 ? 0 : y); }); await new Promise((k) => { setTimeout(k, 250); }); // some widgets start when they are seen
          link = await page.evaluate((host) => [...document.querySelectorAll('main a[href]')].filter((a) => a.host === host && a.textContent.trim() && a.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && a.getBoundingClientRect().height > 0).map((a) => a.textContent.trim().replace(/\s+/g, ' ').slice(0, 80))[0] || null, o.host);
        }
      } catch (e) { why = String(e.message).split('\n')[0].slice(0, 100); } finally { await ctx.close().catch(() => {}); }
      const said = why ? `could not be tried: ${why}` : link ? `when ${o.host} does not give its data, the page shows a link to it: "${link}"` : `when ${o.host} does not give its data, ${at.page} shows no link to it within ${wait / 1000} s`;
      if (why || link || refused) rows.push({ feature: f.feature, id: f.id, class: f.class, status: f.status, type: 'link-without-data', host: o.host, pass: true, detail: said, ...(!link && { repair: true }) });
    }
  } finally { await browser.close().catch(() => {}); }
  return rows;
}

/** In a frame: a form a visitor can fill in? → { fields, button } of what is seen there. */
function formInFrame() {
  const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; const all = (s) => [...document.querySelectorAll(s)].filter(seen);
  return { fields: all('input:not([type=hidden],[type=submit],[type=button],[type=reset],[type=image],[type=range],[type=search]),textarea,select,[contenteditable=true],[role=textbox],[role=radiogroup]').length, button: all('button,input[type=submit],input[type=image],[role=button]').length };
}
/**
 * A form that stands in another company's frame: our page only shows it, and what is sent goes to the owner's own form at that company. We see that its fields and its
 * button are there, we fill in and send nothing, so every run says the same of it: one person sends it once. seen = lookAtPages().forms. → rows, passed. Pure.
 */
export function formsOfOthers(features, seen) {
  return features.filter((f) => !(f.checks || []).some((c) => ['video-plays', 'form-flow'].includes(c.type))).flatMap((f) => {
    const l = seen.filter((x) => (f.outside || []).some((o) => o.kind === 'embedded' && (x.host === o.host || x.host.endsWith(`.${o.host}`)))); if (!l.length) return []; const [one] = l; const on = [...new Set(l.map((x) => x.page))];
    return [{ feature: f.feature, id: f.id, class: f.class, status: f.status, type: 'foreign-form', host: one.host, pass: true, sendOnce: one.page, detail: `the form on ${short(on)} is ${one.host}'s own page in a frame: its ${one.fields} field(s) and its button are there, nobody has filled it in or sent it. One person sends it once, and the owner looks whether it arrives` }];
  });
}
/** Every page once, scrolled to its end: what it asks of other hosts, and what of the source's address it names. keep: pages whose document is wanted. → { seen, closed: ['/path (404)', …], documents: Map path → html, forms: [{ page, host, fields, button }] = forms in the frames of others } */
export async function lookAtPages({ origin, paths, authHeader = null, ours, source = null, headed = false, keep = [] }) {
  const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: !headed } }); const seen = []; const documents = new Map(); const closed = []; const forms = []; const queue = [...paths];
  try {
    await Promise.all(Array.from({ length: 3 }, async () => {
      const ctx = await newContext(browser, { viewport: { width: 1440, height: 900 } }); await attachOriginAuth(ctx, origin, authHeader); await uncounted(ctx, origin); const take = await watchOutside(ctx, { ours, source });
      while (queue.length) {
        const path = queue.shift(); const page = await ctx.newPage(); let named = [];
        try {
          const r = await goto(page, origin + path, { waitUntil: 'load', timeout: 60000 }); if (!r || !r.ok()) closed.push(`${path} (${r ? r.status() : 'no answer'})`); else if (keep.includes(path)) documents.set(path, await r.text());
          await scrollThrough(page);
          await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); named = await page.evaluate(namedInPage);
          for (const f of page.frames().slice(1)) { const u = urlOf(f.url()); if (!u || !u.host || ours.includes(u.host)) continue; const at = await Promise.race([f.evaluate(formInFrame).catch(() => null), page.waitForTimeout(3000).then(() => null, () => null)]); if (at?.fields && at.button) forms.push({ page: path, host: u.host, ...at }); }
        } catch (e) { closed.push(`${path} (${String(e.message).split('\n')[0].slice(0, 80)})`); }
        await page.close(); seen.push(...take(), ...named.map(urlOf).filter((u) => u && isOld(u.host, source)).map((u) => ({ host: u.host, address: `${u.origin}${u.pathname}`, type: 'named', page: path, state: 'ok' })));
      }
    }));
  } finally { await browser.close().catch(() => {}); }
  return { seen, closed, documents, forms };
}
