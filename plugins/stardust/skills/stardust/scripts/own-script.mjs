/* eslint-disable no-restricted-syntax, max-len, object-curly-newline */
/**
 * skills/stardust/scripts/own-script.mjs — what a script that a run wrote itself may do to the live site. browser.mjs hands every Playwright it loads to it (guardPlaywright), so each way
 * to a browser is guarded at the launch itself; the tools of the plugin have the same rules in their own places and are left alone. A page that is not ours (live-session isOurs) gets, from its first moment on:
 *
 *   the load     one of the live loads a host gets at a time (runLiveNavigation), none of a stopped site, the end of all loads at a block page (gotoLive, refuseBlockPage)
 *   the requests what is not shown to be a read is stopped, whoever starts it: a press, the page's own code, JavaScript the script runs in it, context.request (live-lock.mjs refusal)
 *   the presses  what sends, buys, donates, votes is not pressed, however it is called, and no form is sent (live-lock.mjs pressGuard)
 *
 * Each refusal is one line on stderr with its reason and what to use instead. A script under stardust/ that imports playwright by its name gets it too (own-playwright.mjs). Not covered: another playwright (check-once.mjs names such a script), a
 * WebSocket, and a request the script makes outside the browser. A library, no CLI.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDS_HOST_RE, gotoLive, isLiveHttpUrl, isNavigating, isOurs, keepOursIn, LIVE_LOADS, measures, refuseBlockPage, runLiveNavigation } from './live-session.mjs';
import { isHandedOver } from './own-playwright.mjs';
import { isRead, kindOf, learnFrame, pressGuard, refusal, siteOf } from './live-lock.mjs';

const HERE = dirname(realpathSync(fileURLToPath(import.meta.url)));
const TOOLS = basename(HERE) === 'scripts' ? join(HERE, '..', '..', '..') : join(HERE, '..'); // the plugin, or its copy in the project, stardust/scripts
const above = (from) => { let d = from; try { d = realpathSync(from); } catch { return null; } for (;;) { if (existsSync(join(d, 'stardust/state.json'))) return d; if (dirname(d) === d) return null; d = dirname(d); } };
/** The project this process works in: around the folder it was started in, around the script, or around this copy of the tools. null = none. */
export const projectOf = (script = process.argv[1]) => above('.') || (existsSync('stardust') ? realpathSync('.') : null) || (script ? above(dirname(script)) : null) || above(HERE);
/** Is this process a script of the run, not one of the plugin's tools? `node -e` is one. */
export function isOwnScript(script = process.argv[1]) {
  if (!projectOf(script)) return false; if (!script) return true; // outside a project there is no run
  let at; try { at = realpathSync(script); } catch { return true; } return relative(TOOLS, at).startsWith('..');
}

const SAVED = 'What the freeze has saved needs no load: stardust/replica/page-files/<slug>.md, gates/all-<width>/<slug>/ (baseline.png, live-snapshot.json, actions/record.json), css-rules.mjs';
const LINES = 8; const said = new Set(); // lines of one process
function say(line) { if (said.has(line) || said.size > LINES) return; said.add(line); console.error(`[own script] ${said.size > LINES ? 'more is stopped on the live site, not named' : line}`); }
const urlOf = (a) => { try { return new URL(a); } catch { return null; } };
const sourceHost = () => { try { return new URL(JSON.parse(readFileSync(join(projectOf() || '.', 'stardust/state.json'), 'utf8')).site.originUrl).host; } catch { return null; } };
const QUIET_MS = 1500; const LOAD_MS = 10000;

const guarded = new WeakSet();
/** Requests a script makes beside a page: nothing is written to an address that is not ours. */
function guardRequest(request, oursAt = isOurs) {
  if (!request || guarded.has(request)) return request; guarded.add(request);
  for (const k of ['fetch', 'post', 'put', 'patch', 'delete']) {
    const send = request[k]?.bind(request); if (!send) continue; // eslint-disable-line no-continue
    request[k] = async (address, o = {}) => { let url = typeof address === 'string' ? address : address.url(); try { url = new URL(url).href; } catch { return send(address, o); } const method = k === 'fetch' ? o.method || address.method?.() || 'GET' : k; if (!oursAt(url) && /^https?:/.test(url) && !isRead({ method, url })) throw new Error(`[own script] not sent: ${method.toUpperCase()} ${url}. Nothing is written to a site that is not ours`); return send(address, o); };
  }
  return request;
}
async function guardContext(context) {
  if (guarded.has(context)) return context; guarded.add(context); const source = sourceHost(); const known = new Map();
  const oursAt = (address) => { const u = urlOf(address); if (!u || !/^https?:$/.test(u.protocol)) return false; if (!known.has(u.origin)) known.set(u.origin, u.host !== source && isOurs(address)); return known.get(u.origin); };
  const states = new WeakMap(); const stateOf = (page) => { if (!states.has(page)) states.set(page, { known: new Set(), pictures: new Set(), opened: new Set(), loading: true, turn: 0 }); return states.get(page); };
  const settled = async (page, turn) => { // it is loaded: from now on another company's address the page did not ask for by itself is stopped as well
    const s = stateOf(page); await page.waitForLoadState('load', { timeout: LOAD_MS }).catch(() => {}); await page.waitForTimeout(QUIET_MS).catch(() => {}); if (s.turn !== turn || page.isClosed()) return;
    await Promise.all(page.frames().map((f) => learnFrame(f, s))); if (s.turn === turn) { s.opened = new Set(); s.loading = false; }
  };
  const toSource = (u) => !!source && (u.host === source || (!!urlOf(`http://${source}`) && isLiveHttpUrl(u.href) && !EDS_HOST_RE.test(u.hostname) && siteOf(u.hostname) === siteOf(urlOf(`http://${source}`).hostname)));
  const lock = async (route) => {
    const q = route.request(); const u = urlOf(q.url()); let page = null; try { page = q.frame().page(); } catch { /* a page that is just opened */ }
    if (!u || !/^https?:$/.test(u.protocol)) return route.fallback(); let why = null;
    if (page && oursAt(page.url())) why = toSource(u) && !isRead({ method: q.method(), url: u.href, body: q.postData() }) ? 'acts' : null; // a page of ours that would write to the live site
    else { const s = page ? stateOf(page) : { known: new Set(), pictures: new Set(), opened: new Set(), loading: true }; const at = page && urlOf(page.url()); try { why = refusal(q, u, { own: new Set([siteOf(at?.hostname || u.hostname)]), ...s }); } catch { why = 'unknown'; } if (!why && s.loading) s.known.add(kindOf(u)); }
    if (!why) return route.fallback();
    if (!measures(u.href)) say(`stopped on the live site, it reached nobody: ${q.method()} ${`${u.origin}${u.pathname}`.slice(0, 160)}, ${why === 'form' ? 'a form is never sent' : why === 'acts' ? 'not a request that only reads' : 'an address the page did not ask for while it loaded'}. A page of results: open its address with goto`);
    return route.abort(why === 'form' ? 'aborted' : 'blockedbyclient').catch(() => {});
  };
  await context.route('**/*', lock);
  await context.exposeBinding('stardustNotPressed', (_, why) => say(`not pressed on the live site: ${why}. What the presses there do is recorded: stardust/replica/gates/all-<width>/<slug>/actions/record.json`));
  await context.addInitScript({ content: pressGuard('stardustNotPressed', `(host, name) => host !== ${JSON.stringify(source)} && (${EDS_HOST_RE}.test(name) || /^(localhost|.*\\.localhost|127\\..*|\\[::1\\]|0\\.0\\.0\\.0)$/.test(name))`) });
  // A route of the script's own goes on to the lock instead of past it. The script takes away its own routes only, one by one: the lock never goes, not for the moment in which it
  // would be put back, for a request that is under way in that moment would leave. A page keeps one route that does nothing: when its last one goes, what is under way leaves past the lock
  const tame = (owner) => {
    const route = owner.route.bind(owner); const off = owner.unroute.bind(owner); let mine = []; let kept = null;
    owner.route = async (match, handler, options) => {
      if (owner !== context) await (kept ||= route('**/*', (r) => r.fallback()));
      const it = { match, handler, quiet: false }; mine.push(it);
      it.run = async (r, q) => { const { fetch } = r; r.continue = (o) => r.fallback(o); r.fetch = async (o = {}) => { const url = o.url || q.url(); if (!oursAt(url) && !isRead({ method: o.method || q.method(), url, body: o.postData || q.postData() })) throw new Error(`not sent to the live site: ${o.method || q.method()} ${url}`); return fetch.call(r, o); }; try { return await handler(r, q); } catch (e) { if (it.quiet) return undefined; throw e; } };
      return route(match, it.run, options);
    };
    const take = async (gone) => { mine = mine.filter((x) => !gone.includes(x)); for (const x of gone) await off(x.match, x.run); }; // eslint-disable-line no-restricted-syntax, no-await-in-loop
    owner.unroute = (match, handler) => take(mine.filter((x) => typeof x.match === typeof match && String(x.match) === String(match) && (!handler || x.handler === handler)));
    owner.unrouteAll = ({ behavior } = {}) => { if (behavior === 'ignoreErrors') mine.forEach((x) => { x.quiet = true; }); return take(mine); };
  };
  tame(context);
  guardRequest(context.request, oursAt);
  const guardPage = (page) => {
    if (guarded.has(page)) return page; guarded.add(page); tame(page); const s = stateOf(page); const frame = page.mainFrame(); const real = { visit: frame.goto.bind(frame), reload: page.reload.bind(page) };
    const begin = () => { s.turn += 1; s.loading = true; return s.turn; };
    page.on('framenavigated', (f) => { if (f !== page.mainFrame()) { if (!s.loading) s.opened.add(f); return; } if (s.going || oursAt(page.url()) || !/^https?:/.test(page.url())) return; settled(page, begin()); }); // a link that was pressed
    const load = async (url, go, again) => {
      if (oursAt(url) || !/^https?:/.test(url)) { await keepOursIn(page, url); return go(); } if (isNavigating()) { const turn = begin(); const r = await go(); settled(page, turn); return r; } // gotoLive of a script that knows it
      const root = projectOf(); if (root && root !== realpathSync('.')) throw new Error(`[own script] not loaded: ${url}. The stop of a blocked site and the turns of the live loads are read in the folder of the project: start this script from ${root}`);
      if (toSource(new URL(url)) || !source) say(`this loads the live site, one load of the ${process.env.STARDUST_LIVE_MAX_PARALLEL || 2} it gets at a time (${LIVE_LOADS}). ${SAVED}`);
      const turn = begin(); s.going = true; try { const r = await again(); await refuseBlockPage(page, url); await settled(page, turn); return r; } finally { s.going = false; }
    };
    let given = {};
    page.goto = (address, o = {}) => { let url = String(address); try { url = new URL(url, context._options?.baseURL).href; } catch { /* as it is */ } return load(url, () => real.visit(address, { ...given, ...o }), async () => { given = o; try { return await gotoLive(page, url, { source: true, waitUntil: o.waitUntil || 'load', timeoutMs: o.timeout ?? 30000, settleMs: 0, httpError: 'measure' }); } finally { given = {}; } }); }; frame.goto = page.goto;
    page.reload = (o) => load(page.url(), () => real.reload(o), () => runLiveNavigation(page, page.url(), () => real.reload(o)));
    return page;
  };
  context.pages().forEach(guardPage); context.on('page', guardPage); const open = context.newPage.bind(context); context.newPage = async () => guardPage(await open()); return context;
}
/** Every context of this browser is guarded. → the browser. */
async function guardBrowser(browser) {
  if (!browser || guarded.has(browser) || typeof browser.newContext !== 'function') return browser; guarded.add(browser); for (const c of browser.contexts?.() || []) await guardContext(c); // eslint-disable-line no-restricted-syntax, no-await-in-loop
  const open = browser.newContext.bind(browser); browser.newContext = async (options = {}) => guardContext(await open({ ...options, serviceWorkers: 'block' })); return browser; // no lock sees a worker's requests
}
/**
 * The one place where a script of the run gets its browser: every start and every connection of this Playwright, whoever calls it (openBrowser, launchLiveBrowser, the script
 * itself), gives a guarded one. `take` = asks for the browser's place in the project's queue → what gives it back. In a tool of the plugin nothing changes. → the module
 */
export function guardPlaywright(mod, take = async () => () => {}, own = isOwnScript()) {
  if (!own) return mod;
  for (const type of [mod.chromium, mod.firefox, mod.webkit]) {
    if (!type || guarded.has(type)) continue; guarded.add(type); // eslint-disable-line no-continue
    const inPlace = async (start, end) => { const left = await take(); try { const x = await start(); x.on?.(end, left); return x; } catch (error) { left(); throw error; } };
    for (const k of ['connect', 'connectOverCDP']) { const start = type[k]?.bind(type); if (start) type[k] = async (...a) => guardBrowser(await start(...a)); } // that browser is there already
    const launch = type.launch?.bind(type); if (launch) type.launch = async (...a) => guardBrowser(await inPlace(() => launch(...a), 'disconnected'));
    const keep = type.launchPersistentContext?.bind(type); if (keep) type.launchPersistentContext = async (dir, o = {}) => guardContext(await inPlace(() => keep(dir, { ...o, serviceWorkers: 'block' }), 'close'));
  }
  const { request } = mod; if (request && !guarded.has(request) && request.newContext) { guarded.add(request); const open = request.newContext.bind(request); request.newContext = async (...a) => guardRequest(await open(...a)); }
  return mod;
}

const NOT_THEIRS = /^(stardust\/(scripts|current|replica|migrated|rollout|prototypes)|.*node_modules)(\/|$)/;
/** Does it get the package in stardust/node_modules? By the name alone, from a file under stardust/. */
const byName = (file, t) => file.startsWith('stardust/') && /\.(m?js|cjs|ts)$/.test(file) && isHandedOver() && !/['"][^'"\n]*(playwright[/-]|\/playwright|puppeteer)|createRequire\s*\(\s*['"`]/.test(t);
/** The scripts of the run that start a browser with a playwright of their own, not the one browser.mjs loads, so past all of this → [{ file, live }]; live = it names the source's host, or takes addresses from state.json. */
export function pastTheDoor(source = sourceHost()) {
  const files = []; const walk = (d) => { let l = []; try { l = readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) { const f = `${d}/${e.name}`; if (NOT_THEIRS.test(f)) continue; if (e.isDirectory()) walk(f); else if (/\.(m?js|cjs|ts|py|sh)$/.test(e.name)) files.push(f); } }; // eslint-disable-line no-continue
  ['stardust', 'tools'].forEach(walk); const name = source && source.replace(/^www\./, '');
  return files.sort().flatMap((file) => { let t = ''; try { t = readFileSync(file, 'utf8'); } catch { /* gone */ } return /\b(chromium|firefox|webkit|puppeteer|chrome)\b[\s\S]{0,40}\.(launch|connect)\w*\s*\(/.test(t) && (/\.(py|sh)$/.test(file) || /(\bfrom|\bimport|\)|require)\s*\(?\s*['"][^'"\n]*(playwright|puppeteer)/.test(t)) && !byName(file, t) ? [{ file, live: !!name && (t.includes(name) || (/state\.json/.test(t) && /\.url\b/.test(t))) }] : []; });
}
/** What the check says of them: a repair where the live site is in reach, else a line. Pure. */
export function doorLines(found) {
  const say1 = (l) => `${l.slice(0, 6).map((x) => x.file).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}`; const live = found.filter((x) => x.live); const rest = found.filter((x) => !x.live); const how = 'Take the browser from openBrowser() of stardust/scripts/stardust/browser.mjs, the rest of the script stays';
  return [...(live.length ? [`REPAIR own scripts that load the live site with a browser of their own: ${say1(live)}. There nothing stops what they press or send, a block page or a third load at a time. ${how}; do not run them before`] : []), ...(rest.length ? [`own scripts with a browser of their own: ${say1(rest)}. ${how}`] : [])];
}
