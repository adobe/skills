#!/usr/bin/env node
// skills/stardust/scripts/test/live-session.test.mjs — live-session.mjs's pure surface, no browser: the exported names
// the instruments import; the 2xx denial page — the vendor signatures in order, normalizeDenialText, denialMarker per
// signature, the pair rule, the 2 KB rule, the generic rule (one error heading, or none and an error title over an edge reference ID), an ordinary page (large, or small with a plain
// heading) never classified; withDeadline; pageDenial on stub pages (one retry, the skipped result, the generic rule's heading, the probe
// deadline); gotoLive on stub pages — a denial page throws BotChallengeError "origin blocked" and names --headed, an
// ordinary page returns its response, a >= 400 is read for a CAPTCHA alone, a probe that fails twice is ONE "skipped" stderr line
// and never a pass, the solve window clears only on a clean readable reload, the header-marker message is unchanged.
// expectUrl: a loaded document on another page (read after the settle and the denial probe) throws LiveRedirectError
// with the HTTP chain. A server-added query, a www./slash fold, a history-API address rewrite and (with no settle) a
// client-side redirect that has not fired yet do not; a vendor wall reached through a redirect is a BotChallengeError.
// No expectUrl compares nothing. The source-change exit.
// dismissOverlays and denialProbeInPage run inside a page — the instruments' own end-to-end tests cover them.
// Also: the consent-accept candidate list (cmp-prefixed candidates present, OneTrust first, no duplicates), isLiveHttpUrl,
// defaultWaitUntil, and the live-URL guard — a localhost / loopback URL is never probed for a denial page.
// The honest identity (stub chromium / browser, no launch): launchLiveBrowser tries real Chrome headless with no stealth
// flags and falls back to bundled Chromium with one stderr line and the tier tag; launchStealthHeaded is window-free and
// keeps the existing automation-signal handling unless STARDUST_STEALTH=0; every context gets the browser's UA without
// the headless token, or the caller's override; the sec-ch-ua* trio is derived from the browser's version and the OS
// (or the caller's UA) on the Chrome tiers and left to the browser on the bundled tier; the webdriver spoof reaches
// every context by default. The edge header signature.
// Run: node plugins/stardust/skills/stardust/scripts/test/live-session.test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, mkdtempSync as createTempDirectory, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as session from '../live-session.mjs';

const testRoots = new Set();
const mkdtempSync = (prefix) => {
  const root = createTempDirectory(prefix);
  testRoots.add(root);
  return root;
};
process.once('exit', () => {
  for (const root of testRoots) rmSync(root, { recursive: true, force: true });
});
// the stub pages below navigate one host back-to-back; the per-host pacing has its own tests (they set the pace themselves)
process.env.STARDUST_LIVE_PACE_MS = '0';

let checks = 0; let failed = 0;
const report = (name, e) => { checks += 1; if (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).split('\n').join('\n  ')}`); } else console.log(`✓ ${name}`); };
const check = (name, fn) => { try { fn(); report(name); } catch (e) { report(name, e); } };
const checkAsync = async (name, fn) => { try { await fn(); report(name); } catch (e) { report(name, e); } };
// stderr lines console.error printed while fn ran
const stderrOf = async (fn) => {
  const lines = []; const saved = console.error;
  console.error = (...a) => { lines.push(a.join(' ')); };
  try { await fn(); } finally { console.error = saved; }
  return lines;
};
const withFsFault = async (name, fault, fn) => {
  const original = fs[name];
  fs[name] = (...args) => fault(original, ...args);
  syncBuiltinESMExports();
  try { return await fn(); } finally { fs[name] = original; syncBuiltinESMExports(); }
};

check('the exported surface the instruments import, the denial-page names included', () => {
  for (const name of ['CONSENT_CANDIDATES', 'isLiveHttpUrl', 'defaultWaitUntil', 'standardHeaders', 'contextOptions', 'newLiveContext', 'resolveSiteAuth', 'attachOriginAuth', 'challengeMarker', 'isChallengeResponse', 'gotoLive', 'launchLiveBrowser', 'launchStealthHeaded', 'browserTier', 'acceptConsent', 'dismissOverlays',
    'stealthEnabled', 'platformLabel', 'chromeMajor', 'browserIdentity', 'LIVE_PACE_MS_DEFAULT', 'LIVE_MAX_PARALLEL_DEFAULT', 'LIVE_MAX_WAIT_MS_DEFAULT', 'LIVE_LEASE_MS_DEFAULT', 'LIVE_WAITER_STALE_MS', 'LIVE_STATE_TTL_MS_DEFAULT', 'LIVE_RETRY_AFTER_MAX_MS', 'LIVE_BOOKKEEPING_WAIT_MS',
    'livePaceMs', 'liveMaxParallel', 'liveMaxWaitMs', 'liveStateTtlMs', 'liveStateEnabled', 'liveStateRoot', 'liveHostStateDir', 'paceSlot', 'liveThrottleDecision',
    'tryAcquireLiveLock', 'paceLiveNavigation', 'runLiveNavigation', 'isTransportError', 'recordLiveBotSignal', 'recordLiveNavigationSuccess', 'persistLiveStorageState', 'dropLiveStorageState', 'resetLivePacing',
    'browserUserAgent', 'DENIAL_TEXT_MAX_BYTES', 'DENIAL_PROBE_MS', 'DENIAL_SIGNATURES', 'DENIAL_ERROR_HEADING', 'normalizeDenialText', 'denialProbeInPage', 'denialMarker', 'withDeadline', 'pageDenial', 'botChallengeError', 'LAYOUT_MAX_PX', 'SHOT_MAX_HEIGHT', 'pageSizeInPage', 'layoutOverflow', 'shotPlan', 'SOURCE_CHANGED_EXIT', 'isSourceChange', 'sourceChangedLine', 'redirectChain', 'checkLanding']) assert.ok(name in session, `${name} exported`);
  for (const name of ['normalizeDenialText', 'denialProbeInPage', 'denialMarker', 'withDeadline', 'pageDenial', 'botChallengeError', 'launchLiveBrowser', 'launchStealthHeaded', 'browserIdentity', 'browserUserAgent', 'challengeMarker']) assert.equal(typeof session[name], 'function', name);
  assert.ok(!('REAL_CHROME_UA' in session), 'no hard-coded user agent is exported any more — the browser presents its own');
  assert.equal(session.DENIAL_TEXT_MAX_BYTES, 2048);
  assert.equal(session.DENIAL_PROBE_MS, 10000);
  assert.ok(session.DENIAL_ERROR_HEADING instanceof RegExp && session.DENIAL_ERROR_HEADING.flags.includes('i'), 'a case-insensitive RegExp');
});

// ---- the 2xx denial page: denialMarker on hand-built probes (what denialProbeInPage returns) ----------------
const probe = (o = {}) => ({ title: '', text: '', bytes: 400, headings: [], frames: [], ...o });
// what denialProbeInPage returns on an ordinary page — every stub page gotoLive probes after a < 400 gets it
const CLEAN_PROBE = Object.freeze(probe({ title: 'Home', text: 'Welcome to the store. '.repeat(400), bytes: 8800, headings: Object.freeze(['Welcome', 'New arrivals']), frames: Object.freeze([]) }));
// one small page per signature, natural case; no page carries an EARLIER signature's phrases (first match wins)
const SIGNATURE_PAGES = {
  'cant-process': probe({ text: 'We\'re sorry, we can’t process your request right now. Please try again later. Incident Number: 18.abc' }),
  'access-denied': probe({ title: 'Access Denied', text: 'Access Denied You don\'t have permission to access "http://www.example.com/" on this server. Reference #18.2f1c3b17.1700000000.4a5b6c' }),
  // CloudFront's generated 403 body for an AWS WAF block (recorded on a CloudFront-fronted site after a burst of requests)
  'cloudfront-blocked': probe({ title: 'ERROR: The request could not be satisfied', text: '403 ERROR The request could not be satisfied. Request blocked. We can\'t connect to the server for this app or website at this time. Generated by cloudfront (CloudFront) Request ID: abc123' }),
  'just-a-moment': probe({ title: 'Just a moment…', text: 'Checking your browser before accessing www.example.com.' }),
  // the openresty-style verification interstitial, served 200 and reloading itself (it may carry the LATER phrase too)
  'one-moment': probe({ title: 'One moment, please...', text: 'Please wait while your request is being verified...' }),
  'request-verified': probe({ title: 'Verifying your request', text: 'Please wait while your request is being verified. This may take a few seconds.' }),
  'press-and-hold': probe({ text: 'Press & Hold to confirm you are a human (and not a bot).' }),
  incapsula: probe({ text: 'Request unsuccessful. Incapsula incident ID: 1234' }),
  // the vendor's captcha iframe; protocol-relative because the site-names lint reads any http(s) host in code as a site
  datadome: probe({ text: 'Please enable JS and disable any ad blocker', frames: ['//geo.captcha-delivery.com/captcha/?initialCid=abc&cid=def'] }),
  'request-unsuccessful': probe({ text: 'Request unsuccessful. Your request could not be completed.' }),
  'system-down': probe({ title: 'System Down', text: 'System Down. Please try again later.' }),
};
const phrasesOccur = (page, sig) => {
  const hay = session.normalizeDenialText([page.title, page.text, ...page.frames].join(' '));
  return sig.all.every((el) => (Array.isArray(el) ? el : [el]).some((p) => hay.includes(p)));
};

check('DENIAL_SIGNATURES: the eleven vendor signatures in order, frozen (array, entries, phrase lists), labels and normalised phrases', () => {
  const sigs = session.DENIAL_SIGNATURES;
  assert.deepEqual(sigs.map((s) => s.id), ['cant-process', 'access-denied', 'cloudfront-blocked', 'just-a-moment', 'one-moment', 'request-verified', 'press-and-hold', 'incapsula', 'datadome', 'request-unsuccessful', 'system-down']);
  assert.deepEqual(sigs.map((s) => s.label), ['"can\'t process your request" + "Incident Number"', '"Access Denied" + "Reference #"', '"The request could not be satisfied" + "Request blocked"', '"Just a moment…"', '"One moment, please…"', '"Please wait while your request is being verified"', '"Press & Hold"', '"Incapsula"', '"DataDome"', '"Request unsuccessful"', '"System Down"']);
  assert.deepEqual(sigs.map((s) => s.all), [["can't process your request", 'incident number'], ['access denied', 'reference #'], ['the request could not be satisfied', 'request blocked'], ['just a moment...'], ['one moment, please'], ['please wait while your request is being verified'], ['press & hold'], ['incapsula'], [['datadome', 'captcha-delivery.com']], ['request unsuccessful'], ['system down']]);
  assert.ok(Object.isFrozen(sigs), 'the array is frozen');
  for (const s of sigs) {
    assert.ok(Object.isFrozen(s) && Object.isFrozen(s.all) && s.all.every((el) => !Array.isArray(el) || Object.isFrozen(el)), `${s.id} frozen`);
    for (const p of s.all.flat()) assert.equal(p, session.normalizeDenialText(p), `${s.id}: "${p}" is written normalised`);
  }
});
for (const [i, sig] of session.DENIAL_SIGNATURES.entries()) {
  check(`denialMarker: the ${sig.id} signature on a 400 B page in natural case → its label (no earlier signature on the page)`, () => {
    const page = SIGNATURE_PAGES[sig.id];
    assert.ok(phrasesOccur(page, sig), 'the fixture carries its own phrases');
    // first match wins: an earlier signature on the page would mask this one (a real vendor page may carry a LATER
    // one — the Incapsula page says "Request unsuccessful")
    assert.deepEqual(session.DENIAL_SIGNATURES.slice(0, i).filter((s) => phrasesOccur(page, s)).map((s) => s.id), [], 'no earlier signature occurs');
    assert.equal(session.denialMarker(page), `denial page — ${sig.label}`);
  });
}
check('denialMarker: a pair signature with one half only is no denial page; both halves match anywhere (title + text, any size)', () => {
  for (const text of ['Access Denied to the archive for guests.', 'Reference #18.2f1c3b17 for your order.', 'We can’t process your request right now.', 'Incident Number: 18.abc']) {
    assert.equal(session.denialMarker(probe({ text })), null, text);
  }
  assert.equal(session.denialMarker(probe({ title: 'Access Denied', text: 'Reference #18.2f1c3b17' })), 'denial page — "Access Denied" + "Reference #"', 'one half in the title, one in the text');
  assert.equal(session.denialMarker(probe({ bytes: 20000, text: `${'Our catalogue. '.repeat(50)} Access Denied … Reference #18.2f` })), 'denial page — "Access Denied" + "Reference #"', 'a pair on a 20000 B page');
  // the recorded shape: about 900 px of "can't process your request" + "Incident Number" under one heading, status 200
  assert.equal(session.denialMarker(probe({ title: 'Notice', bytes: 180, headings: ['We can\'t process your request'], text: 'We can\'t process your request We\'re sorry, we can\'t process your request right now. Please try again later. Incident Number: 18.4f2a7c31.1700000000.1a2b3c' })), 'denial page — "can\'t process your request" + "Incident Number"', 'the signature wins over the generic rule');
});
check('denialMarker: a single phrase counts only under 2048 B of text — in the title, the text or an iframe src; a title alone on a full page is no denial page', () => {
  const big = { bytes: 20000, headings: ['Welcome'] };
  assert.equal(session.denialMarker(probe({ ...big, title: 'Voice notes', text: 'Press & hold the button to record a voice note.' })), null, 'a 20000 B page that mentions it');
  assert.equal(session.denialMarker(probe({ ...big, title: 'Press & Hold', text: 'Our catalogue.' })), null, 'the same phrase as a full page\'s title');
  assert.equal(session.denialMarker(probe({ ...big, title: 'System Down: what happened and what we changed', text: 'Last Tuesday our checkout…' })), null, 'an article titled with a phrase');
  assert.equal(session.denialMarker(probe({ bytes: 300, title: 'Press & Hold', text: 'Our catalogue.' })), 'denial page — "Press & Hold"', 'the same title on a small page');
  assert.equal(session.denialMarker(probe({ ...big, frames: ['//geo.captcha-delivery.com/captcha/?initialCid=abc'] })), null, 'an iframe src on a 20000 B page');
  assert.equal(session.denialMarker(probe({ ...big, text: 'Just a moment, the gallery is loading. System down for maintenance on Sunday.' })), null, 'single phrases in a long page\'s text');
  assert.equal(session.denialMarker(probe({ bytes: 2047, text: 'System Down' })), 'denial page — "System Down"', '2047 B is small');
  assert.equal(session.denialMarker(probe({ bytes: 2048, text: 'System Down' })), null, '2048 B is not');
});
check('denialMarker: the generic rule — under 2048 B of text, exactly ONE heading, an error heading → bytes and the heading', () => {
  const blocked = { bytes: 300, text: 'Access is blocked. Your request was refused.', headings: ['Access is blocked'] };
  assert.equal(session.denialMarker(probe(blocked)), 'denial page — 300 B of text under one error heading "Access is blocked"');
  assert.equal(session.denialMarker(probe({ ...blocked, headings: ['Access is blocked', 'Contact us'] })), null, 'two headings');
  assert.equal(session.denialMarker(probe({ ...blocked, headings: ['Welcome'] })), null, 'one non-error heading');
  assert.equal(session.denialMarker(probe({ ...blocked, bytes: 5000 })), null, '5000 B of text');
  assert.equal(session.denialMarker(probe({ ...blocked, headings: [] })), null, 'no heading and no error title');
  assert.equal(session.denialMarker(probe({ ...blocked, title: 'Welcome', headings: [] })), null, 'no heading under a plain title');
  for (const h of ['Something went wrong', 'Are you a human?', 'Verify you are human', 'Page Not Found', 'We can’t find that page', 'Error 403', 'Please complete the security check', 'hCaptcha']) {
    assert.equal(session.denialMarker(probe({ ...blocked, headings: [h] })), `denial page — 300 B of text under one error heading "${h}"`, h);
  }
  assert.equal(session.denialMarker(probe({ ...blocked, headings: ['Robotics lab'] })), null, 'word-bounded: robotics is not robot');
  const long = `Sorry, ${'x'.repeat(100)}`;
  assert.equal(session.denialMarker(probe({ ...blocked, headings: [long] })), `denial page — 300 B of text under one error heading "${long.slice(0, 80)}"`, 'the heading is cut at 80 chars');
});
// an edge block page served 200 (recorded on a retail site behind a bot manager): no heading element, the title names it
check('denialMarker: the generic rule with NO heading reads the title — under 2048 B of text, an error title → bytes and the title; a heading on the page, a plain title or a full page is no denial page', () => {
  const edge = { title: 'Site Unavailable', bytes: 120, headings: [], text: "We're sorry! The site is currently unavailable. Please try again later. Reference #18.0a1b2c3d.1700000000.4e5f6a7b" };
  assert.equal(session.denialMarker(probe(edge)), 'denial page — 120 B of text, no heading, under the error title "Site Unavailable"');
  assert.equal(session.denialMarker(probe({ ...edge, headings: ['Trail Runner 7'] })), null, 'one plain heading: the heading speaks, not the title');
  assert.equal(session.denialMarker(probe({ ...edge, title: 'Trail Runner 7 | Example Store' })), null, 'a plain title over the same words');
  assert.equal(session.denialMarker(probe({ ...edge, bytes: 2048 })), null, '2048 B of text');
  const long = `Error: ${'x'.repeat(100)}`;
  assert.equal(session.denialMarker(probe({ ...edge, title: long })), `denial page — 120 B of text, no heading, under the error title "${long.slice(0, 80)}"`, 'the title is cut at 80 chars');
});
// Shared by every instrument (gotoLive) and the crawl. Without a heading a title alone is not enough: the page needs an
// edge reference ID.
const THIN_NO_HEADING_CONTENT = [
  ['a product page whose title holds "robot"', { title: 'Robot Vacuum S7 | Example Store', text: 'Robot Vacuum S7. $299.00. Add to cart. Free shipping over $50.' }],
  ['an age gate titled "Verify you are …"', { title: 'Verify you are 21 or older', text: 'Please confirm your age to enter. Yes / No' }],
  ['a sold-out product titled "Sorry! …"', { title: 'Sorry! This item is sold out | Example Store', text: 'Trail Runner 7. $89.00. Sold out. Notify me when available.' }],
  ['a size guide titled "Cannot find your size?"', { title: 'Cannot find your size? Size guide | Example Store', text: 'Size guide. Measure your foot and pick the matching size.' }],
  ['a product page with a short model reference', { title: 'Robot Vacuum S7 | Example Store', text: 'Robot Vacuum S7. $299.00. Model reference #TR7-001. Add to cart.' }],
  ['"Access Denied" over one apology line, no ID', { title: 'Access Denied', text: 'Sorry, you do not have access to this page.' }],
  ['"Error 403 – Forbidden" over short text, no ID', { title: 'Error 403 – Forbidden', text: 'You are not allowed to access this resource.' }],
];
const THIN_NO_HEADING_WALLS = [
  ['"Site Unavailable" over a reference token', { title: 'Site Unavailable', text: "We're sorry! The site is currently unavailable. Please try again later. Reference #18.0a1b2c3d.1700000000.4e5f6a7b" }],
  ['"Request blocked" over a support ID', { title: 'Request blocked', text: 'Your request was blocked by our security service. Support ID: 1234567890123456789' }],
  ['"Service Temporarily Unavailable" over an incident ID', { title: 'Service Temporarily Unavailable', text: 'The service is temporarily unavailable. Please try again later. Incident ID: 0-1234567890' }],
  ['"Sorry, you have been blocked" over a ray ID', { title: 'Sorry, you have been blocked', text: 'You are unable to access example.com. Ray ID: 8a1b2c3d4e5f6a7b' }],
  ['"Something went wrong" over a request ID', { title: 'Something went wrong', text: 'Something went wrong. Please try again. Request ID: 3f2a9c4e-1b2d-4e5f-8a6b-7c8d9e0f1a2b' }],
  ['"The requested URL was rejected" over "support ID is:"', { title: 'The requested URL was rejected', text: 'The requested URL was rejected. Please consult with your administrator. Your support ID is: 18446744073709551615' }],
];
const thin = ({ title, text }) => probe({ title, text, bytes: Buffer.byteLength(text), headings: [] });
for (const [name, page] of THIN_NO_HEADING_CONTENT) {
  check(`denialMarker: a thin page with no heading stays content — ${name} → null`, () => {
    assert.equal(session.denialMarker(thin(page)), null, page.title);
  });
}
for (const [name, page] of THIN_NO_HEADING_WALLS) {
  check(`denialMarker: a thin page with no heading is a wall — ${name} → a marker`, () => {
    const marker = session.denialMarker(thin(page));
    assert.ok(typeof marker === 'string' && marker.startsWith('denial page — '), `${page.title}: ${marker}`);
  });
}
check('denialMarker: an ordinary page is never a denial page — large with several headings, small with a plain heading, a tiny teaser, a small page with two headings one of which reads like an error', () => {
  assert.equal(session.denialMarker(CLEAN_PROBE), null, 'a full page');
  assert.equal(session.denialMarker(probe({ title: 'Coming soon', bytes: 120, headings: ['Coming soon'], text: 'Coming soon. Our new site launches in May. Follow us for updates.' })), null, 'a small page under one plain heading');
  assert.equal(session.denialMarker(probe({ title: 'Contact us', bytes: 500, headings: ['Contact'], text: 'Contact. Call us or write to the address below. Opening hours Monday to Friday.' })), null, 'a contact page');
  assert.equal(session.denialMarker(probe({ title: 'Teaser', bytes: 40, headings: [], text: 'Spring collection 2026 — see it first.' })), null, 'a tiny page without a heading');
  assert.equal(session.denialMarker(probe({ title: 'Search', bytes: 600, headings: ['Sorry, no results', 'Popular products'], text: 'Sorry, no results for your query. Popular products: boots, bags.' })), null, 'two headings');
});
check('denialMarker: null, {} and a probe with missing or mistyped fields → null', () => {
  for (const p of [null, undefined, {}, 'Just a moment…', 42, { title: 'Just a moment…' }, { title: 'Just a moment…', text: '', bytes: 10 }, probe({ title: 'Just a moment…', bytes: '10' }), probe({ title: 'Just a moment…', frames: null })]) {
    assert.equal(session.denialMarker(p), null, JSON.stringify(p));
  }
});
check('normalizeDenialText: lower-case, curly apostrophes → \', … → ..., every whitespace run → one space, trimmed', () => {
  assert.equal(session.normalizeDenialText('  We Can’t ‘Go’ ʼHere…\n\t Now  '), "we can't 'go' 'here... now");
  assert.equal(session.normalizeDenialText('Just a moment…'), 'just a moment...');
  for (const [v, want] of [[null, ''], [undefined, ''], [42, '42']]) assert.equal(session.normalizeDenialText(v), want, String(v));
});
check('botChallengeError: name, marker, url; the denial message says "origin blocked" and names --headed, the header message is the instruments\' known one', () => {
  const denial = session.botChallengeError('https://www.example.com/', 'HTTP 200 denial page — "System Down"', { denial: true });
  assert.ok(denial instanceof Error);
  assert.deepEqual([denial.name, denial.marker, denial.url], ['BotChallengeError', 'HTTP 200 denial page — "System Down"', 'https://www.example.com/']);
  assert.ok(denial.message.startsWith('bot challenge at https://www.example.com/: HTTP 200 denial page — "System Down" — origin blocked: the live side served a denial page, NOT the page;'), denial.message);
  assert.ok(denial.message.includes('--headed') && !denial.message.includes('\n'), 'one line naming the escalation');
  const header = session.botChallengeError('https://www.example.com/', 'cf-mitigated: challenge');
  assert.ok(header.message.includes('served an edge interstitial, NOT the page') && !header.message.includes('origin blocked'));
});

// ---- withDeadline and pageDenial ----------------------------------------------------------------------------------
const later = (ms, fn) => new Promise((resolve) => { setTimeout(() => resolve(fn()), ms); });
const timers = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
await checkAsync('withDeadline: the value or the rejection of a promise that settles in time, a DeadlineError past it, the same promise when ms is not a positive finite number; no timer left behind', async () => {
  const before = timers();
  assert.equal(await session.withDeadline(later(5, () => 'done'), 1000, 'read'), 'done');
  await assert.rejects(session.withDeadline(Promise.reject(new Error('boom')), 1000, 'read'), { message: 'boom' });
  await assert.rejects(session.withDeadline(new Promise(() => {}), 20, 'denial-page probe'), { name: 'DeadlineError', message: 'denial-page probe: deadline 20 ms exceeded' });
  const p = Promise.resolve(1);
  for (const ms of [0, -1, NaN, Infinity, 2 ** 31]) assert.equal(session.withDeadline(p, ms), p, String(ms));
  await later(5, () => {});
  assert.equal(timers(), before, 'the deadline timers are cleared');
});
const pageWith = (evaluate) => { const calls = { evaluate: 0, waits: [] }; return { calls, evaluate: async (fn) => { assert.equal(fn, session.denialProbeInPage); calls.evaluate += 1; return evaluate(calls.evaluate); }, waitForTimeout: async (t) => { calls.waits.push(t); } }; };
await checkAsync('pageDenial: a readable page → its marker (or null); a read that fails once is retried after 500 ms; two failed reads → skipped with the error\'s first line, never a marker', async () => {
  const denied = pageWith(() => SIGNATURE_PAGES['system-down']);
  assert.deepEqual(await session.pageDenial(denied), { marker: 'denial page — "System Down"', skipped: null });
  assert.deepEqual([denied.calls.evaluate, denied.calls.waits], [1, []]);
  const clean = pageWith(() => CLEAN_PROBE);
  assert.deepEqual(await session.pageDenial(clean), { marker: null, skipped: null });
  const notFound = pageWith(() => ({ title: 'Page not found', text: 'Page not found. Try the home page.', bytes: 34, headings: ['Page not found'], frames: [] }));
  assert.deepEqual(await session.pageDenial(notFound), { marker: 'denial page — 34 B of text under one error heading "Page not found"', skipped: null, errorHeading: 'Page not found' }, 'the generic rule names its heading');
  const titled = pageWith(() => ({ title: 'Site Unavailable', text: "We're sorry! The site is currently unavailable. Reference #18.0a1b2c3d", bytes: 70, headings: [], frames: [] }));
  assert.deepEqual(await session.pageDenial(titled), { marker: 'denial page — 70 B of text, no heading, under the error title "Site Unavailable"', skipped: null, errorHeading: 'Site Unavailable' }, 'with no heading the title is the one it read');
  const flaky = pageWith((n) => { if (n === 1) throw new Error('Execution context was destroyed, most likely because of a navigation\n    at denialProbeInPage'); return SIGNATURE_PAGES['system-down']; });
  assert.deepEqual(await session.pageDenial(flaky), { marker: 'denial page — "System Down"', skipped: null }, 'the retry reads the page');
  assert.deepEqual([flaky.calls.evaluate, flaky.calls.waits], [2, [500]]);
  const broken = pageWith(() => { throw new Error('Execution context was destroyed, most likely because of a navigation\n    at denialProbeInPage'); });
  assert.deepEqual(await session.pageDenial(broken), { marker: null, skipped: 'Execution context was destroyed, most likely because of a navigation' });
  assert.deepEqual([broken.calls.evaluate, broken.calls.waits], [2, [500]]);
});
await checkAsync('pageDenial: a thin, headingless page titled "Page not found" with no reference ID → no marker', async () => {
  const soft404 = pageWith(() => ({ title: 'Page not found', text: 'We could not find that page. Try the home page.', bytes: 48, headings: [], frames: [] }));
  assert.deepEqual(await session.pageDenial(soft404), { marker: null, skipped: null });
});
await checkAsync('pageDenial forwards the capture-only stylesheet to the in-page probe', async () => {
  const captureStyle = {};
  const page = {
    evaluate: async (fn, style) => { assert.equal(fn, session.denialProbeInPage); assert.equal(style, captureStyle); return SIGNATURE_PAGES['system-down']; },
    waitForTimeout: async () => {},
  };
  assert.deepEqual(await session.pageDenial(page, { captureStyle }), { marker: 'denial page — "System Down"', skipped: null });
});
check('denialProbeInPage restores a capture stylesheet even when the probe throws', () => {
  const captureStyle = { disabled: false };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    get() { assert.equal(captureStyle.disabled, true); throw new Error('probe failed'); },
  });
  try {
    assert.throws(() => session.denialProbeInPage(captureStyle), /probe failed/);
    assert.equal(captureStyle.disabled, false);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  }
});
await checkAsync('pageDenial: a read past the probe deadline is a failed read — a page whose evaluate never settles → skipped "denial-page probe: deadline 50 ms exceeded" after two reads', async () => {
  const wedged = pageWith(() => new Promise(() => {}));
  const t0 = Date.now();
  assert.deepEqual(await session.pageDenial(wedged, { probeMs: 50 }), { marker: null, skipped: 'denial-page probe: deadline 50 ms exceeded' });
  assert.deepEqual([wedged.calls.evaluate, wedged.calls.waits], [2, [500]]);
  assert.ok(Date.now() - t0 < 2000, 'bounded by the deadline, not by the page');
});

// ---- gotoLive on stub pages ---------------------------------------------------------------------------------------
// `probes` = what successive evaluate calls return (the last repeats; an Error entry throws); `reload` = the
// status/headers a reload answers with.
const LIVE_URL = 'https://www.example.com/';
const GOTO_STATE_ROOT = mkdtempSync(join(tmpdir(), 'live-goto-tests-'));
process.chdir(GOTO_STATE_ROOT); // no project: started where a folder stardust/ is, in the plugin too, its loads would be written down there
const gotoLive = (page, url, options = {}) => session.gotoLive(page, url, {
  ...options,
  throttle: { stateRoot: GOTO_STATE_ROOT, paceMs: 0, maxParallel: 0, now: () => 1000, ...options.throttle },
});
const stubPage = ({ status = 200, headers = {}, probes = [CLEAN_PROBE], reload = { status: 200, headers: {} } } = {}) => {
  const calls = { goto: 0, reload: 0, evaluate: 0, waits: [] };
  const response = (s, h) => ({ status: () => s, headers: () => h, url: () => LIVE_URL });
  const page = {
    calls,
    last: null,
    goto: async () => { calls.goto += 1; page.last = response(status, headers); return page.last; },
    reload: async () => { calls.reload += 1; page.last = response(reload.status, reload.headers); return page.last; },
    waitForTimeout: async (t) => { calls.waits.push(t); },
    evaluate: async (fn) => {
      if (fn === session.documentUrlInPage) return page.url ? page.url() : LIVE_URL; // the landing check (expectUrl)
      assert.equal(fn, session.denialProbeInPage, 'gotoLive only evaluates the denial probe');
      calls.evaluate += 1;
      const p = probes[Math.min(calls.evaluate, probes.length) - 1];
      if (p instanceof Error) throw p;
      return p;
    },
  };
  return page;
};
const EVAL_ERROR = new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation\n    at denialProbeInPage');
const HEADER_MESSAGE = (marker) => `bot challenge at ${LIVE_URL}: ${marker} — the live side served an edge interstitial, NOT the page; refusing to measure it as the source. Escalate with --headed (real Chrome with the challenge-solve window); if that is still blocked, the site needs crawl.mjs-class capture (extract's bot-management ladder) and the gate cannot run against it unattended.`;

await checkAsync('gotoLive: an ordinary 200 page returns its response after one probe read — no throw, no stderr', async () => {
  const page = stubPage();
  let resp;
  const lines = await stderrOf(async () => { resp = await gotoLive(page, LIVE_URL, { settleMs: 0 }); });
  assert.equal(resp, page.last);
  assert.deepEqual([page.calls.goto, page.calls.reload, page.calls.evaluate, lines], [1, 0, 1, []]);
  const settled = stubPage();
  await gotoLive(settled, LIVE_URL, { settleMs: 300 });
  assert.deepEqual(settled.calls.waits, [300], 'the probe reads the page after the settle');
});
await checkAsync('gotoLive: a 200 whose page is a denial page throws BotChallengeError — "HTTP 200 denial page — …", origin blocked, --headed; regardless of httpError', async () => {
  for (const [page, opts, marker] of [
    [stubPage({ probes: [SIGNATURE_PAGES['system-down']] }), {}, 'HTTP 200 denial page — "System Down"'],
    [stubPage({ probes: [SIGNATURE_PAGES['access-denied']] }), { httpError: 'measure' }, 'HTTP 200 denial page — "Access Denied" + "Reference #"'],
    [stubPage({ status: 203, probes: [probe({ bytes: 300, headings: ['Access is blocked'] })] }), {}, 'HTTP 203 denial page — 300 B of text under one error heading "Access is blocked"'],
  ]) {
    await assert.rejects(gotoLive(page, LIVE_URL, { settleMs: 0, ...opts }), (e) => {
      assert.equal(e.name, 'BotChallengeError');
      assert.ok(e instanceof Error);
      assert.equal(e.marker, marker);
      assert.equal(e.url, LIVE_URL);
      assert.equal(e.message, `bot challenge at ${LIVE_URL}: ${marker} — origin blocked: the live side served a denial page, NOT the page; refusing to measure it as the source. Escalate with --headed (real Chrome with the challenge-solve window); if that is still blocked, the site needs crawl.mjs-class capture (extract's bot-management ladder) and the gate cannot run against it unattended.`);
      assert.ok(e.message.includes('origin blocked') && e.message.includes('--headed') && !e.message.includes('\n'), 'one line naming the block and the escalation');
      return true;
    });
    assert.deepEqual([page.calls.goto, page.calls.reload, page.calls.evaluate], [1, 0, 1], 'plain headless: one hit, no reload');
  }
});
await checkAsync('gotoLive: an entry status >= 400 is read for a CAPTCHA alone, never for a denial page — a 404 under httpError measure is returned (its warning only), a 404 under throw is a LiveHTTPError', async () => {
  const measured = stubPage({ status: 404, probes: [SIGNATURE_PAGES['access-denied']] });
  let resp;
  const lines = await stderrOf(async () => { resp = await gotoLive(measured, LIVE_URL, { settleMs: 0, httpError: 'measure' }); });
  assert.equal(resp.status(), 404);
  assert.equal(measured.calls.evaluate, 1, 'one look, and its denial text is not the verdict');
  assert.deepEqual(lines, [`[live-session] WARNING: HTTP 404 at ${LIVE_URL} — measuring the error page; flags will reflect it`]);
  const thrown = stubPage({ status: 404, probes: [SIGNATURE_PAGES['access-denied']] });
  await assert.rejects(gotoLive(thrown, LIVE_URL, { settleMs: 0 }), { name: 'LiveHTTPError', status: 404, url: LIVE_URL, expected: null });
  await assert.rejects(gotoLive(Object.assign(stubPage({ status: 410 }), { url: () => LIVE_URL }), LIVE_URL, { settleMs: 0, expectUrl: LIVE_URL }), (e) => e.name === 'LiveHTTPError' && e.expected === LIVE_URL && session.isSourceChange(e));
  assert.equal(thrown.calls.evaluate, 1);
});
// `landings` = what successive page.url() calls return (the last repeats). `chain` = the HTTP redirects before the response.
const landingPage = ({ landings, chain = [], status = 200 }) => {
  const page = stubPage({ status });
  const goto = page.goto;
  let n = 0;
  page.url = () => landings[Math.min(n++, landings.length - 1)];
  const req = (i) => (i < 0 ? null : { url: () => chain[i].url, response: async () => ({ status: () => chain[i].status }), redirectedFrom: () => req(i - 1) });
  page.goto = async (...a) => { const r = await goto(...a); r.request = () => ({ redirectedFrom: () => req(chain.length - 1) }); return r; };
  return page;
};
// A page over time: `urls` = page.url() (the address bar, which history.pushState / replaceState rewrite), `docs` = the
// URL of the document the browser loaded (a meta refresh or a script navigation loads another one; the history API does
// not), `probes` = what the denial probe reads. Index = the number of waits so far (the last repeats). `chain` = the
// HTTP redirects before the response.
const timedPage = ({ urls, docs = urls, chain = [], status = 200, probes = [CLEAN_PROBE] }) => {
  const page = landingPage({ landings: [urls[0]], chain, status });
  const at = (list) => list[Math.min(page.calls.waits.length, list.length - 1)];
  page.url = () => at(urls);
  page.evaluate = async (fn) => {
    if (fn && fn === session.documentUrlInPage) return at(docs);
    assert.equal(fn, session.denialProbeInPage, 'gotoLive only evaluates the denial probe and the document URL');
    page.calls.evaluate += 1;
    return at(probes);
  };
  return page;
};
await checkAsync('gotoLive expectUrl: a landing on another page throws LiveRedirectError { requested, expected, finalUrl, chain } after the navigation, or after the settle (a meta refresh or a script)', async () => {
  const OLD = 'https://www.example.com/old-about'; const NEW = 'https://www.example.com/about';
  const http = landingPage({ landings: [NEW], chain: [{ url: OLD, status: 301 }] });
  await assert.rejects(gotoLive(http, OLD, { settleMs: 0, expectUrl: OLD }), (e) => {
    assert.equal(e.name, 'LiveRedirectError');
    assert.deepEqual([e.requested, e.expected, e.finalUrl, e.chain], [OLD, OLD, NEW, [{ url: OLD, status: 301 }]]);
    assert.match(e.message, /now lands on https:\/\/www\.example\.com\/about, not .*HTTP redirects: 301 https:\/\/www\.example\.com\/old-about/);
    assert.equal(session.isSourceChange(e), true);
    assert.equal(session.sourceChangedLine(e), `SOURCE CHANGED: ${OLD} now ${NEW}`);
    return true;
  });
  assert.equal(http.calls.evaluate, 1, 'the landing is read for a denial page first (one read), then refused');
  const late = timedPage({ urls: [OLD, NEW] });
  await assert.rejects(gotoLive(late, OLD, { settleMs: 50, expectUrl: OLD }), (e) => e.name === 'LiveRedirectError' && e.finalUrl === NEW && e.chain.length === 0 && /no HTTP redirect/.test(e.message));
  assert.deepEqual(late.calls.waits, [50], 'the second check runs after the settle');
  const moved = landingPage({ landings: [NEW], chain: [{ url: OLD, status: 301 }] });
  assert.equal((await gotoLive(moved, OLD, { settleMs: 0, expectUrl: NEW })).status(), 200, 'the recorded target: --expect-url');
});
await checkAsync('gotoLive expectUrl: www., a trailing slash, a fragment, tracking and a server-added query on the same path are the page; no expectUrl compares nothing', async () => {
  const URL0 = 'https://example.com/about';
  for (const landed of ['https://www.example.com/about/', `${URL0}#top`, `${URL0}?utm_source=x`, `${URL0}?lang=en`]) {
    assert.equal((await gotoLive(landingPage({ landings: [landed] }), URL0, { settleMs: 0, expectUrl: URL0 })).status(), 200, landed);
  }
  for (const landed of ['https://example.com/login?next=/about', 'https://other.example/about']) {
    await assert.rejects(gotoLive(landingPage({ landings: [landed] }), URL0, { settleMs: 0, expectUrl: URL0 }), { name: 'LiveRedirectError', finalUrl: landed });
  }
  assert.equal((await gotoLive(landingPage({ landings: ['https://other.example/x'] }), URL0, { settleMs: 0 })).status(), 200, 'without expectUrl: today\'s behaviour');
});
await checkAsync('gotoLive expectUrl: a recorded client-side redirect (meta refresh, script) is not refused before it fires: the requested URL counts until the settle, the recorded landing after it', async () => {
  const OLD = 'https://www.example.com/old-about'; const NEW = 'https://www.example.com/about';
  const meta = timedPage({ urls: [OLD, NEW] });
  assert.equal((await gotoLive(meta, OLD, { settleMs: 50, expectUrl: NEW })).status(), 200, 'lands on the recorded finalUrl after the settle');
  // no settle (stitch-shot, the diff probes, motion-observe): the caller waits, then checks the landing itself
  const unsettled = timedPage({ urls: [OLD, NEW] });
  const entry = await gotoLive(unsettled, OLD, { settleMs: 0, expectUrl: NEW });
  await unsettled.waitForTimeout(1200);
  await session.checkLanding(unsettled, OLD, NEW, entry);
  // the redirect the record holds no longer happens: still on the requested page after the settle
  await assert.rejects(gotoLive(timedPage({ urls: [OLD] }), OLD, { settleMs: 50, expectUrl: NEW }), { name: 'LiveRedirectError', finalUrl: OLD });
  // an HTTP redirect elsewhere is still refused with no settle
  await assert.rejects(gotoLive(timedPage({ urls: ['https://www.example.com/other'], chain: [{ url: OLD, status: 301 }] }), OLD, { settleMs: 0, expectUrl: NEW }), { name: 'LiveRedirectError' });
});
await checkAsync('gotoLive expectUrl: a page that rewrites its own address (history.replaceState / pushState) has not moved: the loaded document is compared, not the address bar', async () => {
  const ABOUT = 'https://www.example.com/about';
  assert.equal((await gotoLive(timedPage({ urls: [ABOUT, 'https://www.example.com/en/about'], docs: [ABOUT] }), ABOUT, { settleMs: 50, expectUrl: ABOUT })).status(), 200, 'an SPA route rewrite');
  const LIST = 'https://www.example.com/news?page=1';
  assert.equal((await gotoLive(timedPage({ urls: [LIST, 'https://www.example.com/news'], docs: [LIST] }), LIST, { settleMs: 50, expectUrl: LIST })).status(), 200, 'a script strips the query');
  const late = timedPage({ urls: [ABOUT, ABOUT], docs: [ABOUT, 'https://www.example.com/elsewhere'] });
  await assert.rejects(gotoLive(late, ABOUT, { settleMs: 50, expectUrl: ABOUT }), { name: 'LiveRedirectError', finalUrl: 'https://www.example.com/elsewhere' }, 'a new document elsewhere is still a move');
});
await checkAsync('gotoLive / checkLanding expectUrl: a vendor wall reached through a redirect is a bot challenge (BotChallengeError, exit 3), not a moved page', async () => {
  const URL0 = 'https://www.example.com/about'; const WALL = 'https://wall.vendor.example/captcha?ref=1';
  const walled = timedPage({ urls: [WALL], chain: [{ url: URL0, status: 302 }], probes: [SIGNATURE_PAGES['access-denied']] });
  await assert.rejects(gotoLive(walled, URL0, { settleMs: 0, expectUrl: URL0 }), (e) => e.name === 'BotChallengeError' && !session.isSourceChange(e));
  // the wall a script navigates to after the load: the caller's own check classifies it the same way
  const late = timedPage({ urls: [URL0, WALL], probes: [CLEAN_PROBE, SIGNATURE_PAGES['access-denied']] });
  const entry = await gotoLive(late, URL0, { settleMs: 0, expectUrl: URL0 });
  await late.waitForTimeout(1200);
  await assert.rejects(session.checkLanding(late, URL0, URL0, entry), { name: 'BotChallengeError' });
});
check('isSourceChange: a redirect, or a 404 / 410 on a live side (expectUrl), is the source changed; a 500, a 404 with no expectUrl, a challenge or a crash is not', () => {
  const http = (status, expected = 'https://example.com/a') => Object.assign(new Error('x'), { name: 'LiveHTTPError', status, url: 'https://example.com/a', expected });
  assert.deepEqual([404, 410, 403, 500].map((st) => session.isSourceChange(http(st))), [true, true, false, false]);
  assert.equal(session.isSourceChange(http(404, null)), false, 'a build side: no expectUrl');
  assert.equal(session.sourceChangedLine(http(410)), 'SOURCE CHANGED: https://example.com/a now HTTP 410');
  assert.equal(session.isSourceChange(Object.assign(new Error('x'), { name: 'BotChallengeError' })), false);
  assert.equal(session.isSourceChange(new Error('boom')), false); assert.equal(session.isSourceChange(null), false);
  assert.equal(session.SOURCE_CHANGED_EXIT, 8);
});
await checkAsync('gotoLive: a probe that fails twice returns the response with ONE "denial-page check skipped" stderr line (retried once after 500 ms) — never a silent pass, never a false denial', async () => {
  const page = stubPage({ probes: [EVAL_ERROR] });
  let resp;
  const lines = await stderrOf(async () => { resp = await gotoLive(page, LIVE_URL, { settleMs: 0 }); });
  assert.equal(resp.status(), 200);
  assert.equal(page.calls.evaluate, 2, 'one retry');
  assert.deepEqual(page.calls.waits, [500]);
  assert.deepEqual(lines, [`[live-session] denial-page check skipped at ${LIVE_URL}: page.evaluate: Execution context was destroyed, most likely because of a navigation`]);
});
await checkAsync('gotoLive solveWindow: a denial page clean after the first reload returns the reloaded response; still denied after 3 reloads, or reloads answered by an edge challenge, it throws; a reload the probe cannot read keeps the denial', async () => {
  const cleared = stubPage({ probes: [SIGNATURE_PAGES['just-a-moment'], CLEAN_PROBE] });
  const resp = await gotoLive(cleared, LIVE_URL, { settleMs: 0, solveWindow: true });
  assert.equal(resp, cleared.last, 'the reloaded response');
  assert.deepEqual([cleared.calls.reload, cleared.calls.evaluate], [1, 2], 'one reload, then clean');
  assert.deepEqual(cleared.calls.waits, [4000]);
  const settled = stubPage({ probes: [SIGNATURE_PAGES['just-a-moment'], CLEAN_PROBE] });
  await gotoLive(settled, LIVE_URL, { settleMs: 250, solveWindow: true });
  assert.deepEqual(settled.calls.waits, [250, 4000, 250], 'each reload is settled like the entry before the re-probe');
  const stuck = stubPage({ probes: [SIGNATURE_PAGES['just-a-moment']] });
  await assert.rejects(gotoLive(stuck, LIVE_URL, { settleMs: 0, solveWindow: true }), { name: 'BotChallengeError', marker: 'HTTP 200 denial page — "Just a moment…"' });
  assert.deepEqual([stuck.calls.reload, stuck.calls.evaluate], [3, 4], 'the 3-attempt window');
  const edge = stubPage({ probes: [SIGNATURE_PAGES['just-a-moment'], CLEAN_PROBE], reload: { status: 403, headers: { server: 'AkamaiGHost' } } });
  await assert.rejects(gotoLive(edge, LIVE_URL, { settleMs: 0, solveWindow: true }), { name: 'BotChallengeError', marker: 'HTTP 200 denial page — "Just a moment…"' });
  assert.deepEqual([edge.calls.reload, edge.calls.evaluate], [3, 1], 'an edge-challenged reload never re-reads the page as cleared');
  const unreadable = stubPage({ probes: [SIGNATURE_PAGES['just-a-moment'], EVAL_ERROR, EVAL_ERROR, CLEAN_PROBE] });
  let out;
  const lines = await stderrOf(async () => { out = await gotoLive(unreadable, LIVE_URL, { settleMs: 0, solveWindow: true }); });
  assert.equal(out, unreadable.last);
  assert.deepEqual([unreadable.calls.reload, unreadable.calls.evaluate], [2, 4], 'the unreadable reload keeps the denial (fail closed); the next clean read clears it');
  assert.deepEqual(lines, [`[live-session] denial-page check skipped at ${LIVE_URL}: page.evaluate: Execution context was destroyed, most likely because of a navigation`]);
});
await checkAsync('gotoLive: the header-marker message is unchanged (botChallengeError builds it) and the page of a header challenge is read for a CAPTCHA alone', async () => {
  const page = stubPage({ status: 403, headers: { server: 'AkamaiGHost' } });
  await assert.rejects(gotoLive(page, LIVE_URL, { settleMs: 0 }), (e) => {
    assert.deepEqual([e.name, e.marker, e.url], ['BotChallengeError', 'HTTP 403 + Akamai edge signature', LIVE_URL]);
    assert.equal(e.message, HEADER_MESSAGE('HTTP 403 + Akamai edge signature'));
    return true;
  });
  assert.equal(page.calls.evaluate, 1);
  const built = session.botChallengeError(LIVE_URL, 'cf-mitigated: challenge');
  assert.deepEqual([built.name, built.marker, built.url, built.message], ['BotChallengeError', 'cf-mitigated: challenge', LIVE_URL, HEADER_MESSAGE('cf-mitigated: challenge')]);
});
await checkAsync('gotoLive: a bot signal in its error path updates the shared host throttle before the error escapes', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-goto-signal-'));
  let clock = 5000;
  const throttle = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pid: 401, pidAlive: () => true };
  const page = stubPage({ status: 403, headers: { server: 'AkamaiGHost' } });
  const lines = await stderrOf(async () => {
    await assert.rejects(gotoLive(page, LIVE_URL, { settleMs: 0, throttle }), { name: 'BotChallengeError' });
  });
  assert.deepEqual(lines, ['[live-session] www.example.com: bot signal seen — one navigation at a time, 2000 ms apart from now on']);
  clock += 1;
  const shared = await session.recordLiveNavigationSuccess(LIVE_URL, { ...throttle, pid: 402 });
  assert.deepEqual([shared.paceMs, shared.maxParallel, shared.signalSeen], [2000, 1, true]);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('gotoLive: a 429 edge challenge already recorded by runLiveNavigation takes exactly one backoff step', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-goto-response-signal-'));
  let clock = 7000;
  const throttle = {
    stateRoot, paceMs: 1000, maxParallel: 2, now: () => { const value = clock; clock += 1; return value; },
    pid: 453, pidAlive: () => true,
  };
  const page = stubPage({ status: 429, headers: { 'cf-mitigated': 'challenge' } });
  await stderrOf(async () => {
    await assert.rejects(gotoLive(page, LIVE_URL, { settleMs: 0, throttle }), { name: 'BotChallengeError' });
  });
  const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
  assert.deepEqual([state.adaptive.paceMs, state.adaptive.signalSeen], [2000, true]);
  assert.equal(page.last.liveSignalRecorded, true);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('gotoLive: a headed challenge that clears still records the observed header signal', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-goto-cleared-signal-'));
  let clock = 6000;
  const throttle = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pid: 451, pidAlive: () => true };
  const page = stubPage({ status: 403, headers: { server: 'AkamaiGHost' }, reload: { status: 200, headers: {} } });
  const wait = page.waitForTimeout;
  page.waitForTimeout = async (ms) => { clock += ms; await wait(ms); };
  let response;
  const lines = await stderrOf(async () => {
    response = await gotoLive(page, LIVE_URL, { settleMs: 0, solveWindow: true, throttle });
  });
  assert.equal(response.status(), 200);
  assert.deepEqual(lines, ['[live-session] www.example.com: bot signal seen — one navigation at a time, 2000 ms apart from now on']);
  clock += 1;
  const shared = await session.recordLiveNavigationSuccess(LIVE_URL, { ...throttle, pid: 452 });
  assert.deepEqual([shared.paceMs, shared.maxParallel, shared.signalSeen], [2000, 1, true]);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('gotoLive: an unavailable shared throttle does not shorten a denial-page solve window or alter its BotChallengeError', async () => {
  session.resetLivePacing();
  const root = mkdtempSync(join(tmpdir(), 'live-goto-signal-error-'));
  const stateRoot = join(root, 'not-a-directory');
  writeFileSync(stateRoot, 'occupied');
  const page = stubPage({ probes: [SIGNATURE_PAGES['system-down']] });
  const lines = await stderrOf(async () => {
    await assert.rejects(gotoLive(page, LIVE_URL, {
      settleMs: 0, solveWindow: true,
      throttle: { stateRoot, paceMs: 0, maxParallel: 0, now: () => 1000 },
    }), (error) => {
      assert.equal(error.name, 'BotChallengeError');
      assert.equal(error.marker, 'HTTP 200 denial page — "System Down"');
      assert.equal(error.cause, undefined);
      assert.ok(!error.message.includes('throttle'), error.message);
      return true;
    });
  });
  assert.equal(page.calls.reload, 3, 'the solve window runs to its end');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[live-session\] WARNING: shared throttle unavailable for www\.example\.com: .+ — proceeding unthrottled$/);
  rmSync(root, { recursive: true, force: true });
});

// ---- the consent candidates, isLiveHttpUrl, defaultWaitUntil -------------------------------------------------------
check('consent candidates: OneTrust first, the cmp-prefixed and other common consent managers present, text fallbacks last, no duplicates', () => {
  const c = session.CONSENT_CANDIDATES;
  assert.ok(Array.isArray(c) && c.length >= 9, `${c.length} candidates`);
  assert.equal(c[0], '#onetrust-accept-btn-handler');
  for (const sel of ['#cmpwelcomebtnyes', '.cmpboxbtnyes', '#cmpbntyestxt']) assert.ok(c.includes(sel), `${sel} is a candidate`);
  for (const sel of ['.ch2-allow-all-btn', '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll', '#didomi-notice-agree-button', '[data-testid="uc-accept-all-button"]', '.osano-cm-accept-all', '#truste-consent-button', '.cky-btn-accept', '#cc-main [data-role="all"]']) assert.ok(c.includes(sel), `${sel} is a candidate`);
  const isText = (sel) => /^button:(has-text|text-matches)\(/.test(sel) || sel.startsWith('[data-testid*=');
  const firstText = c.findIndex(isText);
  assert.ok(firstText > 0 && c.slice(firstText).every(isText), 'vendor id/class selectors all before the text fallbacks');
  const allowAll = c.findIndex((sel) => sel.startsWith('button:text-matches(') && /allow all/.test(sel));
  assert.ok(allowAll > 0, 'the "Allow all" label some managers use is a text fallback');
  assert.ok(!c.includes('button:has-text("Allow all")'), '"Allow all" is never a :has-text substring (it would match "Disallow all")');
  assert.ok(allowAll < c.indexOf('button:has-text("Accept")'), '"Allow all" before the bare "Accept" substring ("Accept only necessary")');
  assert.equal(new Set(c).size, c.length, 'no duplicate candidate');
  assert.ok(c.every((sel) => typeof sel === 'string' && sel.trim() === sel && sel.length), 'every candidate is a trimmed selector string');
});
check('isLiveHttpUrl: live http(s) only — never localhost, loopback, file: or garbage', () => {
  assert.equal(session.isLiveHttpUrl('https://www.example.com/page'), true);
  assert.equal(session.isLiveHttpUrl('http://example.org'), true);
  for (const u of ['http://localhost:8791/x.html', 'http://127.0.0.1:8791/', 'http://[::1]/', 'http://0.0.0.0/', 'file:///tmp/x.html', 'not a url', '']) assert.equal(session.isLiveHttpUrl(u), false, u);
});
check('defaultWaitUntil: networkidle for local and EDS origins, domcontentloaded for other live sites', () => {
  assert.equal(session.defaultWaitUntil('http://localhost:8791/x.html'), 'networkidle');
  assert.equal(session.defaultWaitUntil('https://main--site--org.aem.page/'), 'networkidle');
  assert.equal(session.defaultWaitUntil('https://main--site--org.hlx.live/'), 'networkidle');
  assert.equal(session.defaultWaitUntil('https://www.example.com/'), 'domcontentloaded');
});

await checkAsync('gotoLive: a localhost or loopback URL is never probed for a denial page — no vendor wall serves there, so a tiny build page under an error heading is returned as the page', async () => {
  for (const url of ['http://localhost:8791/404.html', 'http://127.0.0.1:3000/', 'http://[::1]/x']) {
    const page = stubPage({ probes: [SIGNATURE_PAGES['system-down']] });
    let resp;
    const lines = await stderrOf(async () => { resp = await gotoLive(page, url, { settleMs: 0 }); });
    assert.equal(resp, page.last, url);
    assert.deepEqual([page.calls.goto, page.calls.evaluate, lines], [1, 0, []], `${url}: one hit, no probe, nothing on stderr`);
  }
});

// ---- per-host pacing of live navigations -----------------------------------------------------------------------------
check('livePaceMs: STARDUST_LIVE_PACE_MS as a non-negative integer — unset, empty, negative or unparsable → 1000; 0 disables; fractions floored', () => {
  assert.equal(session.LIVE_PACE_MS_DEFAULT, 1000);
  for (const [v, want] of [[undefined, 1000], ['', 1000], ['  ', 1000], ['0', 0], ['13000', 13000], ['2500.7', 2500], ['abc', 1000], ['-5', 1000], ['Infinity', 1000]]) {
    assert.equal(session.livePaceMs(v === undefined ? {} : { STARDUST_LIVE_PACE_MS: v }), want, String(v));
  }
  assert.equal(session.livePaceMs(), 0, 'this test file disabled it through the environment');
});
check('paceSlot (pure): a free host → no wait, the next free time one pace later; a busy host → wait until it is free; a pace of 0 or garbage never waits', () => {
  assert.deepEqual(session.paceSlot(undefined, 1000, 2000), { wait: 0, nextFree: 3000 }, 'never navigated');
  assert.deepEqual(session.paceSlot(3000, 1000, 2000), { wait: 2000, nextFree: 5000 }, 'busy until 3000');
  assert.deepEqual(session.paceSlot(3000, 2500, 2000), { wait: 500, nextFree: 5000 });
  assert.deepEqual(session.paceSlot(3000, 4000, 2000), { wait: 0, nextFree: 6000 }, 'free again');
  assert.deepEqual(session.paceSlot(3000, 1000, 0), { wait: 0, nextFree: 1000 }, '0 disables');
  for (const pace of [-1, NaN, undefined, null, 'x']) assert.deepEqual(session.paceSlot(3000, 1000, pace), { wait: 0, nextFree: 1000 }, String(pace));
  assert.deepEqual(session.paceSlot(NaN, 1000, 2000), { wait: 0, nextFree: 3000 }, 'a garbage nextFree is a free host');
});
check('live throttle settings: parallel, total wait and state TTL use non-negative environment values, and STARDUST_LIVE_STATE=0 disables the jar', () => {
  assert.equal(session.LIVE_MAX_PARALLEL_DEFAULT, 2);
  assert.equal(session.LIVE_MAX_WAIT_MS_DEFAULT, 300000);
  assert.equal(session.LIVE_LEASE_MS_DEFAULT, 120000);
  assert.equal(session.LIVE_WAITER_STALE_MS, 60000);
  assert.equal(session.LIVE_STATE_TTL_MS_DEFAULT, 12 * 60 * 60 * 1000);
  for (const [v, want] of [[undefined, 2], ['', 2], ['0', 0], ['3', 3], ['2.9', 2], ['bad', 2], ['-1', 2]]) {
    assert.equal(session.liveMaxParallel(v === undefined ? {} : { STARDUST_LIVE_MAX_PARALLEL: v }), want, String(v));
  }
  for (const [v, want] of [[undefined, 12 * 60 * 60 * 1000], ['0', 0], ['9000', 9000], ['bad', 12 * 60 * 60 * 1000]]) {
    assert.equal(session.liveStateTtlMs(v === undefined ? {} : { STARDUST_LIVE_STATE_TTL_MS: v }), want, String(v));
  }
  for (const [v, want] of [[undefined, 300000], ['', 300000], ['0', 0], ['4500', 4500], ['7.9', 7], ['bad', 300000], ['-1', 300000]]) {
    assert.equal(session.liveMaxWaitMs(v === undefined ? {} : { STARDUST_LIVE_MAX_WAIT_MS: v }), want, String(v));
  }
  assert.equal(session.liveStateEnabled({}), true);
  assert.equal(session.liveStateEnabled({ STARDUST_LIVE_STATE: '0' }), false);
});
await checkAsync('adaptive throttle: each later bot signal climbs 1000 → 2000 → 4000 → 8000 → 15000, the cap adds no step, and parallelism stays at one', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-adaptive-ladder-'));
  let clock = 1000;
  const options = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pid: 101, pidAlive: () => true };
  const states = [];
  const lines = await stderrOf(async () => {
    states.push(await session.recordLiveBotSignal(LIVE_URL, options));
    const concurrent = await session.recordLiveBotSignal(LIVE_URL, options);
    assert.deepEqual([concurrent.paceMs, concurrent.backedOff], [2000, false], 'a signal observed before the prior step took effect is folded into it');
    clock += 1;
    for (let i = 0; i < 4; i += 1) {
      states.push(await session.recordLiveBotSignal(LIVE_URL, options));
      clock += 1;
    }
  });
  assert.deepEqual(states.map((s) => [s.paceMs, s.maxParallel, s.backedOff]), [
    [2000, 1, true], [4000, 1, true], [8000, 1, true], [15000, 1, true], [15000, 1, false],
  ]);
  assert.deepEqual(lines, [2000, 4000, 8000, 15000].map((pace) => `[live-session] www.example.com: bot signal seen — one navigation at a time, ${pace} ms apart from now on`));
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('adaptive throttle: a concurrent signal extends Retry-After without taking a second pace step', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-adaptive-concurrent-hold-'));
  const options = {
    stateRoot, paceMs: 1000, maxParallel: 2, now: () => 1000, pid: 102, pidAlive: () => true,
  };
  await stderrOf(() => session.recordLiveBotSignal(LIVE_URL, { ...options, retryAfterMs: 2000 }));
  const state = await session.recordLiveBotSignal(LIVE_URL, { ...options, retryAfterMs: 10000 });
  assert.deepEqual([state.paceMs, state.backedOff, state.holdUntil], [2000, false, 11000]);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('adaptive throttle: configured parallelism is the fresh ceiling, configured pace is the floor, and recovery halves pace once after 50 consecutive successes', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-adaptive-pinned-'));
  let clock = 2000;
  const options = { stateRoot, paceMs: 3000, maxParallel: 4, now: () => clock, pid: 201, pidAlive: () => true };
  let state = await session.recordLiveNavigationSuccess(LIVE_URL, options);
  assert.deepEqual([state.paceMs, state.maxParallel, state.signalSeen, state.successes], [3000, 4, false, 1], 'fresh pinned limits');
  await stderrOf(async () => {
    state = await session.recordLiveBotSignal(LIVE_URL, options);
    clock += 1;
    state = await session.recordLiveBotSignal(LIVE_URL, options);
  });
  assert.deepEqual([state.paceMs, state.maxParallel, state.successes], [12000, 1, 0], 'the floor doubles and the signal resets successes');
  clock += 1;
  for (let i = 0; i < 49; i += 1) state = await session.recordLiveNavigationSuccess(LIVE_URL, options);
  assert.deepEqual([state.paceMs, state.maxParallel, state.successes], [12000, 1, 49]);
  state = await session.recordLiveNavigationSuccess(LIVE_URL, options);
  assert.deepEqual([state.paceMs, state.maxParallel, state.successes], [6000, 1, 0], 'the fiftieth success halves once');
  for (let i = 0; i < 50; i += 1) state = await session.recordLiveNavigationSuccess(LIVE_URL, options);
  assert.deepEqual([state.paceMs, state.maxParallel, state.successes, state.signalSeen], [3000, 1, 0, true], 'recovery never crosses the configured floor; parallelism waits one more window');
  for (let i = 0; i < 49; i += 1) state = await session.recordLiveNavigationSuccess(LIVE_URL, options);
  assert.deepEqual([state.maxParallel, state.signalSeen], [1, true]);
  const lines = await stderrOf(async () => { state = await session.recordLiveNavigationSuccess(LIVE_URL, options); });
  assert.deepEqual([state.paceMs, state.maxParallel, state.successes, state.signalSeen, state.recovered], [3000, 4, 0, false, true], 'with the pace at the floor, the next window restores the configured parallelism');
  assert.deepEqual(lines, ['[live-session] www.example.com: 50 clean navigations at 3000 ms — 4 in flight again']);
  clock += 1;
  await stderrOf(async () => { state = await session.recordLiveBotSignal(LIVE_URL, options); });
  assert.deepEqual([state.paceMs, state.maxParallel, state.signalSeen], [6000, 1, true], 'a new signal backs off again');
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('adaptive throttle: a host\'s backoff is forgotten STARDUST_LIVE_STATE_TTL_MS after its last signal (0 keeps it); a fresh run starts at the configured limits', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-adaptive-ttl-'));
  let clock = 10000;
  const base = { stateRoot, paceMs: 1000, maxParallel: 2, pid: 501, pidAlive: () => true };
  await session.recordLiveNavigationSuccess(LIVE_URL, { ...base, now: () => clock });
  clock += 1;
  await stderrOf(() => session.recordLiveBotSignal(LIVE_URL, { ...base, now: () => clock, retryAfterMs: 2000 }));
  clock += 1;
  let state = await session.recordLiveNavigationSuccess(LIVE_URL, { ...base, now: () => clock, adaptiveTtlMs: 5000 });
  assert.deepEqual([state.paceMs, state.maxParallel, state.signalSeen, state.holdUntil], [2000, 1, true, 12001], 'within the TTL the backoff and hold remain');
  clock += 5001;
  state = await session.recordLiveNavigationSuccess(LIVE_URL, { ...base, now: () => clock, adaptiveTtlMs: 0 });
  assert.deepEqual([state.paceMs, state.maxParallel, state.signalSeen, state.holdUntil], [2000, 1, true, 12001], 'TTL 0 keeps the backoff and hold');
  state = await session.recordLiveNavigationSuccess(LIVE_URL, { ...base, now: () => clock, adaptiveTtlMs: 5000 });
  assert.deepEqual([state.paceMs, state.maxParallel, state.signalSeen, state.successes, state.holdUntil], [1000, 2, false, 1, null], 'past the TTL the host starts fresh');
  const reset = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
  assert.equal(reset.adaptive.answered, true, 'the post-expiry success answers the fresh run');
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('adaptive throttle: a signal recorded by one process is visible to another process sharing the state root', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-adaptive-shared-'));
  let clock = 3000;
  await stderrOf(() => session.recordLiveBotSignal(LIVE_URL, {
    stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pid: 301, pidAlive: () => true,
  }));
  clock += 1;
  const seen = await session.recordLiveNavigationSuccess(LIVE_URL, {
    stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pid: 302, pidAlive: () => true,
  });
  assert.deepEqual([seen.paceMs, seen.maxParallel, seen.signalSeen, seen.successes], [2000, 1, true, 1]);
  rmSync(stateRoot, { recursive: true, force: true });
});
check('liveThrottleDecision (pure): pace and slots both gate starts, 0 disables either gate, and ticket order is fair', () => {
  const waiters = [
    { id: 'first', pid: 10, ticket: 1, queuedAt: 900 },
    { id: 'second', pid: 11, ticket: 2, queuedAt: 901 },
  ];
  const busy = { lastStart: 500, nextTicket: 3, waiters, active: [{ id: 'active', pid: 12, startedAt: 500 }] };
  let d = session.liveThrottleDecision(busy, 'second', 1000, { paceMs: 2000, maxParallel: 1 });
  assert.deepEqual([d.canStart, d.waitMs], [false, 100], 'a later ticket cannot pass the head');
  d = session.liveThrottleDecision(busy, 'first', 1000, { paceMs: 2000, maxParallel: 1 });
  assert.deepEqual([d.canStart, d.waitMs], [false, 1500], 'both a full slot and the pace block the head');
  d = session.liveThrottleDecision({ ...busy, active: [] }, 'first', 2500, { paceMs: 2000, maxParallel: 1 });
  assert.equal(d.canStart, true);
  assert.deepEqual(d.state.waiters.map((w) => w.id), ['second']);
  assert.deepEqual(d.state.active.map((a) => a.id), ['first']);
  assert.equal(d.state.lastStart, 2500);
  d = session.liveThrottleDecision(busy, 'first', 1000, { paceMs: 0, maxParallel: 0 });
  assert.equal(d.canStart, true, 'both gates disabled');
  assert.equal(d.state.adaptive.holdUntil, null, 'older state without hold fields is normalized');
  assert.equal(d.state.adaptive.answered, false, 'older state is not treated as an answer');
  assert.ok(!d.state.active.some((a) => a.id === 'first'), 'a disabled slot cap adds no lease');
  d = session.liveThrottleDecision({ ...busy, active: [] }, 'first', 1000, { paceMs: 2000, maxParallel: 0 });
  assert.deepEqual([d.canStart, d.waitMs], [false, 1500], 'pace remains enabled');
  d = session.liveThrottleDecision(busy, 'first', 1000, { paceMs: 0, maxParallel: 2 });
  assert.equal(d.canStart, true, 'a second slot is available');
});
check('liveThrottleDecision (pure): a missing waiter re-queues, waiting heartbeats, and a granted lease expires', () => {
  const missing = session.liveThrottleDecision({ nextTicket: 1, waiters: [], active: [] }, 'lost', 1000, { pollMs: 25 });
  assert.deepEqual([missing.canStart, missing.requeue, missing.waitMs], [false, true, 25]);

  const waiting = session.liveThrottleDecision({
    lastStart: 1000,
    nextTicket: 2,
    waiters: [{ id: 'waiting', pid: 10, ticket: 1, queuedAt: 900 }],
    active: [],
  }, 'waiting', 1500, { paceMs: 1000, maxParallel: 1 });
  assert.equal(waiting.canStart, false);
  assert.equal(waiting.state.waiters[0].seenAt, 1500);

  const granted = session.liveThrottleDecision({
    nextTicket: 2,
    waiters: [{ id: 'granted', pid: 10, ticket: 1, queuedAt: 900 }],
    active: [],
  }, 'granted', 2000, { paceMs: 0, maxParallel: 1, leaseMs: 3000 });
  assert.equal(granted.canStart, true);
  assert.equal(granted.state.active[0].expiresAt, 5000);
});
check('tryAcquireLiveLock: an atomic mkdir lock excludes a live owner and reclaims a dead or older-than-60-second owner', () => {
  const root = mkdtempSync(join(tmpdir(), 'live-lock-'));
  const hostDir = join(root, 'www.example.com');
  const seedLock = (token, createdAt) => {
    mkdirSync(join(hostDir, 'throttle.lock', token), { recursive: true });
    writeFileSync(join(hostDir, 'throttle.lock', token, 'owner.json'), JSON.stringify({ pid: 40, createdAt, token }));
  };
  seedLock('first-owner', 1000);
  assert.equal(session.tryAcquireLiveLock(hostDir, { now: () => 2000, pid: 41, pidAlive: () => true }), null, 'live, recent owner keeps the lock');
  const dead = session.tryAcquireLiveLock(hostDir, { now: () => 2000, pid: 41, pidAlive: () => false });
  assert.ok(dead && dead.reclaimed, 'dead owner reclaimed');
  dead.release();
  seedLock('second-owner', 1000);
  const old = session.tryAcquireLiveLock(hostDir, { now: () => 62001, pid: 41, pidAlive: () => true });
  assert.ok(old && old.reclaimed, 'owner older than 60 seconds reclaimed even while its pid is alive');
  old.release();

  const prior = session.tryAcquireLiveLock(hostDir, { now: () => 70000, pid: 41, pidAlive: () => true });
  rmSync(join(hostDir, 'throttle.lock'), { recursive: true, force: true });
  const replacement = session.tryAcquireLiveLock(hostDir, { now: () => 70001, pid: 42, pidAlive: () => true });
  prior.release();
  assert.equal(session.tryAcquireLiveLock(hostDir, { now: () => 70002, pid: 43, pidAlive: () => true }), null, 'an expired owner cannot remove its replacement');
  replacement.release();
  rmSync(root, { recursive: true, force: true });
});
await checkAsync('runLiveNavigation: the on-disk queue allows one in-flight navigation, preserves waiter order, and starts consecutive navigations one pace apart under a fake clock', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-throttle-'));
  let slotClock = 1000;
  const pendingSleeps = [];
  const page = { waitForTimeout: (ms) => new Promise((resolve) => { pendingSleeps.push({ ms, resolve }); }) };
  const order = [];
  let releaseFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
  const opts = { stateRoot, paceMs: 0, maxParallel: 1, pollMs: 1, now: () => slotClock };
  let work;
  const linesPromise = stderrOf(async () => {
    const first = session.runLiveNavigation(page, 'https://www.example.com/one', async () => { order.push('first'); await firstGate; return 1; }, opts);
    const second = session.runLiveNavigation(page, 'https://www.example.com/two', async () => { order.push('second'); return 2; }, opts);
    const third = session.runLiveNavigation(page, 'https://www.example.com/three', async () => { order.push('third'); return 3; }, opts);
    work = [first, second, third];
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    assert.deepEqual(order, ['first'], 'one slot in flight');
    releaseFirst();
    let completed = false;
    const results = Promise.all(work).then((values) => { completed = true; return values; });
    for (let turn = 0; turn < 100 && !completed; turn += 1) {
      await Promise.resolve();
      for (const sleep of pendingSleeps.splice(0)) { slotClock += sleep.ms; sleep.resolve(); }
    }
    assert.ok(completed, 'all queued work completes under the injected clock');
    assert.deepEqual(await results, [1, 2, 3]);
  });
  await linesPromise;
  assert.deepEqual(order, ['first', 'second', 'third'], 'ticket order');

  let clock = 1000;
  const waits = [];
  const fakePage = { waitForTimeout: async (ms) => { waits.push(ms); clock += ms; } };
  const paceOpts = { stateRoot: mkdtempSync(join(tmpdir(), 'live-pace-')), paceMs: 13000, maxParallel: 1, now: () => clock };
  await stderrOf(async () => {
    await session.runLiveNavigation(fakePage, 'https://pace.example.com/one', async () => 1, paceOpts);
    await session.runLiveNavigation(fakePage, 'https://pace.example.com/two', async () => 2, paceOpts);
  });
  assert.deepEqual(waits, [13000]);
  rmSync(stateRoot, { recursive: true, force: true });
  rmSync(paceOpts.stateRoot, { recursive: true, force: true });
});
await checkAsync('runLiveNavigation: 429 Retry-After seconds records one signal, marks the response, and holds the next start', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-retry-after-seconds-'));
  let clock = 1000;
  const waits = [];
  const page = { waitForTimeout: async (ms) => { waits.push(ms); clock += ms; } };
  const options = {
    stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pid: 601, pidAlive: () => true,
  };
  const response = { status: () => 429, headers: () => ({ 'retry-after': '2' }) };
  const lines = await stderrOf(async () => {
    assert.equal(await session.runLiveNavigation(page, LIVE_URL, async () => response, options), response);
  });
  const stateFile = join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json');
  let state = JSON.parse(readFileSync(stateFile, 'utf8'));
  assert.deepEqual([state.adaptive.signalSeen, state.adaptive.paceMs, state.adaptive.holdUntil], [true, 2000, 3000]);
  assert.equal(response.liveSignalRecorded, true);
  assert.deepEqual(lines, ['[live-session] www.example.com: bot signal seen — one navigation at a time, 2000 ms apart from now on (Retry-After 2 s honoured)']);
  await stderrOf(() => session.runLiveNavigation(page, `${LIVE_URL}next`, async () => ({ status: () => 200, headers: () => ({}) }), options));
  assert.ok(waits.reduce((sum, ms) => sum + ms, 0) >= 2000, `waited ${waits.join('+')} ms`);
  assert.ok(clock >= 3000, `started at ${clock}`);
  state = JSON.parse(readFileSync(stateFile, 'utf8'));
  assert.equal(state.adaptive.holdUntil, 3000);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('runLiveNavigation: Retry-After holds still apply when pace and parallel limits are disabled', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-retry-after-only-'));
  let clock = 1000;
  const waits = [];
  const page = { waitForTimeout: async (ms) => { waits.push(ms); clock += ms; } };
  const options = {
    stateRoot, paceMs: 0, maxParallel: 0, now: () => clock, pid: 604, pidAlive: () => true,
  };
  await session.recordLiveBotSignal(LIVE_URL, { ...options, retryAfterMs: 2000 });
  clock += 1;
  await session.runLiveNavigation(page, LIVE_URL, async () => 1, options);
  assert.ok(waits.reduce((sum, ms) => sum + ms, 0) >= 1999, `waited ${waits.join('+')} ms`);
  assert.ok(clock >= 3000);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('runLiveNavigation: Retry-After HTTP-date is relative to now and values above 120 seconds are capped', async () => {
  for (const [label, header, expected] of [
    ['date', new Date(Date.UTC(2026, 0, 1, 0, 0, 5)).toUTCString(), 5000],
    ['past', new Date(Date.UTC(2025, 11, 31, 23, 59, 59)).toUTCString(), 0],
    ['cap', '999', session.LIVE_RETRY_AFTER_MAX_MS],
    ['huge', '9'.repeat(400), session.LIVE_RETRY_AFTER_MAX_MS],
    ['fraction', '0.5', 500],
  ]) {
    const stateRoot = mkdtempSync(join(tmpdir(), `live-retry-after-${label}-`));
    const clock = Date.UTC(2026, 0, 1, 0, 0, 0);
    const options = {
      stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pid: 602, pidAlive: () => true,
    };
    const response = { status: () => 429, headers: () => ({ 'Retry-After': header }) };
    await stderrOf(() => session.runLiveNavigation({ waitForTimeout: async () => {} }, LIVE_URL, async () => response, options));
    const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.equal(state.adaptive.holdUntil, clock + expected, label);
    assert.equal(state.adaptive.answered, false, 'a response signal is not a success');
    rmSync(stateRoot, { recursive: true, force: true });
  }
});
await checkAsync('runLiveNavigation: negative and non-date Retry-After values never become date holds', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-invalid-retry-after-'));
  try {
    for (const header of ['-1', '-10', '+1', '1e3', 'tomorrow', '']) {
      const url = `https://retry-${encodeURIComponent(header || 'empty').replace(/%/g, '')}.example.com/`;
      const options = { stateRoot, paceMs: 0, maxParallel: 0, now: () => 1000 };
      await session.runLiveNavigation({}, url, async () => ({
        status: () => 429, headers: () => ({ 'retry-after': header }),
      }), options);
      const state = JSON.parse(readFileSync(join(session.liveHostStateDir(url, { stateRoot }), 'throttle.json'), 'utf8'));
      assert.equal(state.adaptive.holdUntil, null, header);
    }
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('runLiveNavigation: local origins never create throttle state for response signals', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-local-signals-'));
  try {
    for (const url of ['http://localhost/', 'http://localhost./', 'http://app.localhost/', 'http://127.0.0.2/',
      'http://127.255.255.255/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/']) {
      assert.equal(session.isLiveHttpUrl(url), false, url);
      for (const status of [429, 503]) {
        const response = { status: () => status, headers: () => ({ 'retry-after': '3' }) };
        assert.equal(await session.runLiveNavigation({}, url, async () => response, {
          stateRoot, paceMs: 1000, maxParallel: 2, now: () => 1000,
        }), response);
        assert.equal(response.liveSignalRecorded, undefined, url);
      }
    }
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('runLiveNavigation: a redirect to a local response origin cannot signal the requested live host', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-local-redirect-signal-'));
  try {
    for (const status of [429, 503]) {
      const response = { status: () => status, headers: () => ({ 'retry-after': '3' }), url: () => 'http://127.0.0.2/' };
      await stderrOf(() => session.runLiveNavigation({}, LIVE_URL, async () => response, {
        stateRoot, paceMs: 0, maxParallel: 1, now: () => 1000,
      }));
      const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
      assert.equal(state.adaptive.signalSeen, false);
      assert.equal(response.liveSignalRecorded, undefined);
      const page = stubPage({ status, headers: { 'cf-mitigated': 'challenge' } });
      page.goto = async () => ({ ...response, headers: () => ({ 'cf-mitigated': 'challenge' }) });
      await stderrOf(() => assert.rejects(gotoLive(page, LIVE_URL, {
        settleMs: 0, throttle: { stateRoot, paceMs: 0, maxParallel: 1, now: () => 1000 },
      }), { name: 'BotChallengeError' }));
      const afterChallenge = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
      assert.equal(afterChallenge.adaptive.signalSeen, false, 'the application layer observes the response origin guard');
    }
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('runLiveNavigation: a status-only 429 stub still records a signal', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-status-only-signal-'));
  try {
    const response = { status: () => 429 };
    await stderrOf(() => session.runLiveNavigation({}, LIVE_URL, async () => response, {
      stateRoot, paceMs: 0, maxParallel: 0, now: () => 1000,
    }));
    const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.equal(state.adaptive.signalSeen, true);
    assert.equal(response.liveSignalRecorded, true);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('gotoLive: an immutable 429 response preserves the challenge error and records one step', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-frozen-response-'));
  try {
    let clock = 1000;
    const response = Object.freeze({ status: () => 429, headers: () => ({ 'cf-mitigated': 'challenge' }), url: () => LIVE_URL });
    const page = stubPage();
    page.goto = async () => response;
    await stderrOf(async () => {
      await assert.rejects(gotoLive(page, LIVE_URL, {
        settleMs: 0, throttle: { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock++ },
      }), { name: 'BotChallengeError' });
    });
    const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.equal(state.adaptive.paceMs, 2000);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('runLiveNavigation: reusing one response object does not count the signal twice', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-reused-response-'));
  try {
    let clock = 1000;
    const response = { status: () => 429, headers: () => ({}) };
    const page = { waitForTimeout: async (ms) => { clock += ms; } };
    const options = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock };
    await stderrOf(async () => {
      await session.runLiveNavigation(page, LIVE_URL, async () => response, options);
      clock += 1;
      await session.runLiveNavigation(page, LIVE_URL, async () => response, options);
    });
    const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.equal(state.adaptive.paceMs, 2000);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('runLiveNavigation: every process observes a hold, pace, lease expiry and the slot ceiling', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-hold-interactions-'));
  try {
    let clock = 1000;
    const options = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pidAlive: () => true };
    await stderrOf(() => session.recordLiveBotSignal(LIVE_URL, { ...options, pid: 10, retryAfterMs: 4000 }));
    const stateFile = join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json');
    const held = JSON.parse(readFileSync(stateFile, 'utf8'));
    held.lastStart = 4000;
    held.active = [{ id: 'other', pid: 20, startedAt: 1000, expiresAt: 5500 }];
    writeFileSync(stateFile, JSON.stringify(held));
    const starts = [];
    const page = { waitForTimeout: async (ms) => { assert.ok(ms > 0); clock += ms; } };
    await stderrOf(async () => {
      await session.runLiveNavigation(page, LIVE_URL, async () => { starts.push(clock); }, { ...options, pid: 30 });
      await session.runLiveNavigation(page, LIVE_URL, async () => { starts.push(clock); }, { ...options, pid: 40 });
    });
    assert.deepEqual(starts, [6000, 8000], 'the shared hold and pace block both processes; the expired lease clears');
    clock += 1;
    await stderrOf(() => session.recordLiveBotSignal(LIVE_URL, { ...options, retryAfterMs: 10000 }));
    const before = JSON.parse(readFileSync(stateFile, 'utf8'));
    const response = { status: () => 200, headers: () => ({}) };
    let startedAt;
    const lines = await stderrOf(async () => {
      assert.equal(await session.runLiveNavigation(page, LIVE_URL, async () => { startedAt = clock; return response; }, {
        ...options, maxWaitMs: 50,
      }), response);
    });
    assert.equal(startedAt, 8051, 'a shorter slot ceiling intentionally proceeds before the hold expires');
    const after = JSON.parse(readFileSync(stateFile, 'utf8'));
    assert.deepEqual(after.waiters, []);
    assert.deepEqual(after.active, []);
    assert.equal(after.adaptive.holdUntil, before.adaptive.holdUntil, 'the ceiling does not erase another process hold');
    assert.ok(lines.some((line) => line.includes('proceeding without one')));
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('gotoLive: a clean navigation after a hold counts toward recovery', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-hold-success-'));
  try {
    let clock = 1000;
    const throttle = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock };
    await stderrOf(() => session.recordLiveBotSignal(LIVE_URL, { ...throttle, retryAfterMs: 2000 }));
    const page = stubPage();
    page.waitForTimeout = async (ms) => { clock += ms; };
    await stderrOf(() => gotoLive(page, LIVE_URL, { settleMs: 0, throttle }));
    const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.equal(clock, 3000);
    assert.equal(state.adaptive.successes, 1);
    assert.equal(state.adaptive.answered, true);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('adaptive throttle: our own pages refuse nobody: a load that ran out of time there slows nothing down, an answer that asks for less does; a source hosted there is a source', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-own-')); const dir = mkdtempSync(join(tmpdir(), 'own-project-')); const was = process.cwd(); const OURS = 'https://main--x--y.aem.page/a';
  const options = { stateRoot, paceMs: 1000, maxParallel: 2 }; const page = { waitForTimeout: async () => {} }; const late = async () => { throw Object.assign(new Error('page.goto: Timeout 60000ms exceeded.'), { name: 'TimeoutError' }); };
  const pace = (url) => { try { return JSON.parse(readFileSync(join(session.liveHostStateDir(url, { stateRoot }), 'throttle.json'), 'utf8')).adaptive; } catch { return {}; } };
  mkdirSync(join(dir, 'stardust')); fs.writeFileSync(join(dir, 'stardust/state.json'), JSON.stringify({ site: { originUrl: 'https://main--shop--z.aem.live/' } })); process.chdir(dir);
  try {
    await stderrOf(async () => {
      for (const url of [OURS, 'https://main--shop--z.aem.live/b']) { await session.recordLiveNavigationSuccess(url, options); for (let n = 0; n < 2; n += 1) await assert.rejects(session.runLiveNavigation(page, url, late, { ...options, paceMs: 1 }), /Timeout/); await session.recordLiveBotSignal(url, options); }
      assert.ok(!pace(OURS).signalSeen, JSON.stringify(pace(OURS))); assert.equal(pace('https://main--shop--z.aem.live/b').signalSeen, true);
      await session.runLiveNavigation(page, OURS, async () => ({ url: () => OURS, status: () => 429, headers: () => ({}) }), options);
    });
    assert.equal(pace(OURS).signalSeen, true); assert.equal(pace(OURS).paceMs, 2000);
  } finally { process.chdir(was); rmSync(stateRoot, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true }); }
});
await checkAsync('adaptive throttle: TTL expiry clears answered and hold before transport classification', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-answered-ttl-'));
  try {
    let clock = 1000;
    const options = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, adaptiveTtlMs: 5000 };
    await session.recordLiveNavigationSuccess(LIVE_URL, options);
    clock += 1;
    await stderrOf(() => session.recordLiveBotSignal(LIVE_URL, { ...options, retryAfterMs: 10000 }));
    clock = 6002;
    const result = await session.recordLiveBotSignal(LIVE_URL, { ...options, kind: 'transport' });
    assert.equal(result.signalSeen, false);
    assert.equal(result.holdUntil, null);
    const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.equal(state.adaptive.answered, false);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('shared throttle: warning deduplication is per host and resetLivePacing clears it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-warning-reset-'));
  try {
    session.resetLivePacing();
    const stateRoot = join(root, 'blocked');
    writeFileSync(stateRoot, 'occupied');
    const options = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => 1000 };
    const lines = await stderrOf(async () => {
      await session.recordLiveBotSignal(LIVE_URL, options);
      await session.recordLiveNavigationSuccess(LIVE_URL, options);
      await session.recordLiveBotSignal('https://other.example.com/', options);
      session.resetLivePacing();
      await session.recordLiveBotSignal(LIVE_URL, options);
    });
    assert.equal(lines.length, 3);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
await checkAsync('runLiveNavigation: 503 signals only with Retry-After; missing or unparsable Retry-After has no hold', async () => {
  for (const [status, retryAfter, signalSeen, hold] of [
    [503, '3', true, 4000],
    [503, undefined, false, null],
    [429, 'later', true, null],
  ]) {
    const stateRoot = mkdtempSync(join(tmpdir(), 'live-response-signal-'));
    const options = {
      stateRoot, paceMs: 1000, maxParallel: 2, now: () => 1000, pid: 603, pidAlive: () => true,
    };
    const headers = retryAfter === undefined ? {} : { 'retry-after': retryAfter };
    const response = { status: () => status, headers: () => headers };
    await stderrOf(() => session.runLiveNavigation({ waitForTimeout: async () => {} }, LIVE_URL, async () => response, options));
    const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.deepEqual([state.adaptive.signalSeen, state.adaptive.holdUntil ?? null], [signalSeen, hold], `${status}/${retryAfter}`);
    assert.equal(response.liveSignalRecorded, signalSeen ? true : undefined);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});
await checkAsync('runLiveNavigation: transport errors signal only after the host answered and always rethrow the original error', async () => {
  const cases = [
    Object.assign(new Error('page.goto: Timeout 30000ms exceeded'), { name: 'TimeoutError' }),
    new Error('page.goto: net::ERR_CONNECTION_RESET at https://www.example.com/'),
  ];
  for (const [index, error] of cases.entries()) {
    const stateRoot = mkdtempSync(join(tmpdir(), 'live-transport-signal-'));
    let clock = 1000;
    const options = {
      stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock, pid: 610 + index, pidAlive: () => true,
    };
    const page = { waitForTimeout: async (ms) => { clock += ms; } };
    await assert.rejects(
      session.runLiveNavigation(page, LIVE_URL, async () => { throw error; }, options),
      (thrown) => thrown === error,
    );
    let state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.equal(state.adaptive.signalSeen, false, 'no answer yet');
    await session.recordLiveNavigationSuccess(LIVE_URL, options);
    clock += 1;
    const lines = await stderrOf(async () => {
      await assert.rejects(
        session.runLiveNavigation(page, LIVE_URL, async () => { throw error; }, options),
        (thrown) => thrown === error,
      );
    });
    state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
    assert.deepEqual([state.adaptive.signalSeen, state.adaptive.paceMs], [true, 2000]);
    assert.equal(state.active.length, 0, 'the failed navigation released its lease');
    assert.equal(lines.filter((line) => line.includes('bot signal seen')).length, 1);
    rmSync(stateRoot, { recursive: true, force: true });
  }
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-transport-plain-'));
  const error = new Error('boom');
  const options = {
    stateRoot, paceMs: 1000, maxParallel: 2, now: () => 1000, pid: 620, pidAlive: () => true,
  };
  await session.recordLiveNavigationSuccess(LIVE_URL, options);
  await assert.rejects(
    session.runLiveNavigation({ waitForTimeout: async () => {} }, LIVE_URL, async () => { throw error; }, options),
    (thrown) => thrown === error,
  );
  const state = JSON.parse(readFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json'), 'utf8'));
  assert.equal(state.adaptive.signalSeen, false);
  rmSync(stateRoot, { recursive: true, force: true });
});
check('isTransportError: Playwright timeouts and connection failures classify; a plain error does not', () => {
  const timeout = Object.assign(new Error('anything'), { name: 'TimeoutError' });
  assert.equal(session.isTransportError(timeout), true);
  assert.equal(session.isTransportError(new Error('page.goto: Timeout 45000ms exceeded')), true);
  for (const code of [
    'ERR_CONNECTION_RESET', 'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_CLOSED', 'ERR_CONNECTION_ABORTED', 'ERR_TIMED_OUT',
    'ERR_EMPTY_RESPONSE', 'ERR_HTTP2_PROTOCOL_ERROR', 'ERR_QUIC_PROTOCOL_ERROR', 'ERR_SSL_PROTOCOL_ERROR',
    'ERR_NETWORK_CHANGED',
  ]) assert.equal(session.isTransportError(new Error(`page.goto: net::${code} at ${LIVE_URL}`)), true, code);
  assert.equal(session.isTransportError(new Error('boom')), false);
  assert.equal(session.isTransportError(Object.assign(new Error('aborted'), { name: 'AbortError' })), false);
  assert.equal(session.isTransportError(new Error('page.goto: net::ERR_ABORTED')), false);
  assert.equal(session.isTransportError(null), false);
});
await checkAsync('runLiveNavigation: stale waiters are dropped and a lost waiter re-queues at a fresh ticket', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-requeue-'));
  const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
  mkdirSync(hostDir, { recursive: true });
  const stateFile = join(hostDir, 'throttle.json');
  writeFileSync(stateFile, JSON.stringify({
    lastStart: null,
    nextTicket: 5,
    waiters: [{ id: 'stale', pid: 90, ticket: 4, queuedAt: 0, seenAt: 0 }],
    active: [{ id: 'held', pid: 91, startedAt: 61000, expiresAt: 120000 }],
  }));
  let clock = 61001;
  let firstWait = true;
  const page = {
    waitForTimeout: async (ms) => {
      clock += ms;
      if (firstWait) {
        firstWait = false;
        const state = JSON.parse(readFileSync(stateFile, 'utf8'));
        state.waiters = [];
        state.active = [];
        writeFileSync(stateFile, JSON.stringify(state));
      }
    },
  };
  let navigated = false;
  const lines = await stderrOf(async () => {
    await session.runLiveNavigation(page, LIVE_URL, async () => { navigated = true; }, {
      stateRoot, paceMs: 0, maxParallel: 1, maxWaitMs: 0, pollMs: 10,
      now: () => clock, pid: 92, pidAlive: () => true,
    });
  });
  const state = JSON.parse(readFileSync(stateFile, 'utf8'));
  assert.equal(navigated, true);
  assert.equal(state.nextTicket, 7, 'the replacement took a new ticket');
  assert.deepEqual(state.waiters, []);
  assert.deepEqual(lines.filter((line) => line.includes('lost its place')), [
    '[live-session] www.example.com: lost its place in the shared queue — re-queued',
  ]);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('runLiveNavigation: an expired lease frees the only shared slot', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-expired-lease-'));
  const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
  mkdirSync(hostDir, { recursive: true });
  writeFileSync(join(hostDir, 'throttle.json'), JSON.stringify({
    lastStart: null,
    nextTicket: 1,
    waiters: [],
    active: [{ id: 'expired', pid: 80, startedAt: 1000, expiresAt: 1999 }],
  }));
  const waits = [];
  const result = await session.runLiveNavigation({ waitForTimeout: async (ms) => { waits.push(ms); } }, LIVE_URL, async () => 7, {
    stateRoot, paceMs: 0, maxParallel: 1, now: () => 2000, pid: 81, pidAlive: () => true,
  });
  assert.equal(result, 7);
  assert.deepEqual(waits, []);
  assert.deepEqual(JSON.parse(readFileSync(join(hostDir, 'throttle.json'), 'utf8')).active, []);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('runLiveNavigation: the total wait ceiling removes the waiter and proceeds without a lease', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-wait-ceiling-'));
  const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
  mkdirSync(hostDir, { recursive: true });
  const stateFile = join(hostDir, 'throttle.json');
  writeFileSync(stateFile, JSON.stringify({
    lastStart: null,
    nextTicket: 1,
    waiters: [],
    active: [{ id: 'held', pid: 70, startedAt: 1000, expiresAt: 100000 }],
  }));
  let clock = 1000;
  const waits = [];
  let navigated = false;
  const lines = await stderrOf(async () => {
    await session.runLiveNavigation({
      waitForTimeout: async (ms) => { waits.push(ms); clock += ms; },
    }, LIVE_URL, async () => { navigated = true; }, {
      stateRoot, paceMs: 0, maxParallel: 1, maxWaitMs: 200, pollMs: 100,
      now: () => clock, pid: 71, pidAlive: () => true,
    });
  });
  assert.equal(navigated, true);
  assert.deepEqual(waits, [100, 100]);
  assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')).waiters, []);
  assert.deepEqual(lines.filter((line) => line.includes('proceeding without one')), [
    '[live-session] www.example.com: waited 200 ms for a shared slot — proceeding without one (STARDUST_LIVE_MAX_WAIT_MS)',
  ]);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('runLiveNavigation: handing a lease back is best effort — a lock another process holds past the wait ceiling neither throws nor loses the navigation result', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-release-'));
  const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
  mkdirSync(hostDir, { recursive: true });
  let clock = 1000;
  const page = { waitForTimeout: async (ms) => { clock += ms; } };
  const result = await session.runLiveNavigation(page, LIVE_URL, async () => {
    // another live process takes the lock while this navigation runs and keeps it (fresh owner, live pid)
    const ownerDir = join(hostDir, 'throttle.lock', 'other-owner');
    mkdirSync(ownerDir, { recursive: true });
    writeFileSync(join(ownerDir, 'owner.json'), JSON.stringify({ pid: 60, createdAt: clock, token: 'other-owner' }));
    return 'navigated';
  }, { stateRoot, paceMs: 0, maxParallel: 1, maxWaitMs: 50, pollMs: 10, now: () => clock, pid: 51, pidAlive: () => true });
  assert.equal(result, 'navigated', 'the navigation result survives a lease that could not be handed back');
  const state = JSON.parse(readFileSync(join(hostDir, 'throttle.json'), 'utf8'));
  assert.equal(state.active.length, 1, 'the lease is left to expire at expiresAt');
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('runLiveNavigation: a stuck release lock remains bounded when the slot ceiling is disabled', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-release-no-ceiling-'));
  try {
    const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
    let waited = 0;
    const page = { waitForTimeout: async (ms) => {
      assert.ok(ms > 0);
      waited += ms;
      if (waited > 10000) throw new Error('unbounded release');
    } };
    await stderrOf(async () => {
      assert.equal(await session.runLiveNavigation(page, LIVE_URL, async () => {
        const ownerDir = join(hostDir, 'throttle.lock', 'held');
        mkdirSync(ownerDir, { recursive: true });
        writeFileSync(join(ownerDir, 'owner.json'), JSON.stringify({ pid: process.pid, createdAt: 1000 }));
        return 7;
      }, { stateRoot, paceMs: 0, maxParallel: 1, maxWaitMs: 0, now: () => 1000 }), 7);
    });
    assert.equal(waited, 10000);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('runLiveNavigation: lock contention reaches the wait ceiling without spinning', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-lock-ceiling-'));
  const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
  const ownerDir = join(hostDir, 'throttle.lock', 'other-owner');
  mkdirSync(ownerDir, { recursive: true });
  writeFileSync(join(ownerDir, 'owner.json'), JSON.stringify({ pid: 60, createdAt: 0, token: 'other-owner' }));
  let clock = 1;
  let nowCalls = 0;
  const waits = [];
  let navigated = false;
  await stderrOf(() => session.runLiveNavigation({
    waitForTimeout: async (ms) => { waits.push(ms); clock += ms; },
  }, LIVE_URL, async () => { navigated = true; }, {
    stateRoot, paceMs: 0, maxParallel: 1, maxWaitMs: 2, pollMs: 1,
    now: () => { nowCalls += 1; return clock++; }, pid: 61, pidAlive: () => true,
  }));
  assert.equal(navigated, true);
  assert.deepEqual(waits, [1, 1]);
  assert.ok(nowCalls < 50, `deadline handling used ${nowCalls} clock reads`);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('shared throttle: corrupt JSON warns once, navigation proceeds, and the next write replaces it', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-corrupt-throttle-'));
  const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
  mkdirSync(hostDir, { recursive: true });
  const stateFile = join(hostDir, 'throttle.json');
  writeFileSync(stateFile, 'not json');
  let navigated = false;
  const options = {
    stateRoot, paceMs: 1000, maxParallel: 2, now: () => 1000, pid: 701, pidAlive: () => true,
  };
  const lines = await stderrOf(async () => {
    await session.runLiveNavigation(
      { waitForTimeout: async () => {} }, LIVE_URL, async () => { navigated = true; return 7; }, options,
    );
    await session.recordLiveNavigationSuccess(LIVE_URL, options);
  });
  assert.equal(navigated, true);
  assert.doesNotThrow(() => JSON.parse(readFileSync(stateFile, 'utf8')));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[live-session\] WARNING: shared throttle unavailable for www\.example\.com: Unexpected token .+ — proceeding unthrottled$/);
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('shared throttle: an unreadable state is not overwritten as an empty queue', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-unreadable-state-'));
  try {
    const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
    mkdirSync(hostDir, { recursive: true });
    const stateFile = join(hostDir, 'throttle.json');
    const original = JSON.stringify({ active: [{ id: 'other', pid: process.pid, expiresAt: 99999 }] });
    writeFileSync(stateFile, original);
    const lines = await stderrOf(() => withFsFault('readFileSync', (read, file, ...rest) => {
      if (file === stateFile) throw Object.assign(new Error('state unreadable'), { code: 'EACCES' });
      return read(file, ...rest);
    }, async () => {
      assert.equal(await session.runLiveNavigation({}, LIVE_URL, async () => 7, {
        stateRoot, paceMs: 0, maxParallel: 1, now: () => 1000,
      }), 7);
    }));
    assert.equal(readFileSync(stateFile, 'utf8'), original);
    assert.equal(lines.length, 1);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('shared throttle: a failed waiter heartbeat removes the queued waiter when cleanup can write', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-waiter-cleanup-'));
  try {
    const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
    mkdirSync(hostDir, { recursive: true });
    const stateFile = join(hostDir, 'throttle.json');
    writeFileSync(stateFile, JSON.stringify({ active: [{ id: 'other', pid: process.pid, expiresAt: 99999 }] }));
    let writes = 0;
    await stderrOf(() => withFsFault('renameSync', (rename, source, target) => {
      if (target === stateFile && ++writes === 2) throw new Error('heartbeat write failed');
      return rename(source, target);
    }, async () => {
      assert.equal(await session.runLiveNavigation({}, LIVE_URL, async () => 7, {
        stateRoot, paceMs: 0, maxParallel: 1, now: () => 1000,
      }), 7);
    }));
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    assert.deepEqual(state.waiters, []);
    assert.deepEqual(state.active.map((lease) => lease.id), ['other']);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('shared throttle: an unwritable root warns once and every bookkeeping entry point skips without failing navigation', async () => {
  session.resetLivePacing();
  const root = mkdtempSync(join(tmpdir(), 'live-unwritable-throttle-'));
  const stateRoot = join(root, 'not-a-directory');
  writeFileSync(stateRoot, 'occupied');
  const options = {
    stateRoot, paceMs: 1000, maxParallel: 2, now: () => 1000, pid: 702, pidAlive: () => true,
  };
  let navigated = false;
  let success; let signal;
  const lines = await stderrOf(async () => {
    assert.equal(await session.runLiveNavigation(
      { waitForTimeout: async () => {} }, LIVE_URL, async () => { navigated = true; return 9; }, options,
    ), 9);
    success = await session.recordLiveNavigationSuccess(LIVE_URL, options);
    signal = await session.recordLiveBotSignal(LIVE_URL, options);
  });
  assert.equal(navigated, true);
  for (const result of [success, signal]) {
    assert.deepEqual(result, {
      paceMs: 1000, maxParallel: 2, signalSeen: false, successes: 0, holdUntil: null,
      backedOff: false, recovered: false, skipped: true,
    });
  }
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[live-session\] WARNING: shared throttle unavailable for www\.example\.com: ENOTDIR: .+ — proceeding unthrottled$/);
  rmSync(root, { recursive: true, force: true });
});
await checkAsync('adaptive throttle: a foreign live lock skips bookkeeping after 10 seconds of fake time and warns once', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-bookkeeping-lock-'));
  const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
  const ownerDir = join(hostDir, 'throttle.lock', 'other-owner');
  mkdirSync(ownerDir, { recursive: true });
  writeFileSync(join(ownerDir, 'owner.json'), JSON.stringify({ pid: 60, createdAt: 1000, token: 'other-owner' }));
  const clock = 1000;
  let waited = 0;
  const lines = await stderrOf(async () => {
    const result = await session.recordLiveBotSignal(LIVE_URL, {
      stateRoot, paceMs: 3000, maxParallel: 4, pollMs: 1000,
      now: () => clock,
      waitForTimeout: async (ms) => { waited += ms; },
      pid: 703, pidAlive: () => true,
    });
    assert.deepEqual(result, {
      paceMs: 3000, maxParallel: 4, signalSeen: false, successes: 0, holdUntil: null,
      backedOff: false, recovered: false, skipped: true,
    });
  });
  assert.equal(clock, 1000, 'the adaptive state clock stays frozen');
  assert.equal(waited, session.LIVE_BOOKKEEPING_WAIT_MS);
  assert.equal(lines.length, 1);
  assert.match(lines[0], new RegExp(`shared throttle unavailable for www\\.example\\.com: .*${session.LIVE_BOOKKEEPING_WAIT_MS} ms.*proceeding unthrottled`));
  rmSync(stateRoot, { recursive: true, force: true });
});
await checkAsync('shared throttle: preparation failures cannot reject accounting or replace navigation outcomes', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-preparation-errors-'));
  try {
    const error = Object.assign(new Error('navigation failed'), { name: 'TimeoutError' });
    for (const options of [
      null,
      { stateRoot, now: () => { throw new Error('clock unavailable'); } },
      { stateRoot, now: () => { throw null; } },
      { stateRoot: 42, now: () => 1000 },
    ]) {
      await stderrOf(async () => {
        await assert.doesNotReject(() => session.recordLiveBotSignal(LIVE_URL, options));
        await assert.doesNotReject(() => session.recordLiveNavigationSuccess(LIVE_URL, options));
        await assert.rejects(session.runLiveNavigation({}, LIVE_URL, async () => { throw error; }, options),
          (thrown) => thrown === error);
      });
    }
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('shared throttle: a failure after granting a lease leaves no active entry on the no-op path', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-grant-cleanup-'));
  try {
    const stateFile = join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.json');
    let writes = 0;
    await stderrOf(() => withFsFault('chmodSync', (chmod, file, mode) => {
      if (file === stateFile && ++writes === 2) throw new Error('grant chmod failed');
      return chmod(file, mode);
    }, async () => {
      assert.equal(await session.runLiveNavigation({}, LIVE_URL, async () => 7, {
        stateRoot, paceMs: 0, maxParallel: 1, now: () => 1000,
      }), 7);
    }));
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    assert.deepEqual(state.waiters, []);
    assert.deepEqual(state.active, []);
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('shared throttle: queued lock contention is bounded even with a disabled slot ceiling', async () => {
  for (const maxWaitMs of [50, 0]) {
    const stateRoot = mkdtempSync(join(tmpdir(), 'live-queued-lock-bound-'));
    try {
      const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
      mkdirSync(hostDir, { recursive: true });
      writeFileSync(join(hostDir, 'throttle.json'), JSON.stringify({
        active: [{ id: 'held', pid: process.pid, startedAt: 1000, expiresAt: 999999 }],
      }));
      let waited = 0;
      const page = { waitForTimeout: async (ms) => {
        waited += ms;
        if (waited > 10100) throw new Error('unbounded lock wait');
        const ownerDir = join(hostDir, 'throttle.lock', 'held');
        mkdirSync(ownerDir, { recursive: true });
        writeFileSync(join(ownerDir, 'owner.json'), JSON.stringify({ pid: process.pid, createdAt: 1000 }));
      } };
      await stderrOf(async () => {
        assert.equal(await session.runLiveNavigation(page, LIVE_URL, async () => 'result', {
          stateRoot, paceMs: 0, maxParallel: 1, maxWaitMs, pollMs: 50, now: () => 1000,
        }), 'result');
      });
      assert.ok(waited <= (maxWaitMs || 10100), `${maxWaitMs}: waited ${waited}`);
      rmSync(join(hostDir, 'throttle.lock'), { recursive: true, force: true });
      await session.recordLiveNavigationSuccess(LIVE_URL, { stateRoot, now: () => 61001 });
      assert.deepEqual(JSON.parse(readFileSync(join(hostDir, 'throttle.json'), 'utf8')).waiters, [],
        'a waiter left behind by unavailable cleanup expires by its heartbeat');
    } finally { rmSync(stateRoot, { recursive: true, force: true }); }
  }
});
await checkAsync('adaptive throttle: zero or invalid poll intervals cannot spin on a stuck lock', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-zero-poll-'));
  try {
    const ownerDir = join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'throttle.lock', 'held');
    mkdirSync(ownerDir, { recursive: true });
    writeFileSync(join(ownerDir, 'owner.json'), JSON.stringify({ pid: process.pid, createdAt: 1000 }));
    for (const pollMs of [0, -1, NaN]) {
      let waited = 0; let calls = 0;
      await stderrOf(() => session.recordLiveBotSignal(LIVE_URL, {
        stateRoot, now: () => 1000, pollMs,
        waitForTimeout: async (ms) => {
          calls += 1;
          assert.ok(ms > 0 && Number.isFinite(ms), 'each sleep is positive and finite');
          waited += ms;
        },
      }));
      assert.equal(waited, 10000);
      assert.ok(calls <= 10000);
    }
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('paceLiveNavigation: slots per host under an injected clock — the first navigation is free, the next waits one pace, concurrent callers queue up (0, pace, 2×pace), another host is independent, localhost is never paced, 0 disables; ONE stderr line per host on its first wait', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-pace-api-'));
  const pageLog = () => { const waits = []; return { waits, waitForTimeout: async (ms) => { waits.push(ms); } }; };
  let t = 1000; const now = () => t;
  const throttle = (paceMs) => ({ paceMs, now, stateRoot });
  const A = 'https://a.example.com/'; const B = 'https://b.example.com/x';
  const p = pageLog();
  let lines = await stderrOf(async () => { assert.equal(await session.paceLiveNavigation(p, A, throttle(2000)), 0, 'a free host'); });
  assert.deepEqual([p.waits, lines], [[], []]);
  lines = await stderrOf(async () => { assert.equal(await session.paceLiveNavigation(p, A, throttle(2000)), 2000, 'the second navigation waits one pace'); });
  assert.deepEqual(p.waits, [2000]);
  assert.deepEqual(lines, ['[live-session] waiting to pace live navigations to a.example.com (2000 ms apart, 2 max parallel; STARDUST_LIVE_PACE_MS / STARDUST_LIVE_MAX_PARALLEL; 0 disables either) — first wait 2000 ms']);
  lines = await stderrOf(async () => { assert.equal(await session.paceLiveNavigation(p, `${A}deeper`, throttle(2000)), 4000, 'the third queues behind the second'); });
  assert.deepEqual(lines, [], 'logged once per host');
  t = 7000; // the host is free again
  assert.equal(await session.paceLiveNavigation(p, A, throttle(2000)), 0);
  assert.equal(await session.paceLiveNavigation(p, B, throttle(2000)), 0, 'another host is independent');
  lines = await stderrOf(async () => { assert.equal(await session.paceLiveNavigation(p, B, throttle(2000)), 2000); });
  assert.equal(lines.length, 1, 'the other host logs its own first wait');
  for (const local of ['http://localhost:8791/x.html', 'http://127.0.0.1:3000/', 'file:///tmp/x.html']) {
    assert.equal(await session.paceLiveNavigation(p, local, throttle(2000)), 0, local);
    assert.equal(await session.paceLiveNavigation(p, local, throttle(2000)), 0, `${local} again — never paced`);
  }
  assert.equal(await session.paceLiveNavigation(p, B, throttle(0)), 0, '0 disables');
  // concurrent callers in one process: each reserves its own slot before any of them awaits
  session.resetLivePacing();
  const q = pageLog();
  const concurrentRoot = mkdtempSync(join(tmpdir(), 'live-pace-concurrent-'));
  const waited = await stderrOf(async () => {
    const waits = await Promise.all([1, 2, 3].map(() => session.paceLiveNavigation(q, A, { paceMs: 1500, now, stateRoot: concurrentRoot })));
    assert.equal(waits[0], 0);
    assert.ok(waits[1] >= 1500 && waits[1] < 2000, `second waiter includes at most a queue poll (${waits[1]} ms)`);
    assert.ok(waits[2] >= 3000 && waits[2] < 3500, `third waiter includes at most a queue poll (${waits[2]} ms)`);
  });
  assert.equal(waited.length, 1, 'one line for the host');
  session.resetLivePacing();
  rmSync(stateRoot, { recursive: true, force: true });
  rmSync(concurrentRoot, { recursive: true, force: true });
});
await checkAsync('gotoLive paces through the environment: STARDUST_LIVE_PACE_MS=5000 → the second navigation to the host waits (through the page, before goto) and the pacing line is printed once; back at 0 nothing waits', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-goto-pace-'));
  process.env.STARDUST_LIVE_PACE_MS = '5000';
  try {
    const first = stubPage(); const second = stubPage(); const third = stubPage();
    const lines = await stderrOf(async () => {
      await gotoLive(first, LIVE_URL, { settleMs: 0, throttle: { stateRoot, paceMs: 5000, maxParallel: 2, now: () => 1000 } });
      await gotoLive(second, LIVE_URL, { settleMs: 0, throttle: { stateRoot, paceMs: 5000, maxParallel: 2, now: () => 1000 } });
      await gotoLive(third, LIVE_URL, { settleMs: 0, throttle: { stateRoot, paceMs: 5000, maxParallel: 2, now: () => 1000 } });
    });
    assert.deepEqual(first.calls.waits, [], 'the first navigation is free');
    assert.equal(second.calls.waits.length, 1);
    assert.equal(second.calls.waits[0], 5000);
    assert.equal(third.calls.waits[0], 10000);
    assert.equal(lines.length, 1, JSON.stringify(lines));
    assert.match(lines[0], /^\[live-session\] waiting to pace live navigations to www\.example\.com \(5000 ms apart, 2 max parallel; STARDUST_LIVE_PACE_MS \/ STARDUST_LIVE_MAX_PARALLEL; 0 disables either\) — first wait \d+ ms$/);
  } finally { process.env.STARDUST_LIVE_PACE_MS = '0'; session.resetLivePacing(); }
  const again = stubPage(); const andAgain = stubPage();
  await gotoLive(again, LIVE_URL, { settleMs: 0 });
  await gotoLive(andAgain, LIVE_URL, { settleMs: 0 });
  assert.deepEqual(andAgain.calls.waits, [], '0 disables');
  rmSync(stateRoot, { recursive: true, force: true });
});

// ---- the honest identity: launchers on a stub chromium, header derivation, the context -----------------------------
// a stub playwright `chromium`: records every launch's options; Chrome (channel: 'chrome') can be made to fail like a
// runner without the binary; the browser it returns reports a version like the real one does
const stubChromium = ({ chromeFails = false, version = '156.0.8078.74' } = {}) => {
  const calls = [];
  return {
    calls,
    launch: async (opts) => {
      calls.push(opts);
      if (chromeFails && opts.channel === 'chrome') throw new Error("browserType.launch: Chromium distribution 'chrome' is not found at /opt/google/chrome/chrome\nRun \"npx playwright install chrome\"");
      return { version: () => version, close: async () => {} };
    },
  };
};
// run fn with the given env vars set (others deleted), restoring afterwards
const withEnv = async (vars, fn) => {
  const saved = {};
  for (const k of ['STARDUST_STEALTH', 'STARDUST_HEADED_WINDOW']) { saved[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, vars);
  try { return await fn(); } finally { for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
};

await checkAsync('launchLiveBrowser: real Chrome headless first with exactly { headless: true, channel: "chrome" } — only the drawing flags, no stealth args, no ignoreDefaultArgs, even under STARDUST_STEALTH=1 — tier "chrome", nothing on stderr', async () => {
  for (const env of [{}, { STARDUST_STEALTH: '1' }]) {
    await withEnv(env, async () => {
      const chromium = stubChromium();
      let b;
      const lines = await stderrOf(async () => { b = await session.launchLiveBrowser(chromium); });
      assert.deepEqual(chromium.calls, [{ headless: true, channel: 'chrome', args: [...session.DRAW_ARGS] }], JSON.stringify(env));
      assert.equal(session.browserTier(b), 'chrome');
      assert.deepEqual(lines, []);
    });
  }
});
await checkAsync('launchLiveBrowser: Chrome not installed → bundled Chromium with exactly { headless: true }, tier "chromium-fallback", ONE stderr line naming the fallback and the tier', async () => {
  await withEnv({}, async () => {
    const chromium = stubChromium({ chromeFails: true });
    let b;
    const lines = await stderrOf(async () => { b = await session.launchLiveBrowser(chromium); });
    assert.deepEqual(chromium.calls, [{ headless: true, channel: 'chrome', args: [...session.DRAW_ARGS] }, { headless: true, args: [...session.DRAW_ARGS] }]);
    assert.equal(session.browserTier(b), 'chromium-fallback');
    assert.equal(lines.length, 1);
    assert.match(lines[0], /real Chrome \(channel: chrome\) failed to launch \(browserType\.launch: Chromium distribution 'chrome' is not found[^)]*\) — falling back to bundled Chromium \(tier chromium-fallback\)/);
    assert.ok(!lines[0].includes('\n'), 'one line');
  });
});
await checkAsync('launchStealthHeaded: window-free real Chrome keeps both launch options by default; any STARDUST_STEALTH value except 0 keeps them; 0 removes them with one stderr line; STARDUST_HEADED_WINDOW=1 opens a window; fallback keeps the selected options', async () => {
  await withEnv({}, async () => {
    const chromium = stubChromium();
    let b;
    const lines = await stderrOf(async () => { b = await session.launchStealthHeaded(chromium); });
    assert.deepEqual(chromium.calls, [{ headless: true, channel: 'chrome', args: ['--disable-blink-features=AutomationControlled', ...session.DRAW_ARGS], ignoreDefaultArgs: ['--enable-automation'] }]);
    assert.deepEqual([session.browserTier(b), lines], ['chrome', []]);
    assert.equal(session.stealthEnabled(), true);
  });
  await withEnv({ STARDUST_STEALTH: 'anything' }, async () => {
    assert.equal(session.stealthEnabled(), true);
    const chromium = stubChromium();
    const lines = await stderrOf(async () => { await session.launchStealthHeaded(chromium); });
    assert.deepEqual(chromium.calls, [{ headless: true, channel: 'chrome', args: ['--disable-blink-features=AutomationControlled', ...session.DRAW_ARGS], ignoreDefaultArgs: ['--enable-automation'] }]);
    assert.deepEqual(lines, []);
    const fallback = stubChromium({ chromeFails: true });
    await stderrOf(async () => { await session.launchStealthHeaded(fallback); });
    assert.deepEqual(fallback.calls[1], { headless: true, args: ['--disable-blink-features=AutomationControlled', ...session.DRAW_ARGS], ignoreDefaultArgs: ['--enable-automation'] });
  });
  await withEnv({ STARDUST_STEALTH: '0' }, async () => {
    assert.equal(session.stealthEnabled(), false);
    const chromium = stubChromium();
    let initScripts = 0;
    const browser = {
      stardustTier: 'chrome',
      version: () => '156.0.8078.74',
      newContext: async () => ({ route: async () => {}, addInitScript: async () => { initScripts += 1; } }),
    };
    const lines = await stderrOf(async () => {
      await session.launchStealthHeaded(chromium);
      await session.newLiveContext(browser);
      await session.newLiveContext(browser);
    });
    assert.deepEqual(chromium.calls, [{ headless: true, channel: 'chrome', args: [...session.DRAW_ARGS] }]);
    assert.equal(initScripts, 0);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /STARDUST_STEALTH=0: automation-signal handling is OFF for this process/);
  });
  await withEnv({ STARDUST_HEADED_WINDOW: '1' }, async () => {
    const chromium = stubChromium();
    const b = await session.launchStealthHeaded(chromium);
    assert.deepEqual(chromium.calls, [{ headless: false, channel: 'chrome', args: ['--disable-blink-features=AutomationControlled', ...session.DRAW_ARGS], ignoreDefaultArgs: ['--enable-automation'] }]);
    assert.equal(session.browserTier(b), 'chrome-window');
  });
});
check('withInstalledChromeFlags: ONE --disable-features switch (Playwright\'s list, the caller\'s, MacAppCodeSignClone — Chrome keeps only the last switch), Playwright\'s own switch ignored, the caller\'s other args and ignoreDefaultArgs kept in order, the input untouched', () => {
  assert.deepEqual(session.CHROME_DISABLED_FEATURES, ['MacAppCodeSignClone', 'UnexportableKeyDeletion']);
  assert.deepEqual(session.withInstalledChromeFlags({ headless: true, channel: 'chrome' }, ['Translate', 'PaintHolding']), { headless: true, channel: 'chrome', args: [...session.DRAW_ARGS, '--disable-features=Translate,PaintHolding,MacAppCodeSignClone,UnexportableKeyDeletion'], ignoreDefaultArgs: ['--disable-features=Translate,PaintHolding'] });
  const input = { channel: 'chrome', args: ['--a', '--disable-features=Foo,Translate', '--b'], ignoreDefaultArgs: ['--enable-automation'] };
  const frozen = JSON.stringify(input);
  const out = session.withInstalledChromeFlags(input, ['Translate', 'PaintHolding']);
  assert.deepEqual(out, { channel: 'chrome', args: ['--a', '--b', ...session.DRAW_ARGS, '--disable-features=Translate,PaintHolding,Foo,MacAppCodeSignClone,UnexportableKeyDeletion'], ignoreDefaultArgs: ['--enable-automation', '--disable-features=Translate,PaintHolding'] });
  assert.equal(JSON.stringify(input), frozen, 'the caller\'s options are not mutated');
  assert.equal(out.args.filter((a) => a.startsWith('--disable-features=')).length, 1, 'one switch, so none cancels another');
  assert.deepEqual(session.withInstalledChromeFlags({ ignoreDefaultArgs: true, args: ['--disable-features=Foo'] }, ['X']), { ignoreDefaultArgs: true, args: [...session.DRAW_ARGS, '--disable-features=Foo,MacAppCodeSignClone,UnexportableKeyDeletion'] }, 'no Playwright defaults to merge or ignore');
  assert.deepEqual(session.withInstalledChromeFlags({ ignoreDefaultArgs: false }, ['X']), { ignoreDefaultArgs: ['--disable-features=X'], args: [...session.DRAW_ARGS, '--disable-features=X,MacAppCodeSignClone,UnexportableKeyDeletion'] });
  assert.deepEqual(session.withInstalledChromeFlags({ headless: true }, []), { headless: true, args: [...session.DRAW_ARGS, '--disable-features=MacAppCodeSignClone,UnexportableKeyDeletion'] }, 'Playwright passes no list: nothing to ignore');
});
check('withInstalledChromeFlags: without Playwright\'s list only the drawing flags are added — a guessed list could cancel its defaults', () => {
  const opts = { headless: true, channel: 'chrome', args: ['--x'] }; const drawn = { ...opts, args: ['--x', ...session.DRAW_ARGS] };
  assert.deepEqual(session.withInstalledChromeFlags(opts), drawn);
  assert.deepEqual(session.withInstalledChromeFlags(opts, null), drawn); assert.deepEqual(session.withInstalledChromeFlags(drawn, null), drawn, 'once each');
});
check('isInstalledChrome: channel chrome or chrome-*, or an executablePath into Google Chrome; bundled Chromium and other channels are not', () => {
  for (const o of [{ channel: 'chrome' }, { channel: 'chrome-beta' }, { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }]) assert.equal(session.isInstalledChrome(o), true, JSON.stringify(o));
  for (const o of [{}, undefined, { headless: true }, { channel: 'msedge' }, { channel: 'chromium' }, { executablePath: '/opt/chromium/chrome' }]) assert.equal(session.isInstalledChrome(o), false, JSON.stringify(o));
});
await checkAsync('launchLiveBrowser / launchStealthHeaded / the fallback: with Playwright\'s list every launch carries the merged switch, the stealth options kept before it', async () => {
  await withEnv({}, async () => {
    const pw = ['Translate', 'NewInPlaywright'];
    const MERGED = '--disable-features=Translate,NewInPlaywright,MacAppCodeSignClone,UnexportableKeyDeletion'; const PW = '--disable-features=Translate,NewInPlaywright';
    let chromium = stubChromium();
    await session.launchLiveBrowser(chromium, { playwrightDisabled: pw });
    assert.deepEqual(chromium.calls, [{ headless: true, channel: 'chrome', args: [...session.DRAW_ARGS, MERGED], ignoreDefaultArgs: [PW] }]);
    chromium = stubChromium();
    await session.launchStealthHeaded(chromium, { playwrightDisabled: pw });
    assert.deepEqual(chromium.calls, [{ headless: true, channel: 'chrome', args: ['--disable-blink-features=AutomationControlled', ...session.DRAW_ARGS, MERGED], ignoreDefaultArgs: ['--enable-automation', PW] }]);
    chromium = stubChromium({ chromeFails: true });
    await stderrOf(async () => { await session.launchLiveBrowser(chromium, { playwrightDisabled: pw }); });
    assert.deepEqual(chromium.calls[1], { headless: true, args: [...session.DRAW_ARGS, MERGED], ignoreDefaultArgs: [PW] });
  });
});
check('platformLabel and chromeMajor: darwin → macOS, win32 → Windows, everything else → Linux; the major of a version string or of a UA, null when absent', () => {
  assert.deepEqual(['darwin', 'win32', 'linux', 'freebsd', 'openbsd', 'aix', ''].map((p) => session.platformLabel(p)), ['macOS', 'Windows', 'Linux', 'Linux', 'Linux', 'Linux', 'Linux']);
  assert.equal(session.platformLabel(), session.platformLabel(process.platform));
  assert.equal(session.chromeMajor('156.0.8078.74'), '156');
  assert.equal(session.chromeMajor('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'), '143');
  assert.equal(session.chromeMajor('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/153.0.8010.12 Safari/537.36'), '153');
  for (const v of ['', null, undefined, 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0', 'abc']) assert.equal(session.chromeMajor(v), null, String(v));
});
await checkAsync('browserUserAgent: removes the headless token from Browser.getVersion and caches the result on the browser', async () => {
  let sends = 0; let detaches = 0;
  const browser = {
    newBrowserCDPSession: async () => ({
      send: async (command) => { assert.equal(command, 'Browser.getVersion'); sends += 1; return { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.0.0 Safari/537.36' }; },
      detach: async () => { detaches += 1; },
    }),
  };
  const expected = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';
  assert.equal(await session.browserUserAgent(browser), expected);
  assert.equal(await session.browserUserAgent(browser), expected);
  assert.deepEqual([sends, detaches], [1, 1], 'the cached call does not talk to the browser again');
});
await checkAsync('browserUserAgent: concurrent first calls share one browser read', async () => {
  let release; let sends = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const browser = {
    newBrowserCDPSession: async () => ({
      send: async () => { sends += 1; await gate; return { userAgent: 'HeadlessChrome/156.0.0.0' }; },
      detach: async () => {},
    }),
  };
  const reads = [session.browserUserAgent(browser), session.browserUserAgent(browser)];
  await new Promise(setImmediate);
  release();
  assert.deepEqual(await Promise.all(reads), ['Chrome/156.0.0.0', 'Chrome/156.0.0.0']);
  assert.equal(sends, 1);
});
await checkAsync('browserUserAgent: a failed CDP read falls back to browser.version() and the running desktop platform; no readable major returns null', async () => {
  let detaches = 0;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
  try {
    const browser = {
      newBrowserCDPSession: async () => ({ send: async () => { throw new Error('CDP unavailable'); }, detach: async () => { detaches += 1; } }),
      version: () => '156.0.8078.74',
    };
    assert.equal(await session.browserUserAgent(browser), 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36');
    assert.equal(detaches, 1, 'a failed read still detaches its CDP session');
    assert.equal(await session.browserUserAgent({}), null);
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
});
check('browserIdentity: the Chrome tiers state the browser\'s own major and the running OS; the bundled tiers state nothing (null — their own hints ride); a caller UA states its own major, platform and brand; a non-Chrome UA states nothing', () => {
  const chrome = { stardustTier: 'chrome', version: () => '156.0.8078.74' };
  assert.deepEqual(session.browserIdentity(chrome), { major: '156', platform: session.platformLabel(process.platform), chrome: true });
  assert.deepEqual(session.browserIdentity(chrome, { platform: 'linux' }), { major: '156', platform: 'Linux', chrome: true });
  assert.deepEqual(session.browserIdentity({ stardustTier: 'chrome-window', version: () => '157.0.1.2' }, { platform: 'win32' }), { major: '157', platform: 'Windows', chrome: true });
  assert.equal(session.browserIdentity({ stardustTier: 'chromium-fallback', version: () => '153.0.8010.12' }), null, 'the bundled fallback is not Chrome');
  assert.equal(session.browserIdentity({ version: () => '153.0.8010.12' }), null, 'an elected bundled Chromium');
  assert.equal(session.browserIdentity({ stardustTier: 'chrome', version: () => 'unknown' }), null, 'no major to state');
  assert.equal(session.browserIdentity({ stardustTier: 'chrome' }), null, 'no version() at all');
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
  assert.deepEqual(session.browserIdentity(chrome, { ua }), { major: '120', platform: 'Windows', chrome: true }, 'the caller\'s UA wins over the browser');
  assert.deepEqual(session.browserIdentity({ version: () => '153.0.0.0' }, { ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' }), { major: '143', platform: 'Linux', chrome: true }, 'a caller UA on the bundled tier');
  assert.deepEqual(session.browserIdentity(chrome, { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/153.0.0.0 Safari/537.36' }), { major: '153', platform: 'macOS', chrome: false }, 'a HeadlessChrome UA is not the Google Chrome brand');
  assert.equal(session.browserIdentity(chrome, { ua: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0' }), null, 'nothing honest to derive from a non-Chrome UA');
});
check('standardHeaders: Accept, Accept-Language, Upgrade-Insecure-Requests always; the sec-ch-ua* trio only from an identity — Chromium + GREASE (+ Google Chrome when the identity is Chrome), the platform label, mobile ?0', () => {
  const plain = session.standardHeaders('en');
  assert.deepEqual(Object.keys(plain).sort(), ['Accept', 'Accept-Language', 'Upgrade-Insecure-Requests'], 'no identity → no client hints of ours');
  assert.equal(plain['Accept-Language'], 'en-US,en;q=0.9');
  assert.equal(session.standardHeaders('de-DE')['Accept-Language'], 'de-DE,de;q=0.9');
  assert.equal(session.standardHeaders('fr')['Accept-Language'], 'fr');
  const chrome = session.standardHeaders('en', { major: '156', platform: 'Linux', chrome: true });
  assert.equal(chrome['sec-ch-ua'], '"Chromium";v="156", "Not:A-Brand";v="8", "Google Chrome";v="156"');
  assert.equal(chrome['sec-ch-ua-mobile'], '?0');
  assert.equal(chrome['sec-ch-ua-platform'], '"Linux"');
  const chromium = session.standardHeaders('en', { major: '153', platform: 'macOS', chrome: false });
  assert.equal(chromium['sec-ch-ua'], '"Chromium";v="153", "Not:A-Brand";v="8"', 'no Google Chrome brand on a non-Chrome identity');
  assert.equal(chromium['sec-ch-ua-platform'], '"macOS"');
  assert.deepEqual(Object.keys(session.standardHeaders('en', { major: null })).sort(), ['Accept', 'Accept-Language', 'Upgrade-Insecure-Requests'], 'an identity without a major states nothing');
  assert.ok(!JSON.stringify(session.standardHeaders('en', { major: '156', platform: 'Linux', chrome: true })).includes('143'), 'no frozen version anywhere');
});
check('contextOptions: no userAgent unless the caller passed one; locale pins the context locale (en → en-US); the viewport passes through; the identity shapes the headers', () => {
  const none = session.contextOptions({});
  assert.ok(!('userAgent' in none), 'the browser presents its own UA');
  assert.deepEqual(Object.keys(none), ['extraHTTPHeaders']);
  assert.deepEqual(session.contextOptions({ ua: 'MyAgent/1.0', locale: 'en', viewport: { width: 1, height: 2 } }), { extraHTTPHeaders: session.standardHeaders('en'), userAgent: 'MyAgent/1.0', locale: 'en-US', viewport: { width: 1, height: 2 } });
  assert.equal(session.contextOptions({ locale: 'de-CH' }).locale, 'de-CH');
  assert.equal(session.contextOptions({ identity: { major: '156', platform: 'Linux', chrome: true } }).extraHTTPHeaders['sec-ch-ua-platform'], '"Linux"');
});
// a stub browser: records newContext's options; the context records its routes and init scripts and lets the test
// drive the route handler with a stub document / subresource request
const stubBrowser = ({ tier, version = '156.0.8078.74', browserUA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.0.0 Safari/537.36' } = {}) => {
  const ctx = { routes: [], initScripts: 0, route: async (glob, handler) => { ctx.routes.push({ glob, handler }); }, addInitScript: async () => { ctx.initScripts += 1; } };
  const b = {
    contexts: [],
    newBrowserCDPSession: async () => ({ send: async () => ({ userAgent: browserUA }), detach: async () => {} }),
    newContext: async (o) => { b.contexts.push(o); return ctx; },
    version: () => version,
    ctx,
  };
  if (tier) b.stardustTier = tier;
  return b;
};
const drive = async (ctx, { type = 'document', headers = { 'user-agent': 'OwnUA/1', 'sec-ch-ua': '"Own";v="1"', 'sec-ch-ua-platform': '"Own"' } } = {}) => {
  let continued = 'not called';
  await ctx.routes[0].handler({ request: () => ({ resourceType: () => type, headers: () => headers }), continue: (o) => { continued = o === undefined ? 'bare' : o; } });
  return continued;
};
await checkAsync('shared storage state: read preparation failures warn instead of rejecting a new context', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-state-stat-error-'));
  try {
    const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
    mkdirSync(hostDir, { recursive: true });
    writeFileSync(join(hostDir, 'storage-state.json'), '{}');
    const browser = stubBrowser({ tier: 'chrome' });
    const lines = await stderrOf(async () => {
      await assert.doesNotReject(() => session.newLiveContext(browser, {
        stateUrl: LIVE_URL, stateRoot, stateNow: () => { throw new Error('state clock unavailable'); },
      }));
    });
    assert.equal(lines.length, 1);
    assert.ok(!('storageState' in browser.contexts[0]));
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('gotoLive: invalid throttle preparation cannot replace a navigation result or error', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-goto-preparation-'));
  try {
    const page = stubPage();
    await stderrOf(async () => {
      assert.equal(await session.gotoLive(page, LIVE_URL, { settleMs: 0, throttle: null }), page.last);
    });
    assert.equal(page.calls.goto, 1);
    let navigated = false;
    const throttle = {
      stateRoot, paceMs: 0, maxParallel: 0, now: () => 1000,
      get env() { if (navigated) throw new Error('state options unavailable'); return {}; },
    };
    page.goto = async () => { navigated = true; return page.last; };
    await stderrOf(async () => {
      assert.equal(await session.gotoLive(page, LIVE_URL, { settleMs: 0, throttle }), page.last);
    });
    const navigationError = Object.assign(new Error('navigation failed'), { name: 'TimeoutError' });
    page.goto = async () => { throw navigationError; };
    await stderrOf(() => assert.rejects(session.gotoLive(page, LIVE_URL, { settleMs: 0, throttle: null }),
      (error) => error === navigationError));
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('shared storage state: malformed preparation and falsy errors still create a context', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-state-invalid-read-'));
  try {
    mkdirSync(session.liveHostStateDir(LIVE_URL, { stateRoot }), { recursive: true });
    writeFileSync(join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'storage-state.json'), '{}');
    for (const options of [
      { stateRoot: 42, stateNow: () => 1000 },
      { stateRoot, stateEnv: null, stateNow: () => 1000 },
      { stateRoot, stateNow: () => { throw null; } },
    ]) {
      const browser = stubBrowser();
      await stderrOf(() => assert.doesNotReject(() => session.newLiveContext(browser, { stateUrl: LIVE_URL, ...options })));
      assert.equal(browser.contexts.length, 1);
      assert.ok(!('storageState' in browser.contexts[0]));
    }
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('shared storage state: stat errors and invalid save options never escape bookkeeping', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-state-fs-boundary-'));
  try {
    const stateFile = join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'storage-state.json');
    mkdirSync(session.liveHostStateDir(LIVE_URL, { stateRoot }), { recursive: true });
    writeFileSync(stateFile, '{}');
    await stderrOf(() => withFsFault('statSync', (stat, file, ...rest) => {
      if (file === stateFile) throw new Error('state stat unavailable');
      return stat(file, ...rest);
    }, () => assert.doesNotReject(() => session.newLiveContext(stubBrowser(), {
      stateUrl: LIVE_URL, stateRoot, stateNow: () => 1000,
    }))));
    await stderrOf(async () => {
      assert.equal(await session.persistLiveStorageState({}, LIVE_URL, null), false);
    });
  } finally { rmSync(stateRoot, { recursive: true, force: true }); }
});
await checkAsync('newLiveContext: the browser-derived or caller UA reaches the context; standard headers ride document requests only; Chrome hints match the UA major while bundled hints ride; the webdriver spoof reaches every context unless STARDUST_STEALTH=0', async () => {
  await withEnv({}, async () => {
    const chrome = stubBrowser({ tier: 'chrome' });
    const ctx = await session.newLiveContext(chrome, { locale: 'en', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    assert.deepEqual(chrome.contexts, [{ reducedMotion: 'reduce', userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36', locale: 'en-US', viewport: { width: 1440, height: 900 } }], 'the derived UA and extras pass through without extraHTTPHeaders');
    assert.deepEqual([ctx.routes.length, ctx.routes[0].glob, ctx.initScripts], [2, '**/*', 1]); // the second: the feedback services' scripts, and nothing else
    assert.deepEqual(['https://static.hotjar.com/c/a.js', 'https://www.example.com/a.js'].map((u) => ctx.routes[1].glob(new URL(u))), [true, false]);
    const doc = await drive(ctx);
    assert.equal(doc.headers['user-agent'], 'OwnUA/1', 'the request\'s own UA is kept');
    assert.equal(doc.headers.Accept, session.standardHeaders('en').Accept);
    assert.equal(doc.headers['Accept-Language'], 'en-US,en;q=0.9');
    assert.equal(doc.headers['Upgrade-Insecure-Requests'], '1');
    assert.equal(doc.headers['sec-ch-ua'], `"Chromium";v="156", "Not:A-Brand";v="8", "Google Chrome";v="156"`);
    assert.equal(doc.headers['sec-ch-ua'].match(/Google Chrome";v="(\d+)/)[1], chrome.contexts[0].userAgent.match(/Chrome\/(\d+)/)[1], 'the Chrome hint and UA majors agree');
    assert.equal(doc.headers['sec-ch-ua-platform'], `"${session.platformLabel(process.platform)}"`);
    assert.equal(await drive(ctx, { type: 'font' }), 'bare', 'a subresource is continued untouched (F-B2)');
    const bundled = stubBrowser({ tier: 'chromium-fallback', version: '153.0.8010.12', browserUA: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/153.0.0.0 Safari/537.36' });
    const bctx = await session.newLiveContext(bundled, { locale: 'en' });
    assert.equal(bctx.initScripts, 1, 'the spoof reaches a bundled-browser context too');
    assert.equal(bundled.contexts[0].userAgent, 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36', 'the bundled context gets the browser-derived UA');
    const bdoc = await drive(bctx);
    assert.equal(bdoc.headers['sec-ch-ua'], '"Own";v="1"', 'the bundled browser\'s own hints ride');
    assert.equal(bdoc.headers['sec-ch-ua-platform'], '"Own"');
    assert.equal(bdoc.headers['Accept-Language'], 'en-US,en;q=0.9', 'the standard headers still ride');
    const withUa = stubBrowser({ tier: 'chrome' });
    const uctx = await session.newLiveContext(withUa, { ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' });
    assert.equal(uctx.initScripts, 1, 'the spoof reaches a context with a caller-provided UA too');
    assert.equal(withUa.contexts[0].userAgent, 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', 'the caller\'s UA is set');
    const udoc = await drive(uctx);
    assert.equal(udoc.headers['sec-ch-ua'], '"Chromium";v="143", "Not:A-Brand";v="8", "Google Chrome";v="143"', 'the hints follow the caller\'s UA');
    assert.equal(udoc.headers['sec-ch-ua-platform'], '"Linux"');
  });
  await withEnv({ STARDUST_STEALTH: '0' }, async () => {
    const chrome = stubBrowser({ tier: 'chrome' });
    const ctx = await session.newLiveContext(chrome, {});
    assert.equal(ctx.initScripts, 0, 'the explicit opt-out removes the webdriver spoof');
  });
});
await checkAsync('shared storage state: host jars stay isolated and private, a fresh context loads only its young host jar, caller state wins, and disabled state writes nothing', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-state-'));
  const stored = {
    cookies: [
      { name: 'session', value: 'ok', domain: '.example.com', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' },
      { name: 'other', value: 'no', domain: '.other.example', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' },
    ],
    origins: [
      { origin: 'https://www.example.com', localStorage: [{ name: 'choice', value: 'yes' }] },
      { origin: 'https://other.example', localStorage: [{ name: 'other', value: 'no' }] },
    ],
  };
  const ctx = { storageState: async () => stored };
  assert.equal(await session.persistLiveStorageState(ctx, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), true);
  const stateFile = join(session.liveHostStateDir(LIVE_URL, { stateRoot }), 'storage-state.json');
  const hostState = JSON.parse(readFileSync(stateFile, 'utf8'));
  assert.deepEqual(hostState.cookies.map((c) => c.name), ['session']);
  assert.deepEqual(hostState.origins.map((o) => o.origin), ['https://www.example.com']);
  assert.equal(statSync(stateFile).mode & 0o777, 0o600, 'state file is private');
  assert.equal(await session.dropLiveStorageState(LIVE_URL, { stateRoot, env: { STARDUST_LIVE_STATE: '0' } }), false, 'disabled shared state leaves the jar alone');
  assert.equal(fs.existsSync(stateFile), true);
  assert.equal(await session.dropLiveStorageState(LIVE_URL, { stateRoot }), true, 'a walled host\'s jar entry is dropped (#1050)');
  assert.equal(fs.existsSync(stateFile), false);
  assert.equal(await session.dropLiveStorageState(LIVE_URL, { stateRoot }), false, 'nothing to drop');
  const cleared = { storageState: async () => ({ cookies: [{ name: 'visitor', value: 'denied', domain: '.example.com', path: '/' }, { name: 'cf_clearance', value: 'earned', domain: '.example.com', path: '/' }], origins: stored.origins }) };
  assert.equal(await session.persistLiveStorageState(cleared, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), true);
  assert.equal(await session.dropLiveStorageState(LIVE_URL, { stateRoot }), true);
  assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')), { cookies: [{ name: 'cf_clearance', value: 'earned', domain: '.example.com', path: '/' }], origins: [] }, 'a clearance cookie the browser earned stays, the rest goes');
  assert.equal(await session.dropLiveStorageState(LIVE_URL, { stateRoot }), false, 'a jar of clearance cookies only is not rewritten');
  const aged = new Date(Date.now() - 3600000);
  fs.utimesSync(stateFile, aged, aged);
  assert.equal(await session.persistLiveStorageState(cleared, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), false, 'a context made before a drop never saves again');
  writeFileSync(stateFile, JSON.stringify(await cleared.storageState()));
  fs.utimesSync(stateFile, aged, aged);
  assert.equal(await session.dropLiveStorageState(LIVE_URL, { stateRoot }), true);
  assert.equal(Math.round(statSync(stateFile).mtimeMs), aged.getTime(), 'the kept cookies keep the jar\'s age: the TTL still counts from there');
  assert.equal(await session.dropLiveStorageState(LIVE_URL, { stateRoot, ttlMs: 60000 }), true, 'a jar past its TTL keeps nothing');
  assert.equal(fs.existsSync(stateFile), false);
  // two workers of one crawl: both contexts made before the wall, a third (the retry's) after it
  const worker = stubBrowser({ tier: 'chrome' });
  const before = await session.newLiveContext(worker, { stateUrl: LIVE_URL, stateRoot });
  before.storageState = async () => stored;
  await session.dropLiveStorageState(LIVE_URL, { stateRoot });
  assert.equal(await session.persistLiveStorageState(before, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), false, 'another worker\'s context, made before the wall, does not write the dropped cookies back');
  assert.equal(await session.persistLiveStorageState({ context: () => before, url: () => LIVE_URL }, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), false, 'nor does one of its pages (the consent pass saves through the page)');
  assert.equal(fs.existsSync(stateFile), false);
  const after = await session.newLiveContext(stubBrowser({ tier: 'chrome' }), { stateUrl: LIVE_URL, stateRoot });
  after.storageState = async () => stored;
  assert.equal(await session.persistLiveStorageState(after, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), true, 'a context made after the drop saves');
  // a drop while the browser still answers storageState(): checked when the jar is written, so the drop wins
  let answer;
  const slow = await session.newLiveContext(stubBrowser({ tier: 'chrome' }), { stateUrl: LIVE_URL, stateRoot });
  slow.storageState = () => new Promise((resolve) => { answer = resolve; });
  const late = session.persistLiveStorageState(slow, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 });
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  await session.dropLiveStorageState(LIVE_URL, { stateRoot });
  answer(stored);
  assert.equal(await late, false, 'a save in flight during a drop writes nothing');
  assert.equal(fs.existsSync(stateFile), false);
  // a context made while another process holds the host's lock reads the jar and its generation only after it
  writeFileSync(stateFile, JSON.stringify(stored));
  const hostDir = session.liveHostStateDir(LIVE_URL, { stateRoot });
  const lock = session.tryAcquireLiveLock(hostDir);
  const during = stubBrowser({ tier: 'chrome' });
  const made = session.newLiveContext(during, { stateUrl: LIVE_URL, stateRoot });
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  assert.equal(during.contexts.length, 0, 'the context waits for the lock');
  rmSync(stateFile);
  writeFileSync(join(hostDir, 'storage-generation'), String(Date.now() + 1000));
  lock.release();
  const fresh = await made;
  assert.ok(!('storageState' in during.contexts[0]), 'never the old jar under the new generation');
  fresh.storageState = async () => stored;
  assert.equal(await session.persistLiveStorageState(fresh, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), true);
  // a roster with the apex and www.: the context meets the other host at its first navigation there, before the drop
  const APEX = 'https://example.com/';
  const apexFile = join(session.liveHostStateDir(APEX, { stateRoot }), 'storage-state.json');
  const roamer = await session.newLiveContext(stubBrowser({ tier: 'chrome' }), { stateUrl: LIVE_URL, stateRoot });
  roamer.storageState = async () => ({ cookies: [{ name: 'visitor', value: 'denied', domain: '.example.com', path: '/' }], origins: [] });
  const roamPage = { context: () => roamer, url: () => APEX, waitForTimeout: async () => {} };
  await session.runLiveNavigation(roamPage, APEX, async () => null, { stateRoot, paceMs: 0, maxParallel: 0 });
  await session.dropLiveStorageState(APEX, { stateRoot });
  assert.equal(await session.persistLiveStorageState(roamPage, APEX, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), false, 'the first save on another host is not a fresh start');
  assert.equal(fs.existsSync(apexFile), false);
  // an unreadable generation file: nothing is saved (one warning), until the next drop rewrites it
  writeFileSync(join(hostDir, 'storage-generation'), 'garbage');
  session.resetLivePacing();
  const unread = await stderrOf(async () => {
    assert.equal(await session.persistLiveStorageState(fresh, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), false);
  });
  assert.deepEqual(unread, ['[live-session] WARNING: cannot save shared browser state for www.example.com: the storage-generation file is unreadable: nothing is saved until the next drop rewrites it']);
  await session.dropLiveStorageState(LIVE_URL, { stateRoot });
  const repaired = await session.newLiveContext(stubBrowser({ tier: 'chrome' }), { stateUrl: LIVE_URL, stateRoot });
  repaired.storageState = async () => stored;
  assert.equal(await session.persistLiveStorageState(repaired, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), true, 'the drop rewrote the generation: a new context saves again');
  assert.equal(statSync(session.liveHostStateDir(LIVE_URL, { stateRoot })).mode & 0o777, 0o700, 'host directory is private');

  const browser = stubBrowser({ tier: 'chrome' });
  await session.newLiveContext(browser, { stateUrl: LIVE_URL, stateRoot, stateNow: () => 1001, stateTtlMs: 5000 });
  assert.deepEqual(browser.contexts[0].storageState, hostState, 'only the requested host state is loaded');
  const noHost = stubBrowser({ tier: 'chrome' });
  await session.newLiveContext(noHost, { stateRoot, stateNow: () => 1001, stateTtlMs: 5000 });
  assert.ok(!('storageState' in noHost.contexts[0]), 'a caller without a target host does not receive unrelated state');
  const own = { cookies: [], origins: [{ origin: 'https://caller.example', localStorage: [] }] };
  const ownBrowser = stubBrowser({ tier: 'chrome' });
  await session.newLiveContext(ownBrowser, { storageState: own, stateUrl: LIVE_URL, stateRoot, stateNow: () => 1001 });
  assert.equal(ownBrowser.contexts[0].storageState, own, 'caller state is never replaced');

  let clock = 2000;
  const delayed = {
    storageState: async () => ({ ...hostState, origins: [{ origin: 'https://www.example.com', localStorage: [{ name: 'consent', value: 'accepted' }] }] }),
    waitForTimeout: async (ms) => { clock += ms; },
  };
  assert.equal(await session.persistLiveStorageState(delayed, LIVE_URL, {
    stateRoot, now: () => clock, writeIntervalMs: 5000, waitForRateLimit: true,
  }), true, 'a consent update waits out the write interval instead of being skipped');
  assert.equal(clock, 6000);
  assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')).origins[0].localStorage, [{ name: 'consent', value: 'accepted' }]);

  const disabledRoot = mkdtempSync(join(tmpdir(), 'live-state-off-'));
  assert.equal(await session.persistLiveStorageState(ctx, LIVE_URL, { stateRoot: disabledRoot, now: () => 1000, env: { STARDUST_LIVE_STATE: '0' } }), false);
  assert.deepEqual(readFileSync(stateFile, 'utf8').length > 0, true);
  rmSync(stateRoot, { recursive: true, force: true });
  rmSync(disabledRoot, { recursive: true, force: true });
});
await checkAsync('shared storage state: capture and write failures return false, warn once per host, and never fail gotoLive', async () => {
  session.resetLivePacing();
  const stateRoot = mkdtempSync(join(tmpdir(), 'live-state-errors-'));
  const context = { storageState: async () => { throw new Error('state capture failed\nmore detail'); } };
  const page = stubPage();
  page.context = () => context;
  let response;
  const lines = await stderrOf(async () => {
    assert.equal(await session.persistLiveStorageState(context, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), false);
    assert.equal(await session.persistLiveStorageState(context, LIVE_URL, { stateRoot, now: () => 1000, writeIntervalMs: 0 }), false);
    response = await gotoLive(page, LIVE_URL, {
      settleMs: 0,
      throttle: { stateRoot, paceMs: 0, maxParallel: 0 },
    });
  });
  assert.equal(response, page.last);
  assert.deepEqual(lines, ['[live-session] WARNING: cannot save shared browser state for www.example.com: state capture failed']);

  const blockedRoot = join(stateRoot, 'not-a-directory');
  writeFileSync(blockedRoot, 'occupied');
  const writeLines = await stderrOf(async () => {
    assert.equal(await session.persistLiveStorageState(
      { storageState: async () => ({ cookies: [], origins: [] }) },
      'https://write-failure.example.com/',
      { stateRoot: blockedRoot, now: () => 1000, writeIntervalMs: 0 },
    ), false);
  });
  assert.equal(writeLines.length, 1);
  assert.match(writeLines[0], /^\[live-session\] WARNING: cannot save shared browser state for write-failure\.example\.com: ENOTDIR: not a directory, mkdir /);
  rmSync(stateRoot, { recursive: true, force: true });
});

// ---- the CloudFront / AWS WAF header signature ---------------------------------------------------------------------
const respLike = (status, headers, url = LIVE_URL) => ({ status: () => status, headers: () => headers, url: () => url });
check('challengeMarker: a 403 with server CloudFront or x-cache "Error from cloudfront" is the CloudFront/AWS WAF edge signature; any x-amzn-waf-action header is, whatever the status; a bare 403, a CloudFront 404 or 200 are not; the other vendors are unchanged', () => {
  assert.equal(session.challengeMarker(respLike(403, { server: 'CloudFront', 'x-cache': 'Error from cloudfront' })), 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)');
  assert.equal(session.challengeMarker(respLike(403, { 'x-cache': 'Error from cloudfront' })), 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)');
  assert.equal(session.challengeMarker(respLike(403, { server: 'cloudfront' })), 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)');
  assert.equal(session.challengeMarker(respLike(202, { 'x-amzn-waf-action': 'challenge' })), 'HTTP 202 + CloudFront/AWS WAF edge signature (x-amzn-waf-action: challenge)');
  assert.equal(session.challengeMarker(respLike(405, { 'x-amzn-waf-action': 'captcha', server: 'CloudFront' })), 'HTTP 405 + CloudFront/AWS WAF edge signature (x-amzn-waf-action: captcha)');
  assert.equal(session.challengeMarker(respLike(403, {})), null, 'a bare 403 is an app-level status');
  assert.equal(session.challengeMarker(respLike(404, { server: 'CloudFront', 'x-cache': 'Error from cloudfront' })), null, 'a CloudFront 404 is a missing page, not a block');
  assert.equal(session.challengeMarker(respLike(200, { server: 'CloudFront', 'x-cache': 'Miss from cloudfront' })), null);
  assert.equal(session.challengeMarker(respLike(503, { server: 'CloudFront' })), null, 'only a 403 carries the WAF block by header alone');
  assert.equal(session.challengeMarker(respLike(403, { 'cf-ray': 'abc' })), 'HTTP 403 + Cloudflare edge signature (cf-ray/server)');
  assert.equal(session.challengeMarker(respLike(200, { 'cf-mitigated': 'challenge' })), 'cf-mitigated: challenge');
  assert.equal(session.challengeMarker(respLike(403, { server: 'AkamaiGHost' })), 'HTTP 403 + Akamai edge signature');
  assert.equal(session.challengeMarker(respLike(400, { server: 'AkamaiGHost' })), 'HTTP 400 + Akamai edge signature (bot-management escalation)');
  assert.equal(session.challengeMarker(respLike(429, { server: 'BigIP' })), 'HTTP 429 + F5/Imperva edge signature', 'the header F5 actually sends');
  assert.equal(session.challengeMarker(respLike(503, { server: 'BIG-IP' })), 'HTTP 503 + F5/Imperva edge signature');
  assert.equal(session.challengeMarker(null), null);
  assert.equal(session.isChallengeResponse(respLike(403, { server: 'CloudFront' })), true);
  assert.equal(session.isChallengeResponse(respLike(403, {})), false);
});
await checkAsync('gotoLive: a CloudFront 403 throws BotChallengeError with the CloudFront/AWS WAF marker — the page is read for a CAPTCHA alone; a bare 403 stays a LiveHTTPError', async () => {
  const blocked = stubPage({ status: 403, headers: { server: 'CloudFront', 'x-cache': 'Error from cloudfront' } });
  await assert.rejects(gotoLive(blocked, LIVE_URL, { settleMs: 0 }), { name: 'BotChallengeError', marker: 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)' });
  assert.equal(blocked.calls.evaluate, 1);
  const waf = stubPage({ status: 202, headers: { 'x-amzn-waf-action': 'challenge' } });
  await assert.rejects(gotoLive(waf, LIVE_URL, { settleMs: 0 }), { name: 'BotChallengeError', marker: 'HTTP 202 + CloudFront/AWS WAF edge signature (x-amzn-waf-action: challenge)' });
  const bare = stubPage({ status: 403, headers: {} });
  await assert.rejects(gotoLive(bare, LIVE_URL, { settleMs: 0 }), { name: 'LiveHTTPError', status: 403 });
});

check('shotPlan / layoutOverflow (#602): a page at Chrome\'s layout maximum gets the viewport and the reason, a tall one is capped by a fullPage clip, an ordinary or unmeasured one the full page', () => {
  assert.equal(session.LAYOUT_MAX_PX, 2 ** 25);
  assert.equal(session.layoutOverflow({ w: 1440, h: 2862 }), null);
  assert.equal(session.layoutOverflow(null), null);
  for (const size of [{ w: 33554432, h: 33554432 }, { w: 1440, h: 33554432 }, { w: 33554432, h: 900 }]) {
    assert.match(session.layoutOverflow(size), /^layout overflow: .*Chrome's layout maximum — a CSS defect on the source page/);
    const plan = session.shotPlan(size, 1440);
    assert.deepEqual([plan.mode, plan.clip], ['viewport', null]);
    assert.match(plan.reason, /^layout overflow/);
  }
  assert.deepEqual(session.shotPlan({ w: 1440, h: 12074 }, 1440), { mode: 'fullPage', clip: null, reason: null });
  assert.deepEqual(session.shotPlan(null, 1440), { mode: 'fullPage', clip: null, reason: null }, 'a page that could not be measured is captured as before');
  assert.deepEqual(session.shotPlan({ w: NaN, h: 10 }, 1440).mode, 'fullPage');
  const tall = session.shotPlan({ w: 1440, h: 60000 }, 1440);
  assert.deepEqual([tall.mode, tall.clip], ['capped', { x: 0, y: 0, width: 1440, height: session.SHOT_MAX_HEIGHT }]);
  assert.equal(session.shotPlan({ w: 1440, h: 60000 }, 1440, { maxHeight: 70000 }).mode, 'fullPage');
  assert.equal(session.shotPlan({ w: 6000, h: 2000 }, 1440).mode, 'viewport', 'wider than 4 viewports');
  assert.equal(typeof session.pageSizeInPage, 'function');
});

// installFastClose: a stub browser whose "browser process" is a real child process, so the SIGTERM is real.
const fakeBrowserProcess = (ignoreSigterm = false) => spawn(process.execPath, ['-e', `${ignoreSigterm ? "process.on('SIGTERM', () => {});" : ''} setInterval(() => {}, 1000);`], { stdio: 'ignore' });
const fastCloseStub = (child, { cdpFails = false } = {}) => {
  const calls = []; const onDisconnect = []; let connected = true;
  const disconnect = () => { connected = false; onDisconnect.splice(0).forEach((fn) => fn()); };
  child.once('exit', disconnect);
  const browser = {
    newBrowserCDPSession: async () => {
      if (cdpFails) throw new Error('CDP unavailable');
      return { send: async (method) => { calls.push(method); return { processInfo: [{ type: 'renderer', id: 1 }, { type: 'browser', id: child.pid }] }; }, detach: async () => {} };
    },
    isConnected: () => connected,
    contexts: () => [{ close: async () => { calls.push('context 1'); } }, { close: async () => { calls.push('context 2'); throw new Error('already closed'); } }],
    once: (event, fn) => { if (event === 'disconnected') onDisconnect.push(fn); },
    close: async () => { calls.push(connected ? 'playwright close (connected)' : 'playwright close (exited)'); connected = false; },
  };
  return { browser, calls };
};

await checkAsync('installFastClose: close() closes every context (one failing), SIGTERMs the browser pid from CDP, then lets Playwright finish', async () => {
  const child = fakeBrowserProcess();
  const { browser, calls } = fastCloseStub(child);
  assert.equal(await session.installFastClose(browser), browser);
  assert.equal(browser.stardustFastClose, true);
  const t = Date.now();
  await browser.close();
  assert.ok(Date.now() - t < 2000, `closed in ${Date.now() - t} ms`);
  assert.equal(child.signalCode, 'SIGTERM');
  assert.deepEqual(calls, ['SystemInfo.getProcessInfo', 'context 1', 'context 2', 'playwright close (exited)']);
});

await checkAsync('installFastClose: no CDP (or no browser pid) leaves Playwright\'s close untouched; a browser without CDP is returned as is', async () => {
  const child = fakeBrowserProcess();
  try {
    const { browser, calls } = fastCloseStub(child, { cdpFails: true });
    const original = browser.close;
    await session.installFastClose(browser);
    assert.equal(browser.close, original);
    assert.equal(browser.stardustFastClose, undefined);
    await browser.close();
    assert.deepEqual(calls, ['playwright close (connected)']);
    assert.equal(child.exitCode, null, 'the process was not signalled');
    const bare = {};
    assert.equal(await session.installFastClose(bare), bare);
  } finally { child.kill('SIGKILL'); }
});

await checkAsync('installFastClose: a browser that heeds no SIGTERM is killed after the exit wait', async () => {
  const child = fakeBrowserProcess(true);
  try {
    await new Promise((r) => setTimeout(r, 300)); // the child installs its SIGTERM handler
    const { browser, calls } = fastCloseStub(child);
    await session.installFastClose(browser);
    const t = Date.now();
    await browser.close();
    assert.ok(Date.now() - t >= 2900, `waited ${Date.now() - t} ms`);
    assert.equal(child.signalCode, 'SIGKILL');
    assert.equal(calls.at(-1), 'playwright close (exited)');
  } finally { child.kill('SIGKILL'); }
});

await checkAsync('the loads of a project\'s live pages are counted in it: not ours, no query, nothing outside a project; a named file comes first', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'live-loads-')); const was = process.cwd(); process.chdir(dir);
  try {
    session.logLiveNavigation('https://shop.example/a', {}); assert.equal(fs.existsSync('stardust'), false); mkdirSync('stardust');
    for (const url of ['https://shop.example/a?token=1#b', 'https://main--x--y.aem.page/a', 'http://localhost:3000/a']) session.logLiveNavigation(url, {});
    const lines = readFileSync(session.LIVE_LOADS, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); assert.deepEqual(lines.map((l) => l.url), ['https://shop.example/a']); assert.ok(Date.parse(lines[0].at));
    session.logLiveNavigation('https://shop.example/c?d', { STARDUST_LIVE_NAV_LOG: 'named.jsonl' }); assert.match(readFileSync('named.jsonl', 'utf8'), /"url":"https:\/\/shop\.example\/c\?d"/); assert.equal(readFileSync(session.LIVE_LOADS, 'utf8').trim().split('\n').length, 1);
  } finally { process.chdir(was); }
});

process.chdir(tmpdir()); rmSync(GOTO_STATE_ROOT, { recursive: true, force: true });
console.log(failed ? `\n${failed} of ${checks} checks failing` : `\nlive-session: all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
