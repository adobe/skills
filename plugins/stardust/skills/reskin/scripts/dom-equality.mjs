#!/usr/bin/env node
/**
 * skills/reskin/scripts/dom-equality.mjs — the reskin CONTENT GATE.
 *
 * Adapted from github.com/aemcoder/skills — skills/snowflake/scripts/
 * dom-equality.mjs (Apache-2.0). Attribution retained per that license.
 *
 * Adaptations for the reskin profile (validated in experiment UC2-E1):
 *   - PRIMARY (gating) checks: visible text (whitespace-normalized,
 *     BYTE-identical) and the visible-image src list (ORDER-sensitive,
 *     URL-normalized to host+path — query strings carry cache-busters; a
 *     localized image is compared by its data-source-src).
 *   - INFORMATIONAL (non-gating): element count, tag+class sequence — a
 *     reskin intentionally re-structures markup, so structure cannot gate.
 *   - Multi-scope SOURCE: comma-separated selectors captured in order and
 *     concatenated — real pages don't keep all content under one root (the
 *     experiment's hero + carousel lived inside <header>, not #content).
 *   - The shared normalization ledger (source-normalize.mjs / --normalize)
 *     is applied to the SOURCE side before capture — the SAME file the
 *     content-model capture used, so both ends measure identically.
 *   - Visible-only image comparison on both sides (hidden carousel clones /
 *     responsive duplicate menus poison raw img lists), using the SHARED
 *     collector capture-content.mjs uses (source-normalize.mjs CONTENT_IMAGES)
 *     so capture and gate can never drift on image counts. The source also
 *     counts a photo painted as a CSS background (a hero, a feature tile):
 *     the render must show it as an <img>.
 *   - Image crop (gating): each visible image's shown REGION of its own pixels
 *     (object-fit, object-position and clipping ancestors, source-normalize.mjs
 *     IMG_CROP) on both sides. The rendered frame keeps its size; it must
 *     show the area the source shows: FAIL when more than --crop-tolerance of
 *     the rendered region lies outside the source's, or when the source
 *     anchors the image off-centre and the render crops it elsewhere. Each
 *     failure names the object-position that fixes it.
 *   - Live navigation via the shared browser.mjs module (F-G/F-R1):
 *     real-Chrome UA + the standard request headers (UA alone still 403s on
 *     Akamai), domcontentloaded on live targets, webdriver spoof, challenge
 *     detection. This gate RE-CRAWLS the live source at gate time — a bot
 *     challenge or a degraded source page FAILS LOUD (exit 3), it is never
 *     gated against: measuring an interstitial as the source is the byte
 *     gate's own correctness bug. Local/file targets (including the
 *     rendered page and file-path sources) keep the legacy networkidle path.
 *   - Measurement normalisation (source-normalize.mjs measurePrep), both
 *     sides, measured then restored: closed <details>, closed <dialog>s and
 *     aria-expanded="false" panels are opened; on the rendered side EDS
 *     fragment and modal links are resolved from <path>.plain.html in place
 *     and EDS content outside main (a sticky tray) is read after the scope.
 *     That content is OPTIONAL: counted where the other side has the same
 *     text/images at that position, dropped from both sides where not.
 *     Content one side shows stays required. The report lists what ran.
 *   - Live data widgets (live-widget.mjs): a source region with form fields
 *     AND charts its scripts draw changes at run time. With its one
 *     rendered counterpart (same fields, same first text, no heading) both
 *     sides are measured without the pair and the report lists it n/a;
 *     without one, both are measured whole. The evidence is written beside
 *     the report for slot-coverage and parity (empty when nothing is n/a).
 *
 * Usage:
 *   node dom-equality.mjs --source <url|file> --rendered <url|file> --report <path>
 *     [--source-scope 'selA,selB']   default "main" ("!" suffix tolerated, ignored)
 *     [--rendered-scope <sel>]       default "main"
 *     [--normalize <ledger.mjs>]     source-side ledger; MUST be the same
 *                                    file capture-content.mjs was given
 *     [--ua <string>]                user agent (default: live-session's
 *                                    real-Chrome UA + standard headers)
 *     [--wait-until <state>]         live-target goto waitUntil (default
 *                                    domcontentloaded; local/file keep
 *                                    networkidle)
 *     [--headed]                     headed stealth real Chrome (escalation
 *                                    for bot-managed sites)
 *     [--locale <tag>]               pin Accept-Language + locale
 *     [--crops-out <json>]           write both sides' per-image framing (region, fit, position, box,
 *                                    natural; the source's is what a renderer copies)
 *     [--crop-tolerance <points>]    share of a rendered image's shown region that may
 *                                    lie outside the source's (default 10, 0–100)
 *     [--wait-eds]                   settle the RENDERED page's EDS decoration (body.appear,
 *                                    every data-section-status / data-block-status "loaded")
 *                                    before measuring; on by default when --rendered is an EDS
 *                                    host (aem.page/live, hlx.page/live, DEPLOY_VERIFY_ORIGIN).
 *                                    A stall exits 2 "stalled decoration: …" and measures nothing
 *     [--eds-timeout <ms>]           settle bound (default 20000)
 *     [--deltas <json>]              the page's declared source → preview differences
 *                                    (reskin/deltas/<slug>.json, deployed/deltas.mjs): text.allow
 *                                    entries rewrite the SOURCE text before it is compared, and
 *                                    `images` swaps the host+path image list for count + alt +
 *                                    width (the rendered widths above 0). The report gains a
 *                                    "Declared deltas" section (applied with counts; unused = a
 *                                    declared entry that matched nothing, also a WARNING line on
 *                                    stdout). "blocking": false makes a failed check exit 0 with an
 *                                    ADVISORY line on stdout. Absent, nothing above changes.
 *
 * Writes: the markdown report to --report <path> (parent directories are created)
 * and the live widget evidence beside it (live-widget.mjs widgetFile); nothing else. The PASS/FAIL line goes to stderr.
 *
 * Exit: 0 PASS (text + images + image crop), 1 FAIL, 2 setup error (incl. a stalled decoration, an invalid
 *       --deltas file), 3 bot challenge / blocked live source (fail loud, never measured).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const opts = { 'source-scope': 'main', 'rendered-scope': 'main', 'wait-until': 'domcontentloaded' };
  // Enumerated value-taking flags — an unknown --flag (e.g. a typo like
  // --source-scpoe) must be rejected, not silently stored and defaulted.
  const VALUE_FLAGS = new Set(['source', 'rendered', 'report', 'source-scope', 'rendered-scope', 'normalize', 'ua', 'wait-until', 'locale', 'eds-timeout', 'deltas', 'crop-tolerance', 'crops-out']);
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--headed') opts.headed = true;
    else if (a === '--wait-eds') opts.waitEds = true;
    else if (a.startsWith('--') && VALUE_FLAGS.has(a.slice(2))) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--') || (a === '--deltas' && !v.trim())) { console.error(`[dom-equality] ${a} needs a value`); process.exit(2); }
      opts[a.slice(2)] = v; i += 1;
    }
    else { console.error(`[dom-equality] unknown arg: ${a}`); process.exit(2); }
  }
  return opts;
}

const args = parseArgs(process.argv);
if (args.help || !args.source || !args.rendered || !args.report) {
  console.log('usage: node dom-equality.mjs --source <url|file> --rendered <url|file> --report <path>');
  console.log('         [--source-scope selA,selB] [--rendered-scope main] [--normalize ledger.mjs]');
  console.log('         [--ua <string>] [--wait-until domcontentloaded] [--headed] [--locale <tag>]');
  console.log('         [--wait-eds] [--eds-timeout <ms>] [--deltas <json>] [--crop-tolerance <points>] [--crops-out <json>]');
  console.log('Gates on byte-equal normalized visible text + ordered visible-image set, and on image crop: each rendered');
  console.log('image shows the area of it the source shows (at most --crop-tolerance, default 10, % outside; the source\'s');
  console.log('off-centre anchor kept). The frame may be smaller; how much is shown is reported, not gated.');
  console.log('Structure (element count, tag sequence) is reported but informational.');
  console.log('Live targets get the shared live-session hardening (real-Chrome UA + standard headers,');
  console.log('domcontentloaded, challenge detection); escalate bot-managed sites with --headed.');
  console.log('--wait-eds settles the rendered page\'s EDS decoration first (default on for an EDS host,');
  console.log('bounded by --eds-timeout, 20000 ms); a stall exits 2 and measures nothing.');
  console.log('--deltas <json> applies the page\'s declared source → preview differences (text, images) and reports each one');
  console.log('applied or unused; "blocking": false in it makes a failure advisory (exit 0, ADVISORY on stdout).');
  console.log('Exit: 0 pass, 1 fail, 2 setup error, 3 bot challenge / blocked live source (never measured).');
  process.exit(args.help ? 0 : 2);
}
const cropTolerance = Object.hasOwn(args, 'crop-tolerance') ? Number(args['crop-tolerance']) : 10;
if (!(cropTolerance >= 0 && cropTolerance <= 100)) {
  console.error(`[dom-equality] --crop-tolerance needs a number of percentage points from 0 to 100, got "${args['crop-tolerance']}"`);
  process.exit(2);
}
if (Object.hasOwn(args, 'eds-timeout') && !/^[1-9]\d*$/.test(args['eds-timeout'])) {
  console.error(`[dom-equality] --eds-timeout needs a positive integer (milliseconds), got "${args['eds-timeout']}"`);
  process.exit(2);
}

// Siblings are imported here, after the --help guard: --help answers from a directory holding only this script.
// browser.mjs lives in the master skill's scripts dir (two layouts, resolved by eds.mjs: the plugin tree and
// the documented project copy stardust/scripts/reskin ↔ stardust/scripts/stardust).
let eds; let live; let normalizeLib; let widgetLib;
try {
  eds = await import('./deployed/eds.mjs');
  live = await eds.loadLiveSession();
  normalizeLib = await import('./source-normalize.mjs');
  widgetLib = await import('./live-widget.mjs');
} catch (e) {
  if (e.name !== 'UsageError' && e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  console.error(`[dom-equality] ${e.message.split('\n')[0]}`);
  console.error('Copy skills/reskin/scripts/* (deployed/ and figma/ included) and the master skill\'s scripts into the project (SKILL.md § Setup).');
  process.exit(2);
}
const { edsSettle, isEdsHost } = eds;
const { goto, isLiveHttpUrl, loadPlaywright, newLiveContext, openBrowser, gotoLive } = live;
const { loadNormalize, CONTENT_IMAGES, PLAIN_TABS, IMG_CROP, compareCrops, compareRegions } = normalizeLib;
const { measurePrep, measureRestore, IMG_GROUP, parseMarked, flattenSegments, groupRanges, alignOptional, keptItems } = normalizeLib;
const { findSourceWidgets, findRenderedWidgets, setWidgetsHidden, writeWidgets, CHART_AREA, CHART_SHAPES, LEAD } = widgetLib;

try { await loadPlaywright(); } catch (e) {
  console.error(`[dom-equality] ${e.message}`);
  process.exit(2);
}

const toUrl = (p) => (/^(https?|file):/.test(p) ? p : pathToFileURL(resolve(p)).href);
const renderedUrl = toUrl(args.rendered);
const die = (m, c = 2) => { console.error(`[dom-equality] ${m}`); process.exit(c); };
const waitEds = !!args.waitEds || isEdsHost(renderedUrl);
const edsTimeoutMs = args['eds-timeout'] ? Number(args['eds-timeout']) : 20000;
// --deltas: loaded here, after the --help guard, and validated before a browser starts.
let deltasLib = null; let deltas = null;
if (args.deltas) {
  try {
    deltasLib = await import('./deployed/deltas.mjs');
    deltas = deltasLib.loadDeltas(args.deltas);
  } catch (e) {
    if (e.name !== 'UsageError' && e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    die(e.message);
  }
}
const { script: NORMALIZE, source: normalizeSource } = await loadNormalize(args.normalize);

const browser = await openBrowser({ mode: args.headed ? 'headed' : 'plain' });

async function capture(url, scopeList, normalize, rendered = false, wants = []) {
  // UA + standard headers + webdriver spoof (live-session) — harmless on
  // local/file targets, mandatory on live ones (F-G/F-R1).
  const ctx = await newLiveContext(browser, {
    ua: args.ua, locale: args.locale, viewport: { width: 1440, height: 900 },
    stateUrl: url,
  });
  const page = await ctx.newPage();
  let navErr = null;
  if (isLiveHttpUrl(url)) {
    // The gate re-crawls the LIVE source here — a challenge/blocked
    // interstitial or an HTTP >= 400 page must fail loud, never be measured
    // as the source (the byte gate's correctness depends on it).
    // solveWindow only under --headed: headless clearance never lands, and
    // the solve loop would spend the Akamai block budget (1 hit vs up to 4).
    try {
      await gotoLive(page, url, { waitUntil: args['wait-until'], timeoutMs: 60000, settleMs: 0, solveWindow: !!args.headed });
    } catch (e) {
      console.error(`[dom-equality] ${e.message}`);
      await browser.close();
      process.exit(e.name === 'BotChallengeError' ? 3 : 2);
    }
  } else {
    // local/file target (rendered page, saved source snapshot) — legacy path.
    navErr = await goto(page, url, { waitUntil: 'networkidle', timeout: 60000 }).then(() => null, (e) => e);
  }
  if (rendered && waitEds) {
    const { stalled } = await edsSettle(page, { timeoutMs: edsTimeoutMs });
    if (stalled.length) { await browser.close(); die(`stalled decoration: ${stalled.join(', ')}`); }
  }
  await page.waitForTimeout(2000);
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 700) {
      window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 150));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1500);
  // image crop needs each image's natural size: wait (bounded) for the images the scroll pass started to finish
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 8000 }).catch(() => {});
  if (normalize) { await page.evaluate(NORMALIZE); await page.waitForTimeout(300); }
  const prep = await page.evaluate(measurePrep, { scopes: scopeList, resolve: rendered, plainTabs: PLAIN_TABS });
  // Live data widgets (live-widget.mjs): found on the source with their evidence, then their one counterpart each on
  // the render; each side is also measured without them (data.without), which the comparison uses only when every
  // source widget has its counterpart.
  const widgets = rendered
    ? (wants.length ? await page.evaluate(findRenderedWidgets, { scope: scopeList, wants }) : [])
    : await page.evaluate(findSourceWidgets, { scopes: scopeList.split(',').map((s) => s.trim().replace(/!$/, '')), area: CHART_AREA, shapes: CHART_SHAPES, lead: LEAD });
  const collect = () => page.evaluate(({ sl, contentImagesSrc, imgCropSrc, imgGroupSrc, backgrounds }) => {
    const sels = sl.split(',').map((s) => s.trim().replace(/!$/, ''));
    const scopes = sels.map((s) => document.querySelector(s));
    if (scopes.some((s) => !s)) return { error: `scope missing among: ${sl}` };
    // Shared image collector — the SAME code capture-content.mjs ran at capture time (source-normalize.mjs
    // CONTENT_IMAGES): no capture↔gate drift. The source counts its CSS background photos too; the rendered page
    // authors every content image as <img>, so its CSS backgrounds are design.
    const contentImages = (0, eval)(contentImagesSrc);
    const imgCrop = (0, eval)(imgCropSrc);
    const imgGroup = (0, eval)(imgGroupSrc);
    const fileOf = (u) => { try { return new URL(u, location.href).pathname.split('/').pop(); } catch { return u; } };
    const all = scopes.flatMap((sc) => Array.from(sc.querySelectorAll('*'))).filter((e) => !e.closest('[data-stardust-mark], [data-stardust-splice]'));
    const entries = contentImages(scopes, { backgrounds });
    const imgs = entries.map((e) => e.el);
    const box = (el) => el.getBoundingClientRect();
    return {
      elementCount: all.length,
      tagSequence: all.map((e) => e.tagName.toLowerCase() + ((typeof e.className === 'string' && e.className.trim()) ? '.' + e.className.trim().split(/\s+/)[0] : '')),
      markedText: scopes.map((sc) => sc.innerText || '').join(' '),
      imageSrcs: entries.map((e) => (e.background ? e.src : e.el.dataset.sourceSrc || e.src)),
      imageGroups: imgs.map(imgGroup),
      // A background's alt is the aria-label of a role="img" host, as capture-content records it; its crop is unmeasured.
      images: entries.map(({ el, background }) => ({ alt: (background ? (el.getAttribute('role') === 'img' ? el.getAttribute('aria-label') : '') : el.getAttribute('alt')) ?? '', width: Math.round(box(el).width) })),
      crops: entries.map(({ el, src, background }) => (background ? { region: null, fraction: null, label: fileOf(src) } : { ...imgCrop(el), label: el.getAttribute('alt') || fileOf(src) })),
    };
  }, { sl: scopeList, contentImagesSrc: CONTENT_IMAGES, imgCropSrc: IMG_CROP, imgGroupSrc: IMG_GROUP, backgrounds: !rendered });
  const data = await collect();
  if (widgets.length && widgets.every((w) => w.found !== false)) {
    await page.evaluate(setWidgetsHidden, true);
    data.without = await collect();
    await page.evaluate(setWidgetsHidden, false);
  }
  await page.evaluate(measureRestore);
  await page.close();
  for (const d of [data, data.without].filter(Boolean)) {
    if (d.error) die(`${d.error} (page: ${url}${navErr ? ` — navigation failed: ${navErr.message.split('\n')[0]}` : ''})`);
    d.prep = prep;
    d.flat = flattenSegments(parseMarked(d.markedText));
  }
  data.widgets = widgets;
  return data;
}

console.error(`[dom-equality] capturing source ${args.source} scope=${args['source-scope']} normalize=${normalizeSource}`);
let src = await capture(toUrl(args.source), args['source-scope'], true);
console.error(`[dom-equality] capturing rendered ${args.rendered} scope=${args['rendered-scope']}`);
let rnd = await capture(renderedUrl, args['rendered-scope'], false, true, src.widgets);
await browser.close();

// Live data widgets: n/a on both sides only when every one the source shows has its counterpart on the render
// (live-widget.mjs); else both pages are measured whole. The evidence is written either way (empty without
// widgets), so slot-coverage and parity never read an earlier run's.
const widgetsNa = src.widgets.length > 0 && rnd.widgets.length === src.widgets.length && rnd.widgets.every((w) => w.found) && !!src.without && !!rnd.without;
const widgetRows = src.widgets.map((w, k) => ({ ...w, slot: rnd.widgets[k]?.slot ?? null, found: !!rnd.widgets[k]?.found, why: rnd.widgets[k]?.why ?? null }));
if (widgetsNa) { src = { ...src.without, widgets: src.widgets }; rnd = { ...rnd.without, widgets: rnd.widgets }; }
if (args.report) writeWidgets(args.report, args.rendered, { at: new Date().toISOString(), source: args.source, widgets: widgetsNa ? widgetRows.map(({ slot, fields, charts, canvas, lead, after, labels, chars }) => ({ slot, fields, charts, canvas, lead, after, labels, sourceChars: chars })) : [] });

// --deltas: a text delta maps the source's text to what the preview renders, so it rewrites the SOURCE side before
// the comparison (everything below, the report's source length and divergence snippet included, reads that text).
// Applied per run of required / optional words (a delta does not span a revealed region's edge); with nothing
// revealed that is the whole text, as before.
let textDeltas = null;
if (deltas) {
  const runs = [];
  src.flat.words.forEach((w, k) => {
    const g = src.flat.groups[k]; const last = runs[runs.length - 1];
    if (last && last.g === g) last.t += ` ${w}`; else runs.push({ g, t: w });
  });
  if (!runs.length) runs.push({ g: 0, t: '' });
  textDeltas = deltasLib.applyTexts(runs.map((r) => r.t), deltas);
  src.flat = flattenSegments(runs.map((r, k) => ({ t: `${textDeltas.texts[k]} `, opt: r.g > 0 })));
}

// Measurement normalisation: optional (revealed / resolved) words count where the other side holds the same words
// at that position, else they drop out of both sides; the comparisons below read the kept text and images.
const textAlign = alignOptional(src.flat.words, rnd.flat.words, src.flat.opt, rnd.flat.opt);
src.visibleText = keptItems(src.flat.words, src.flat.opt, textAlign.skipA).join(' ');
rnd.visibleText = keptItems(rnd.flat.words, rnd.flat.opt, textAlign.skipB).join(' ');

// --- PRIMARY: visible text (byte-identical after whitespace normalization) ---
const textMatch = src.visibleText === rnd.visibleText;
let textDiff = null;
if (!textMatch) {
  let i = 0;
  const min = Math.min(src.visibleText.length, rnd.visibleText.length);
  while (i < min && src.visibleText[i] === rnd.visibleText[i]) i += 1;
  textDiff = {
    sourceLen: src.visibleText.length, renderedLen: rnd.visibleText.length, firstDivergence: i,
    sourceSnippet: src.visibleText.slice(Math.max(0, i - 40), i + 80),
    renderedSnippet: rnd.visibleText.slice(Math.max(0, i - 40), i + 80),
  };
}

// --- PRIMARY: visible image srcs (ordered; URL-normalized to host+path) -----
// With deltas.images: count + alt + rendered width instead (deployed/deltas.mjs compareImages).
const normSrc = (u) => { try { const x = new URL(u, 'http://x'); return x.hostname + x.pathname; } catch { return u; } };
const imgKey = (side) => (deltas?.images ? side.images.map((i) => i.alt.replace(/\s+/g, ' ').trim()) : side.imageSrcs.map(normSrc));
const imgOpt = { src: groupRanges(src.imageGroups), rnd: groupRanges(rnd.imageGroups) };
const imgAlign = alignOptional(imgKey(src), imgKey(rnd), imgOpt.src, imgOpt.rnd);
for (const [side, opt, skip] of [[src, imgOpt.src, imgAlign.skipA], [rnd, imgOpt.rnd, imgAlign.skipB]]) {
  for (const k of ['imageSrcs', 'images', 'crops']) side[k] = keptItems(side[k], opt, skip);
}
const srcImgs = src.imageSrcs.map(normSrc);
const rndImgs = rnd.imageSrcs.map(normSrc);
const imgDiffs = [];
const imageCheck = deltas?.images ? deltasLib.compareImages(src.images, rnd.images, deltas.images) : null;
if (!imageCheck) {
  if (srcImgs.length !== rndImgs.length) imgDiffs.push({ type: 'count', source: srcImgs.length, rendered: rndImgs.length });
  for (let i = 0; i < Math.min(srcImgs.length, rndImgs.length); i += 1) {
    if (srcImgs[i] !== rndImgs[i]) imgDiffs.push({ type: 'mismatch', index: i, source: srcImgs[i], rendered: rndImgs[i] });
  }
}
const imageMatch = imageCheck ? imageCheck.pass : imgDiffs.length === 0;

// --- PRIMARY: image crop (the area of each image the render shows vs the source's) -----
// Pairs by order, so it runs whenever the counts agree — with or without deltas.images (a preview's media-bus
// srcs differ from the source's, its images still pair one to one).
const cropCheck = compareRegions(src.crops, rnd.crops, { tolerance: cropTolerance / 100 });
const shownCheck = compareCrops(src.crops, rnd.crops, { tolerance: 0.1 }); // informational: how much of each image shows
if (args['crops-out']) {
  mkdirSync(dirname(resolve(args['crops-out'])), { recursive: true });
  writeFileSync(args['crops-out'], JSON.stringify({ source: args.source, rendered: args.rendered, viewport: 1440, sourceImages: src.crops, renderedImages: rnd.crops }, null, 2));
}
const pct = (f) => `${Math.round(f * 100)}%`;

// --- INFORMATIONAL: structure ----------------------------------------------
const countDelta = rnd.elementCount - src.elementCount;
let firstTagDivergence = -1;
const minT = Math.min(src.tagSequence.length, rnd.tagSequence.length);
for (let i = 0; i < minT; i += 1) if (src.tagSequence[i] !== rnd.tagSequence[i]) { firstTagDivergence = i; break; }

const pass = textMatch && imageMatch && cropCheck.pass;
// what measurement normalisation did, on each side (measured only, the page is restored afterwards)
const optCount = (opt, skip) => [opt.reduce((n, [a, b]) => n + b - a, 0), opt.reduce((n, [a, b], k) => n + (skip.has(k) ? 0 : b - a), 0)];
const sideLine = (side, textSkip, imgSkip, opt) => {
  const p = side.prep; const parts = [`${p.details} details opened`];
  if (p.dialogs) parts.push(`${p.dialogs} dialogs opened`);
  if (p.panels) parts.push(`${p.panels} aria-controls panels revealed`);
  if (side === rnd) {
    parts.push(`${p.fragments.length} fragments resolved${p.fragments.length ? ` (${p.fragments.join(', ')})` : ''}`);
    parts.push(`${p.modals.length} modals resolved${p.modals.length ? ` (${p.modals.join(', ')})` : ''}`);
    if (p.outside) parts.push(`${p.outside} EDS regions outside main read`);
    if (p.deduped.length) parts.push(`already shown, not added: ${p.deduped.join(', ')}`);
    if (p.failed.length) parts.push(`fetch FAILED: ${p.failed.join(', ')}`);
  }
  const [w, wk] = optCount(side.flat.opt, textSkip); const [m, mk] = optCount(opt, imgSkip);
  parts.push(`optional words counted ${wk}/${w}, optional images counted ${mk}/${m}`);
  return parts.join(', ');
};
const normalisationLine = `Measurement normalisation (measured only, page restored): source — ${sideLine(src, textAlign.skipA, imgAlign.skipA, imgOpt.src)}; rendered — ${sideLine(rnd, textAlign.skipB, imgAlign.skipB, imgOpt.rnd)}`;
const tick = (b) => (b ? 'PASS' : 'FAIL');
let md = `# Content gate — DOM equality report (reskin profile)\n\n`;
md += `- Source: ${args.source} (scopes: \`${args['source-scope']}\`, normalize: \`${normalizeSource}\`)\n`;
md += `- Rendered: ${args.rendered} (scope: \`${args['rendered-scope']}\`)\n`;
md += `- Generated: ${new Date().toISOString()}\n`;
md += `- ${normalisationLine}\n\n`;
md += `## Primary checks (gating)\n\n`;
md += `| Check | Source | Rendered | Status |\n|---|---|---|---|\n`;
md += `| Visible text (normalized chars) | ${src.visibleText.length} | ${rnd.visibleText.length} | ${tick(textMatch)} |\n`;
md += `| ${imageCheck ? `Visible images (${deltas.images})` : 'Visible image srcs (ordered)'} | ${srcImgs.length} | ${rndImgs.length} | ${tick(imageMatch)} |\n`;
md += `| Image crop area (same area as the source, ≤${cropTolerance}% outside) | ${cropCheck.measured} measured${cropCheck.unpaired ? `, ${cropCheck.unpaired} unpaired (another image at that position)` : ''} | ${cropCheck.wrong.length} wrong area | ${cropCheck.skipped ? `not run (${cropCheck.skipped})` : tick(cropCheck.pass)} |\n\n`;
md += `**Overall: ${pass ? 'PASS' : 'FAIL'}**\n\n`;
if (widgetRows.length) {
  const fieldsLine = (f) => Object.entries(f).map(([k, n]) => `${n} ${k}`).join(', ');
  md += `### Live data widgets${widgetsNa ? ' (n/a: the dynamics owner\'s, stardust/dynamic-features.md)' : ' (judged: not every one has its counterpart on the render)'}\n\n`;
  for (const w of widgetRows) md += `- ${w.found ? `rendered slot ${w.slot ?? '(an EDS section)'}` : `no counterpart: ${w.why}`} — source "${w.lead}…": ${fieldsLine(w.fields)}, ${w.charts} svg chart(s), ${w.canvas} canvas; ${widgetsNa ? `${w.chars} source chars and the counterpart's text and images not compared` : 'compared as is'}\n`;
  md += '\n';
}
// deltas: blocking false turns a failure into an advisory (the exit code stays 0).
const advisory = !!deltas && !pass && !deltasLib.isBlocking(deltas);
if (advisory) md += `${deltasLib.ADVISORY}: the failed checks are reported, the exit code is 0\n\n`;
if (textDiff) {
  md += `### Text divergence\n\nFirst divergent char at ${textDiff.firstDivergence} (source ${textDiff.sourceLen} / rendered ${textDiff.renderedLen} chars).\n\n`;
  md += `Source:\n\n> …${textDiff.sourceSnippet}…\n\nRendered:\n\n> …${textDiff.renderedSnippet}…\n\n`;
}
if (!imageMatch) {
  md += `### Image divergences\n\n`;
  if (imageCheck) md += `- ${imageCheck.detail.split('; ').slice(0, 20).join('\n- ')}\n`;
  imgDiffs.slice(0, 20).forEach((d) => {
    md += d.type === 'count'
      ? `- count: source=${d.source} rendered=${d.rendered}\n`
      : `- [${d.index}] source=\`${d.source}\` rendered=\`${d.rendered}\`\n`;
  });
  md += `\n`;
}
if (!cropCheck.pass) {
  md += `### Image crop divergences\n\nThese images show a different area than the source shows of them (object-fit / object-position / clipping, at 1440px):\n\n`;
  md += `| # | Image | Natural | Source (box, fit, position) | Rendered (box, fit, position) | Rendered area inside the source's | Fix |\n|---|---|---|---|---|---|---|\n`;
  cropCheck.wrong.forEach((w) => {
    md += `| ${w.index} | ${w.label} | ${w.rendered.natural} | ${w.source.box} ${w.source.fit} ${w.source.position} | ${w.rendered.box} ${w.rendered.fit} ${w.rendered.position} | ${w.inside == null ? 'n/a (another image here: a re-ordered feed)' : pct(w.inside)}${w.anchorOff ? ' (source anchor not kept)' : ''} | \`object-position: ${w.fix}\` |\n`;
  });
  md += `\nKeep the frame; move the crop: set the object-position the Fix column names, as a block option where a block's images share it (reference/gates.md § Image crop).\n\n`;
}
md += `## Informational (non-gating — a reskin re-structures markup by design)\n\n`;
if (!shownCheck.skipped) md += `- Image area shown: ${shownCheck.worse.length} of ${shownCheck.measured} image(s) show over 10 points less of their area than on the source (a smaller donor frame; the area check above holds what they show)\n`;
md += `- Element count: source=${src.elementCount} rendered=${rnd.elementCount} (delta ${countDelta >= 0 ? '+' : ''}${countDelta})\n`;
md += `- Tag+class sequence: ${firstTagDivergence === -1 && src.tagSequence.length === rnd.tagSequence.length ? 'identical' : `diverges at position ${firstTagDivergence === -1 ? minT : firstTagDivergence} of ${minT}`}\n`;
if (deltas) {
  const notes = ['The source text above is the text after the declared deltas'];
  if (deltas.images) notes.push(`Images: ${deltas.images} — the ${rnd.images.length} visible rendered image(s) against the ${src.images.length} on the source`);
  md += `\n${deltasLib.reportSection(deltas, { file: args.deltas, applied: textDeltas.applied, unused: textDeltas.unused, notes })}`;
}

mkdirSync(dirname(resolve(args.report)), { recursive: true });
writeFileSync(args.report, md);
if ([src, rnd].some(({ prep: p }) => p.details + p.dialogs + p.panels + p.fragments.length + p.modals.length + p.outside + p.failed.length)) console.error(`[dom-equality] ${normalisationLine}`);
console.error(`[dom-equality] ${pass ? 'PASS' : 'FAIL'} — report: ${args.report}`);
cropCheck.wrong.slice(0, 5).forEach((w) => console.error(`  image [${w.index}] "${w.label}" wrong area: ${w.inside == null ? 'unpaired' : `${pct(w.inside)} inside the source's`}${w.anchorOff ? ', source anchor not kept' : ''} (${w.rendered.box} ${w.rendered.fit} ${w.rendered.position}) — fix: object-position: ${w.fix}`));
if (textDiff) console.error(`  text diverges @${textDiff.firstDivergence}: src="…${textDiff.sourceSnippet.slice(30, 90)}…" rnd="…${textDiff.renderedSnippet.slice(30, 90)}…"`);
if (deltas) {
  console.log(`  deltas applied: ${textDeltas.applied.length ? textDeltas.applied.map((a) => `${a.id} ×${a.count}`).join(', ') : 'none'}`);
  for (const line of deltasLib.warningLines(deltas, textDeltas.unused)) console.log(`  ${line}`);
  if (advisory) console.log(`[dom-equality] ${deltasLib.ADVISORY}: the failed checks are reported, not enforced — exit 0`);
}
process.exit(pass || advisory ? 0 : 1);
