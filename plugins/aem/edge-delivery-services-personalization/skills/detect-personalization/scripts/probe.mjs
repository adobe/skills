#!/usr/bin/env node
/*
 * The client-side pass of detect-personalization (reference/probing.md): loads one page once
 * per visitor, each in a fresh browser context, and saves per visitor under
 * <out>/evidence/<page>/:
 *   <visitor>.json            regions: selector, top, text, media, late
 *   <visitor>.jpg             fold screenshot
 *   <visitor>-html/           every region's outerHTML (scripts removed), index.json maps selector → file
 *   <visitor>-decision-N.json decision responses, identity handles removed
 *   <visitor>-meta.json       status, consent, cookie NAMES, storage keys, vendor globals, hosts
 * It only collects. Comparing and explaining the differences is the agent's job.
 *
 * Read-only toward the site: it clicks nothing but a consent banner's accept button. A refusal
 * (403, 429, 503, a bot challenge, a reset connection, an HTTP/2 error) stops the run with
 * exit 3; it never retries with another user agent or client.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// One Playwright pin and one shared cache for the whole plugin (Renovate keeps it current there).
import { PLAYWRIGHT_CACHE as CACHE, PLAYWRIGHT_INSTALL } from '../../personalize/scripts/lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

export const USAGE = `Usage: node probe.mjs --url <page url> [--out personalization-detect] [--page <slug>]
         [--visitors base,base-2,mobile,consent,returning,campaign,search-referrer,language,vendor-off]
         [--block <regex> ...] [--second-view] [--proxy CC=http://host:port ...]
         [--wait 15000] [--delay 1000]
Visitors: base, base-2, mobile, consent, returning, campaign, search-referrer, language,
geo-<CC> (needs --proxy CC=…), and <visitor>-off (that visitor with the decision sources
blocked; vendor-off is base-off). Blocked by default: the hosts and decision URLs of the
personalization, experimentation, recommendation and ABM vendors in assets/signatures.json;
--block adds URL regexes (a site's own rule-engine files, matched on the whole URL).
--second-view loads the *-off visitors twice, for vendors that load only from the second view.
Exit 0 = done, 2 = usage, 3 = refused by the site (bot wall), 4 = Playwright not found.`;

const CONSENT = ['#onetrust-accept-btn-handler', '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll',
  '#didomi-notice-agree-button', '#truste-consent-button', "button[data-testid='uc-accept-all-button']",
  '.osano-cm-accept-all', '#axeptio_btn_acceptAll', '.iubenda-cs-accept-btn'];
const ACCEPT_TEXT = /^\s*(accept all|allow all|accept all cookies|allow all cookies|alle akzeptieren|tout accepter|aceptar todo|accetta tutto)\s*$/i;
const UTM = 'utm_source=newsletter&utm_medium=email&utm_campaign=spring-sale';
const BLOCK_KINDS = new Set(['personalization', 'experimentation', 'recommendation', 'abm', 'flags']);

// Runs in the page before any script: counts the elements changed after DOMContentLoaded.
const INIT = `window.__pznMut = [];
new MutationObserver((list) => { if (document.readyState !== 'loading') list.forEach((m) => window.__pznMut.push(m.target.nodeType === 1 ? m.target : m.target.parentElement)); })
  .observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src', 'href'] });`;

// Runs in the page after load: the regions, with their markup.
const EXTRACT = `(() => {
  const path = (e) => { const p = []; for (; e && e !== document.body; e = e.parentElement) {
    if (e.id && !/\\d{3,}/.test(e.id)) { p.unshift('#' + CSS.escape(e.id)); break; }
    const same = [...(e.parentElement?.children || [])].filter((s) => s.tagName === e.tagName);
    p.unshift(e.tagName.toLowerCase() + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(e) + 1) + ')' : ''));
  } return ['body', ...p].join(' > ').replace(/^body > (#)/, '$1'); };
  const slots = [...document.querySelectorAll('header, footer, body > div, main > *, main .section, [id]:not(script, style, svg *), [class*="hero" i], [class*="banner" i], [class*="promo" i], [class*="offer" i], [class*="marquee" i], [role="dialog"], [data-mbox]')]
    .filter((e) => e.closest('body') && e.offsetHeight > 0);
  const late = new Set((window.__pznMut || []).filter(Boolean).flatMap((m) => slots.filter((s) => s.contains(m))));
  const html = (e) => { const c = e.cloneNode(true); c.querySelectorAll('script, noscript').forEach((s) => s.remove()); return c.outerHTML; };
  return slots.map((e) => ({
    selector: path(e), top: Math.round(e.getBoundingClientRect().top + scrollY),
    text: e.innerText.replace(/\\s+/g, ' ').trim().slice(0, 600),
    media: [...e.querySelectorAll('img, source, a')].slice(0, 12).map((m) => (m.currentSrc || m.href || '').split('?')[0]),
    late: late.has(e), html: html(e),
  }));
})()`;

// Matched on a key's last dotted segment too: Target's response tokens are `profile.tntId`,
// `profile.marketingCloudVisitorId`, `profile.thirdPartyId`.
const ID_KEY = /^_?(ecid|mcid|tntid|tnt_?id|visitorid|marketingcloudvisitorid|thirdpartyid|customerids|identitymap|id5|uuid|sessionid|dyid(_server)?|dyjsession)$/i;

/** A decision's cookies, names only: [{name, value}], {name: value} or "a=1; b=2". */
const cookieNames = (c) => {
  if (Array.isArray(c)) return c.map((x) => (x && typeof x === 'object' ? { name: x.name ?? x.key } : String(x).split('=')[0].trim()));
  if (typeof c === 'string') return c.split(/;\s*/).map((x) => x.split('=')[0].trim()).filter(Boolean);
  return c && typeof c === 'object' ? Object.keys(c) : c;
};

/**
 * Removes identity handles, stored state and cookie values from a decision response (mutates
 * and returns it). Dynamic Yield's choose response, for one, returns its visitor cookies.
 */
export function stripIdentity(json) {
  const walk = (v) => {
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i -= 1) {
        if (v[i] && typeof v[i] === 'object' && /^(identity:result|state:store|locationHint:result)$/.test(v[i].type)) v.splice(i, 1);
        else walk(v[i]);
      }
    } else if (v && typeof v === 'object') {
      Object.keys(v).forEach((k) => {
        if (ID_KEY.test(k.split('.').pop())) delete v[k];
        else if (/^(set-?)?cookies?$/i.test(k)) v[k] = cookieNames(v[k]);
        else walk(v[k]);
      });
    }
    return v;
  };
  return walk(json);
}

/** Parses argv into options; repeatable flags collect into arrays. */
export function parseArgs(argv) {
  const o = { block: [], proxy: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--second-view') o.secondView = true;
    else if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1];
      i += 1;
      if (k === 'block' || k === 'proxy') o[k].push(v);
      else o[k] = v;
    }
  }
  return o;
}

/** The visitor's settings: context options, URL suffix, referer, consent, blocking. */
export function visitorSpec(name, { proxies = {}, devices }) {
  const off = name === 'vendor-off' || name.endsWith('-off');
  const base = name === 'vendor-off' ? 'base' : name.replace(/-off$/, '');
  const desktop = { viewport: { width: 1440, height: 900 }, locale: 'en-US', extraHTTPHeaders: { 'Accept-Language': 'en-US,en;q=0.9' } };
  const spec = { name, off, context: desktop, query: '', referer: undefined, consent: false, returning: false };
  if (base === 'base' || base === 'base-2') return spec;
  if (base === 'mobile') return { ...spec, context: { ...devices['iPhone 13'], locale: 'en-US', extraHTTPHeaders: desktop.extraHTTPHeaders } };
  if (base === 'consent') return { ...spec, consent: true };
  if (base === 'returning') return { ...spec, returning: true };
  if (base === 'campaign') return { ...spec, query: UTM };
  if (base === 'search-referrer') return { ...spec, referer: 'https://www.google.com/' };
  if (base === 'language') return { ...spec, context: { ...desktop, locale: 'de-DE', extraHTTPHeaders: { 'Accept-Language': 'de-DE,de;q=0.9' } } };
  const geo = /^geo-([A-Z]{2})$/i.exec(base);
  if (geo) {
    const server = proxies[geo[1].toUpperCase()];
    if (!server) throw Object.assign(new Error(`${name} needs --proxy ${geo[1].toUpperCase()}=<url>`), { code: 2 });
    return { ...spec, context: { ...desktop, proxy: { server } } };
  }
  throw Object.assign(new Error(`unknown visitor ${name}`), { code: 2 });
}

async function loadPlaywright() {
  for (const dir of [HERE, join(HERE, '..'), CACHE]) {
    const entry = join(dir, 'node_modules', 'playwright', 'index.mjs');
    if (existsSync(entry)) return import(pathToFileURL(entry));
  }
  return null;
}

function signatures() {
  return JSON.parse(readFileSync(join(HERE, '..', 'assets', 'signatures.json'), 'utf8'));
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/**
 * The bot-challenge header of a response, or null. Documented by Cloudflare (`cf-mitigated`)
 * and AWS WAF (`x-amzn-waf-action`, with 202 or 405), whose statuses alone aren't refusals.
 */
export function challenge(headers = {}) {
  const cf = headers['cf-mitigated'];
  if (/challenge/i.test(cf || '')) return `cf-mitigated: ${cf}`;
  const waf = headers['x-amzn-waf-action'];
  if (/^\s*(challenge|captcha)\s*$/i.test(waf || '')) return `x-amzn-waf-action: ${waf.trim()}`;
  return null;
}

/** True when a navigation was refused: an error (reset, HTTP/2, timeout), 403, 429, 503 or a challenge. */
export function refused({ status, error, challenge: wall }) {
  return !!error || !!wall || [403, 429, 503].includes(status);
}

/** Runs one navigation (goto or reload) and returns its status, challenge or error, never throws. */
async function navigate(run) {
  try {
    const response = await run();
    if (!response) return { status: null };
    const headers = await response.allHeaders().catch(() => response.headers());
    return { status: response.status(), challenge: challenge(headers) ?? undefined };
  } catch (e) {
    return { status: null, error: e.message.split('\n')[0] };
  }
}

// The scroll pass that wakes lazy content stops at 40 steps of 800 px (32,000 px) or 10 s, so a
// page that keeps growing (infinite scroll) can't hold the run.
export const SCROLL = { step: 800, steps: 40, pause: 120, ms: 10000 };
// Every call into the page gets this long. A page whose script holds its main thread answers
// none: its visitor skips the rest of the capture, is marked incomplete, and the run goes on.
export const PAGE_MS = SCROLL.ms + 5000;
const HUNG = Symbol('hung');

/** The promise's value, or HUNG when it takes longer than ms. */
function within(ms, promise) {
  let timer;
  const late = new Promise((r) => { timer = setTimeout(() => r(HUNG), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Waits for the page to settle and scrolls it once; returns why the scroll stopped early, or null. */
async function settle(page, wait, inPage) {
  await page.waitForLoadState('networkidle', { timeout: wait }).catch(() => {});
  await sleep(1500);
  const capped = await inPage(async ({ step, steps, pause, ms }) => {
    const end = Date.now() + ms;
    let y = 0;
    for (let i = 0; y < document.body.scrollHeight; i += 1, y += step) {
      if (i >= steps || Date.now() > end) { window.scrollTo(0, 0); return i >= steps ? `scroll stopped at ${y} px` : `scroll stopped after ${ms / 1000} s`; }
      window.scrollTo(0, y);
      await new Promise((r) => { setTimeout(r, pause); });
    }
    window.scrollTo(0, 0);
    return null;
  }, SCROLL, null);
  await sleep(500);
  return capped;
}

async function acceptConsent(page) {
  for (const sel of CONSENT) {
    const el = page.locator(sel).first();
    if (await el.isVisible().catch(() => false)) { await el.click().catch(() => {}); return sel; }
  }
  const buttons = page.locator('button, [role="button"]');
  const n = Math.min(await buttons.count().catch(() => 0), 60);
  for (let i = 0; i < n; i += 1) {
    const b = buttons.nth(i);
    if (ACCEPT_TEXT.test(await b.innerText().catch(() => '')) && await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); return 'button text'; }
  }
  return null;
}

/**
 * Probes one page.
 * @returns {Promise<{blocked: boolean, visitors: string[], dir: string}>}
 */
export async function probe(options) {
  const pw = await loadPlaywright();
  if (!pw) throw Object.assign(new Error(`Playwright not found; install it outside the site: ${PLAYWRIGHT_INSTALL}`), { code: 4 });
  const url = new URL(options.url);
  const pageSlug = options.page || (url.pathname === '/' ? 'home' : url.pathname.replace(/^\/|\.html$|\/$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase());
  const dir = join(resolve(options.out || 'personalization-detect'), 'evidence', pageSlug);
  mkdirSync(dir, { recursive: true });
  const visitors = (options.visitors || 'base,base-2,mobile,consent,returning,campaign,search-referrer,language,vendor-off').split(',').map((s) => s.trim()).filter(Boolean);
  const proxies = Object.fromEntries((options.proxy || []).map((p) => { const i = p.indexOf('='); return [p.slice(0, i).toUpperCase(), p.slice(i + 1)]; }));
  const wait = Number(options.wait) || 15000;
  const delay = Math.max(600, Number(options.delay) || 1000);
  const sig = signatures();
  const vendors = sig.vendors.filter((v) => BLOCK_KINDS.has(v.kind));
  const blockRes = [...vendors.flatMap((v) => [...(v.hosts || []), ...(v.decision || []).map((d) => d.url)]), ...(options.block || [])].map((p) => new RegExp(p, 'i'));
  const decisionRes = sig.vendors.flatMap((v) => (v.decision || []).map((d) => new RegExp(d.url, 'i')));
  const globals = sig.vendors.flatMap((v) => (v.globals || []).map((g) => [v.id, g]));
  const log = options.log || ((m) => console.error(`· ${m}`));

  const browser = await pw.chromium.launch(Object.keys(proxies).length ? { proxy: { server: 'per-context' } } : {});
  let consentState = null;
  const done = [];
  try {
    for (const name of visitors) {
      const spec = visitorSpec(name, { proxies, devices: pw.devices });
      const contextOptions = { ...spec.context };
      if (spec.returning) {
        if (!consentState) throw Object.assign(new Error('returning needs consent earlier in --visitors'), { code: 2 });
        contextOptions.storageState = { ...consentState, cookies: consentState.cookies.filter((c) => c.expires !== -1) };
      }
      const context = await browser.newContext(contextOptions);
      await context.addInitScript(INIT);
      let blocked = 0;
      if (spec.off) {
        await context.route((u) => blockRes.some((re) => re.test(u.href)), (route) => { blocked += 1; return route.abort(); });
      }
      const page = await context.newPage();
      const decisions = [];
      const hosts = {};
      page.on('request', (req) => { try { const h = new URL(req.url()).host; hosts[h] = (hosts[h] || 0) + 1; } catch { /* data: urls */ } });
      page.on('response', async (res) => {
        if (!decisionRes.some((re) => re.test(res.url())) || res.request().method() !== 'POST' && !/json/.test(res.headers()['content-type'] || '')) return;
        try { decisions.push({ url: res.url().split('?')[0], body: stripIdentity(await res.json()) }); } catch { /* not JSON */ }
      });
      const target = spec.query ? `${url.href}${url.search ? '&' : '?'}${spec.query}` : url.href;
      const meta = { visitor: name, url: target, at: new Date().toISOString() };
      // Every navigation, the reloads included, stops the whole run when it is refused.
      const stop = async (nav, step) => {
        Object.assign(meta, {
          status: nav.status, error: nav.error, challenge: nav.challenge, blocked: true, refusedAt: step,
        });
        writeFileSync(join(dir, `${name}-meta.json`), `${JSON.stringify(meta, null, 2)}\n`);
        await context.close();
        log(`${name}: ${step} refused (${nav.error || nav.challenge || `HTTP ${nav.status}`}); stopping: never retry with another client or user agent`);
        return { blocked: true, visitors: done, dir };
      };
      const first = await navigate(() => page.goto(target, { referer: spec.referer, waitUntil: 'domcontentloaded', timeout: 45000 }));
      meta.status = first.status;
      if (refused(first)) return await stop(first, 'load'); // await: the finally below closes the browser
      const incomplete = new Set();
      let hung = false;
      /** Bounds a step that runs in the page; after the first that times out, skips the rest. */
      const bounded = async (step, fallback) => {
        if (hung) return fallback;
        const r = await within(PAGE_MS, step().catch(() => fallback));
        if (r !== HUNG) return r;
        hung = true;
        incomplete.add(`the page stopped responding for ${PAGE_MS / 1000} s: the rest of the capture was skipped`);
        return fallback;
      };
      const inPage = (fn, arg, fallback) => bounded(() => page.evaluate(fn, arg), fallback);
      const settled = async () => { const capped = await settle(page, wait, inPage); if (capped) incomplete.add(capped); };
      await settled();
      const reload = spec.consent || (spec.off && options.secondView);
      if (reload && spec.consent) meta.consentClicked = await bounded(() => acceptConsent(page), null);
      if (reload && !hung) { // a page that stopped responding isn't reloaded: the capture is incomplete
        const again = await navigate(() => page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 }));
        if (refused(again)) return await stop(again, 'reload');
        await settled();
      }
      const regions = await inPage(EXTRACT, undefined, []);
      const htmlDir = join(dir, `${name}-html`);
      mkdirSync(htmlDir, { recursive: true });
      const index = {};
      regions.forEach((r, i) => {
        const file = `${String(i).padStart(3, '0')}.html`;
        writeFileSync(join(htmlDir, file), `${r.html}\n`);
        index[r.selector] = file;
        delete r.html;
      });
      writeFileSync(join(htmlDir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
      writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(regions, null, 2)}\n`);
      if (!hung) await page.screenshot({ path: join(dir, `${name}.jpg`), type: 'jpeg', quality: 60, timeout: PAGE_MS }).catch(() => {});
      decisions.forEach((d, i) => writeFileSync(join(dir, `${name}-decision-${i + 1}.json`), `${JSON.stringify(d, null, 2)}\n`));
      meta.cookieNames = (await context.cookies()).map((c) => c.name).sort();
      meta.localStorageKeys = await inPage(() => Object.keys(localStorage), undefined, []);
      meta.globals = await inPage((list) => list.filter(([, g]) => {
        try { return g.split('.').reduce((o, k) => (o == null ? undefined : o[k]), window) !== undefined; } catch { return false; }
      }).map(([id, g]) => `${id}:${g}`), globals, []);
      meta.hosts = hosts;
      meta.decisions = decisions.length;
      if (spec.off) meta.blockedRequests = blocked;
      // A capped scroll or a page that stopped responding: some regions or keys are missing.
      if (incomplete.size) meta.incomplete = [...incomplete];
      writeFileSync(join(dir, `${name}-meta.json`), `${JSON.stringify(meta, null, 2)}\n`);
      // storageState reads localStorage in the page; without it, returning keeps the cookies.
      if (spec.consent) consentState = await bounded(() => context.storageState(), null) ?? { cookies: await context.cookies(), origins: [] };
      await context.close();
      done.push(name);
      log(`${name}: ${regions.length} regions, ${decisions.length} decision(s)${spec.off ? `, ${blocked} request(s) blocked` : ''}${spec.consent ? `, consent ${meta.consentClicked || 'no banner'}` : ''}${meta.incomplete ? `, INCOMPLETE: ${meta.incomplete.join('; ')}` : ''}`);
      await sleep(delay);
    }
  } finally {
    await browser.close();
  }
  return { blocked: false, visitors: done, dir };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = parseArgs(process.argv.slice(2));
  if (o.help || !o.url) {
    console.log(USAGE);
    process.exit(o.help ? 0 : 2);
  }
  try {
    const r = await probe(o);
    console.log(`${r.blocked ? 'blocked' : 'done'}: ${r.visitors.join(', ') || 'no visitor'} → ${r.dir}`);
    process.exit(r.blocked ? 3 : 0);
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exit(e.code || 1);
  }
}
