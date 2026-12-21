#!/usr/bin/env node
/**
 * skills/reskin/scripts/slot-coverage.mjs — content-gate half two.
 *
 * dom-equality.mjs proves the CONCATENATED text is byte-equal; this script
 * proves the model's STRUCTURE survived: every content-model slot is
 * present in the rendered page, addressed slot by slot. The two are
 * complementary — a renderer that dropped one slot and duplicated another
 * to the same total length would fool a length-based check; slot coverage
 * catches it (and localizes any failure to a named slot).
 *
 * Checks against stardust/reskin/content-model/<slug>/content-model.json:
 *   (1) SLOT TEXT   — each slot's normalized visibleText is substring-
 *                     present in the rendered scope's normalized text.
 *   (2) CTAs        — each captured CTA is present as a (text, ABSOLUTE
 *                     href) pair: an <a> whose href equals absHref and
 *                     whose text contains the captured label. A link
 *                     migrate rewrote is matched by its data-source-href.
 *                     An in-page link (href "#id") matches any link to
 *                     the rendered page itself with its text: render
 *                     points it at the heading id EDS generates.
 *                     An <a> with no href (an older model's) is text:
 *                     the text check covers it.
 *   (3) IMAGES      — each captured image src is present, URL-normalized
 *                     to host+path. A localized image (stream-render
 *                     --localize-images) is matched by its data-source-src.
 *   (3b) PAINT      — each present content image actually RENDERS
 *                     (naturalWidth > 0 after a lazy-load scroll pass).
 *                     The src check compares URL strings; an origin-locked
 *                     source CDN can 403 every hotlinked image while the
 *                     string gate passes (F-R4, a botanical-garden site: 19 images never
 *                     painted on a PASSing gate). Zero-painted → FAIL
 *                     naming the img; downgrade with --paint warn only
 *                     with a recorded reason.
 *   (4) METADATA    — title, description, canonical, every OG tag, every
 *                     Twitter tag carried VERBATIM; JSON-LD block count
 *                     matches (migrate's inserted data-migrate-default
 *                     block is not counted). Fidelity over repair: broken source values
 *                     must be carried too (flag them, don't fix them).
 *
 * Live --rendered targets (a staged deploy, a served page on a real host)
 * navigate via the shared browser.mjs module (F-G/F-R1): real-Chrome
 * UA + the standard request headers, challenge detection, webdriver spoof.
 * A byte-adjacent gate must never measure a challenge interstitial or an
 * error page: a bot challenge FAILS LOUD (exit 3) and a non-challenge
 * HTTP >= 400 fails loud too (exit 2) — never gated against. Local/file
 * targets keep the legacy networkidle path.
 *
 * Usage:
 *   node slot-coverage.mjs --model <content-model.json> --rendered <url|file>
 *       [--rendered-scope <sel>]   default "main"
 *       [--report <path>]          markdown report
 *       [--paint fail|warn]        paint-assertion severity (default fail)
 *       [--ua <string>]            user agent (default: live-session's
 *                                  real-Chrome UA + standard headers)
 *       [--wait-until <state>]     live-target goto waitUntil (default
 *                                  domcontentloaded; local/file targets
 *                                  keep networkidle)
 *       [--headed]                 headed stealth real Chrome (escalation
 *                                  for bot-managed sites)
 *       [--locale <tag>]           pin Accept-Language + locale
 *       [--wait-eds]               settle the rendered page's EDS decoration
 *                                  (body.appear, every data-section-status /
 *                                  data-block-status "loaded") before measuring;
 *                                  on by default when --rendered is an EDS host
 *                                  (aem.page/live, hlx.page/live,
 *                                  DEPLOY_VERIFY_ORIGIN). A stall exits 2
 *                                  "stalled decoration: …", nothing measured
 *       [--eds-timeout <ms>]       settle bound (default 20000)
 *       [--deltas <json>]          the page's declared source → preview differences
 *                                  (reskin/deltas/<slug>.json, deployed/deltas.mjs):
 *                                  text.allow entries rewrite each slot's model text;
 *                                  `images` swaps (3) for a count + alt + width comparison of
 *                                  the VISIBLE rendered images (source-normalize.mjs
 *                                  IMG_VISIBLE, the predicate the model capture and
 *                                  dom-equality use): attribution to a slot is positional by
 *                                  cumulative count (slot s takes the next k, k = its model
 *                                  images), so an image moved across a slot boundary, or
 *                                  replaced by one with the same alt, is not detected; one
 *                                  `images total` check compares every visible image in scope
 *                                  with the model's, so extras anywhere fail; (3b) paint stays;
 *                                  links.localize also accepts a CTA's href as deploy
 *                                  localizes it onto the --rendered origin (through
 *                                  links.localize.redirects when declared); metadata.ignore
 *                                  keys skip their check, jsonLd "ignore" the count,
 *                                  metadata.absent keys are asserted NOT carried. The report
 *                                  gains a "Declared deltas" section (applied with counts,
 *                                  ignored, unused: a declared entry that matched nothing,
 *                                  also a WARNING line). "blocking": false makes a failed
 *                                  check exit 0 with an ADVISORY line. Absent, nothing above
 *                                  changes.
 *
 * Measurement normalisation (source-normalize.mjs measurePrep, measured then
 * restored): closed <details>, <dialog>s and aria-controls panels are opened,
 * EDS fragment and modal links are resolved from <path>.plain.html in place,
 * and EDS content outside main (a sticky tray) is read after the scope. A slot's
 * text passes when the page holds it as shown OR with those opened; CTAs and
 * images are looked up with them opened. The report names what ran.
 *   (5) EMBEDS      — each model `embeds` entry (iframe, <video>, Wistia /
 *                     YouTube / Vimeo / Brightcove player) has a counterpart
 *                     anywhere on the rendered page or in its authored
 *                     <path>.plain.html links: same provider + video id, else
 *                     same src host + path. None → FAIL.
 *   ALT TEXT (advisory) — the model's `altFlags` (non-descriptive alt) are
 *                     listed, never failed: a residual to fix, not carried silently.
 *
 * Exit: 0 all checks pass, 1 any fail, 2 setup error (incl. a stalled
 *       decoration, an invalid --deltas file), 3 bot challenge / blocked live
 *       target (fail loud, never measured).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const opts = { 'rendered-scope': 'main', paint: 'fail', 'wait-until': 'domcontentloaded' };
  // Enumerated value-taking flags — an unknown --flag (e.g. a typo like
  // --rendered-scpoe) must be rejected, not silently stored and defaulted.
  const VALUE_FLAGS = new Set(['model', 'rendered', 'rendered-scope', 'report', 'paint', 'ua', 'wait-until', 'locale', 'eds-timeout', 'deltas']);
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--headed') opts.headed = true;
    else if (a === '--wait-eds') opts.waitEds = true;
    else if (a.startsWith('--') && VALUE_FLAGS.has(a.slice(2))) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--') || (a === '--deltas' && !v.trim())) { console.error(`[slot-coverage] ${a} needs a value`); process.exit(2); }
      opts[a.slice(2)] = v; i += 1;
    }
    else { console.error(`[slot-coverage] unknown arg: ${a}`); process.exit(2); }
  }
  if (!['fail', 'warn'].includes(opts.paint)) { console.error(`[slot-coverage] --paint must be fail|warn, got: ${opts.paint}`); process.exit(2); }
  return opts;
}

const args = parseArgs(process.argv);
if (args.help || !args.model || !args.rendered) {
  console.log('usage: node slot-coverage.mjs --model <content-model.json> --rendered <url|file>');
  console.log('         [--rendered-scope main] [--report <path>] [--paint fail|warn]');
  console.log('         [--ua <string>] [--wait-until domcontentloaded] [--headed] [--locale <tag>]');
  console.log('         [--wait-eds] [--eds-timeout <ms>] [--deltas <json>]');
  console.log('Proves every model slot (text, CTAs, images) + all metadata present in the render,');
  console.log('and that every present content image actually PAINTS (naturalWidth > 0) — a URL-string');
  console.log('match can pass while an origin-locked source CDN 403s every image (gates.md § Image');
  console.log('paint). --paint warn downgrades paint failures to warnings (record why).');
  console.log('Live --rendered targets get the shared live-session hardening (real-Chrome UA + standard');
  console.log('headers, domcontentloaded, challenge detection); escalate bot-managed sites with --headed.');
  console.log('--wait-eds settles the rendered page\'s EDS decoration first (default on for an EDS host,');
  console.log('bounded by --eds-timeout, 20000 ms); a stall exits 2 and measures nothing.');
  console.log('--deltas <json> applies the page\'s declared source → preview differences (text, images, localized links,');
  console.log('metadata) and reports each one applied or unused; "blocking": false in it makes a failure advisory (exit 0).');
  console.log('Exit: 0 pass, 1 fail, 2 setup error, 3 bot challenge / blocked live target (never measured).');
  process.exit(args.help ? 0 : 2);
}
if (Object.hasOwn(args, 'eds-timeout') && !/^[1-9]\d*$/.test(args['eds-timeout'])) {
  console.error(`[slot-coverage] --eds-timeout needs a positive integer (milliseconds), got "${args['eds-timeout']}"`);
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
  console.error(`[slot-coverage] ${e.message.split('\n')[0]}`);
  console.error('Copy skills/reskin/scripts/* (deployed/ and figma/ included) and the master skill\'s scripts into the project (SKILL.md § Setup).');
  process.exit(2);
}
const { edsSettle, isEdsHost } = eds;
const { goto, isLiveHttpUrl, loadPlaywright, newLiveContext, openBrowser, gotoLive } = live;
const { measurePrep, measureRestore, IMG_GROUP, groupRanges, alignOptional, keptItems, EMBED_SOURCES, embedIdentity, PLAIN_TABS } = normalizeLib;

try { await loadPlaywright(); } catch (e) {
  console.error(`[slot-coverage] ${e.message}`);
  process.exit(2);
}

const toUrl = (p) => (/^(https?|file):/.test(p) ? p : pathToFileURL(resolve(p)).href);
const renderedUrl = toUrl(args.rendered);
const die = (m, c = 2) => { console.error(`[slot-coverage] ${m}`); process.exit(c); };
const waitEds = !!args.waitEds || isEdsHost(renderedUrl);
const edsTimeoutMs = args['eds-timeout'] ? Number(args['eds-timeout']) : 20000;
// --deltas: loaded here, after the --help guard, and validated before a browser starts.
let deltasLib = null; let deltas = null; let imgVisibleSrc = null;
if (args.deltas) {
  try {
    deltasLib = await import('./deployed/deltas.mjs');
    deltas = deltasLib.loadDeltas(args.deltas);
    if (deltas.links.localize) deltasLib.requireEdsPath();
    if (deltas.images) ({ IMG_VISIBLE: imgVisibleSrc } = await import('./source-normalize.mjs'));
  } catch (e) {
    if (e.name !== 'UsageError' && e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    die(e.message);
  }
}
const model = JSON.parse(readFileSync(resolve(args.model), 'utf8'));

const browser = await openBrowser({ mode: args.headed ? 'headed' : 'plain' });
// UA + standard headers + webdriver spoof (live-session) — harmless on
// local/file targets, mandatory on live ones (F-G/F-R1).
const ctx = await newLiveContext(browser, {
  ua: args.ua, locale: args.locale, viewport: { width: 1440, height: 900 },
  stateUrl: renderedUrl,
});
const page = await ctx.newPage();
let navErr = null;
if (isLiveHttpUrl(renderedUrl)) {
  // A challenge interstitial or an HTTP >= 400 page must fail loud — this
  // byte-adjacent gate must never measure either as the rendered page
  // (gotoLive default httpError:'throw'). A nav failure is not swallowed.
  // solveWindow only under --headed: headless clearance never lands, and the
  // solve loop would spend the Akamai block budget (1 hit vs up to 4).
  try {
    await gotoLive(page, renderedUrl, { waitUntil: args['wait-until'], timeoutMs: 60000, settleMs: 0, solveWindow: !!args.headed });
  } catch (e) {
    console.error(`[slot-coverage] ${e.message}`);
    await browser.close();
    process.exit(e.name === 'BotChallengeError' ? 3 : 2);
  }
} else {
  // local/file target (the usual --rendered: a rendered page file) — legacy
  // networkidle path, waits unchanged. The nav error is TOLERATED here only
  // for file:// quirks (subresource aborts), but captured and surfaced with
  // the scope-missing error below instead of being silently swallowed —
  // the dom-equality.mjs pattern.
  navErr = await goto(page, renderedUrl, { waitUntil: 'networkidle', timeout: 60000 }).then(() => null, (e) => e);
}
if (waitEds) {
  const { stalled } = await edsSettle(page, { timeoutMs: edsTimeoutMs });
  if (stalled.length) { await browser.close(); die(`stalled decoration: ${stalled.join(', ')}`); }
}
await page.waitForTimeout(1500);

// Paint assertion prep (F-R4): scroll so lazy images intersect and load,
// then wait (bounded) for every in-flight image to settle. An image that
// 403s fires `error` and stays naturalWidth=0 — exactly what we assert on.
await page.evaluate(async () => {
  for (let y = 0; y < document.body.scrollHeight; y += 700) {
    window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 150));
  }
  window.scrollTo(0, 0);
});
await page.evaluate(() => Promise.race([
  Promise.all(Array.from(document.images).map((img) => (img.complete ? null
    : new Promise((res) => { img.addEventListener('load', res, { once: true }); img.addEventListener('error', res, { once: true }); })))),
  new Promise((r) => setTimeout(r, 10000)),
]));
await page.waitForTimeout(300);

const normPath = (u) => { try { const x = new URL(u, 'http://x'); return x.hostname + x.pathname; } catch { return u; } };
const squash = (t) => t.replace(/\s+/g, ' ').trim();
const results = []; // { gate, check, pass, detail }
const R = (gate, check, pass, detail = '') => results.push({ gate, check, pass, detail });
const notApplicable = []; // { check, why }: listed, never counted

// ---- (1)(2)(3) slot coverage ------------------------------------------------
// With `images` declared, only the images the model capture counts as content are measured (imgVisibleSrc is
// source-normalize.mjs IMG_VISIBLE, the same code dom-equality runs); otherwise every <img> in scope, as before.
// Text is read twice: as the page shows it, then after measurement normalisation (both kept; see the header).
const shownText = await page.evaluate((sel) => (document.querySelector(sel)?.innerText || '').replace(/\s+/g, ' ').trim(), args['rendered-scope']);
const prep = await page.evaluate(measurePrep, { scopes: args['rendered-scope'], resolve: true, plainTabs: PLAIN_TABS });
// Live data widgets (live-widget.mjs): dom-equality's evidence for this render, beside the report. Only the
// counterpart's own text and images are n/a, only when this page still shows it (the same fields and first text, no
// heading); the rest of its slot (heading, intro, other images) stays judged.
const naSlots = new Map(); // slot -> { why, text, srcs }
const evidence = args.report ? widgetLib.readWidgets(args.report, args.rendered) : null;
if (evidence?.widgets.length) {
  const seen = await page.evaluate(widgetLib.findRenderedWidgets, { scope: args['rendered-scope'], wants: evidence.widgets.map((w, i) => ({ ...w, i })) });
  const held = await page.evaluate(widgetLib.renderedWidgetContent);
  evidence.widgets.forEach((w, i) => {
    const c = held.find((h) => h.i === i);
    if (w.slot && seen[i]?.found && seen[i].slot === w.slot && c) naSlots.set(w.slot, { whole: c.whole, text: c.text, lead: w.lead, after: w.after, srcs: c.srcs, why: `live data widget (${Object.entries(w.fields).map(([k, n]) => `${n} ${k}`).join(', ')}, ${w.charts} svg chart(s), ${w.canvas} canvas on the source): its text and charts change at run time — the dynamics owner's (evidence ${evidence.file.split('/').pop()}, ${evidence.at})` });
  });
}
const rendered = await page.evaluate(({ scopeSel, imgVisibleSrc: visibleSrc, imgGroupSrc, embedSrc }) => {
  const norm = (t) => (t || '').replace(/[\uFDD0\uFDD1]/g, '').replace(/\s+/g, ' ').trim();
  const scope = document.querySelector(scopeSel);
  if (!scope) return { error: `rendered scope not found: ${scopeSel}` };
  const imgVisible = visibleSrc ? (0, eval)(visibleSrc) : () => true;
  const imgGroup = (0, eval)(imgGroupSrc);
  const imgs = Array.from(scope.querySelectorAll('img')).filter(imgVisible);
  return {
    text: norm(scope.innerText),
    hrefs: Array.from(scope.querySelectorAll('a[href]')).map((a) => ({ href: a.dataset.sourceHref || a.href, text: norm(a.innerText) })),
    imgs: imgs.map((i) => ({
      src: i.dataset.sourceSrc || i.currentSrc || i.src,
      alt: i.getAttribute('alt') ?? '',
      width: Math.round(i.getBoundingClientRect().width),
      painted: i.complete && i.naturalWidth > 0,
    })),
    imgGroups: imgs.map(imgGroup),
    embeds: (0, eval)(embedSrc)(document, { scripts: true, counterpart: true }).map((e) => e.src),
  };
}, { scopeSel: args['rendered-scope'], imgVisibleSrc, imgGroupSrc: IMG_GROUP, embedSrc: EMBED_SOURCES });
await page.evaluate(measureRestore);
if (rendered.error) { await browser.close(); die(`${rendered.error}${navErr ? ` (navigation failed: ${navErr.message.split('\n')[0]})` : ''}`); }
// An EDS embed / video block is authored as a link and may not have built its player: the page's own
// <path>.plain.html links count as counterparts too (http targets only).
if (model.embeds?.length && /^https?:/.test(page.url())) {
  rendered.embeds.push(...await page.evaluate(async () => {
    const path = location.pathname.replace(/(\.plain)?\.html$/, '');
    try {
      const r = await fetch(`${path.endsWith('/') ? `${path}index` : path}.plain.html`);
      if (!r.ok) return [];
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      return [...doc.querySelectorAll('a[href], iframe[src], video[src], source[src]')].map((e) => new URL(e.getAttribute('href') || e.getAttribute('src'), location.href).href);
    } catch { return []; }
  }));
}
// deltas.images compares positionally: an image only the opened page shows counts where the model has its alt
// at that position, else it is left out (the model was captured as the source shows).
if (deltas?.images) {
  const opt = groupRanges(rendered.imgGroups);
  const al = alignOptional(model.sections.flatMap((s) => s.images).map((i) => squash(i.alt ?? '')), rendered.imgs.map((i) => squash(i.alt)), [], opt);
  rendered.imgs = keptItems(rendered.imgs, opt, al.skipB);
}

// (3b) PAINT (F-R4): src-string presence is not rendering. A rendered content image that never painted
// (naturalWidth=0 — e.g. the source CDN 403s hotlinked requests) is a broken page the string gate cannot see.
const paintCheck = (label, painted) => {
  const hint = painted ? '' : 'naturalWidth=0 — never painted; origin-locked source CDN? localize assets (Phase 6, gates.md § Image paint)';
  if (!painted && args.paint === 'warn') {
    console.log(`  WARN paint: ${label} — ${hint}`);
    R('paint', `${label} painted (WARN-downgraded)`, true, hint);
  } else {
    R('paint', `${label} painted`, painted, hint);
  }
};
// --deltas: each slot's model text and each CTA's text after the text.allow entries (counted once across all of
// them), the CTA hrefs' localization onto the rendered origin, and the images taken slot by slot in document order.
const textsOf = (s) => [s.visibleText, ...s.ctas.map((c) => c.text)];
const textDeltas = deltas ? deltasLib.applyTexts(model.sections.flatMap(textsOf), deltas) : null;
const localize = deltas?.links.localize && /^https?:/.test(renderedUrl) ? { sourceHost: deltas.links.localize.sourceHost, renderedOrigin: new URL(renderedUrl).origin, redirects: deltas.links.localize.redirects ?? null } : null;
let nextImg = 0; let nextText = 0;
for (const s of model.sections) {
  const [text, ...ctaTexts] = textDeltas ? textDeltas.texts.slice(nextText, nextText + 1 + s.ctas.length).map(squash) : textsOf(s);
  nextText += 1 + s.ctas.length;
  const na = naSlots.get(s.slot);
  // a live widget's own text is n/a; the slot's text around it (heading, intro, notes) must still be shown. A widget
  // that is its whole section leaves nothing around it; one whose text is not in the slot's leaves the slot judged.
  const around = na && !na.whole ? widgetLib.aroundWidget(text, { lead: na.lead, after: na.after, widgetText: na.text }) : null;
  if (na?.whole) notApplicable.push({ check: `${s.slot} text present`, why: na.why });
  else if (around) {
    notApplicable.push({ check: `${s.slot} live data widget text`, why: na.why });
    const shown = [shownText, rendered.text].map((t) => t.replace(/\s+/g, ''));
    const lost = around.filter((p) => !shown.some((t) => t.includes(p)));
    R('slot-coverage', `${s.slot} text present (outside the live data widget)`, !lost.length, (lost[0] ?? around[0] ?? '').slice(0, 50));
  } else R('slot-coverage', `${s.slot} text present`, shownText.includes(text) || rendered.text.includes(text), text.slice(0, 50));
  const inWidget = (src) => !!na && (na.whole || na.srcs.some((x) => normPath(x) === normPath(src)));
  for (const [ci, c] of s.ctas.entries()) {
    if (!(c.href || '').trim()) continue; // an <a> with no href is text, not a link (a model from an older capture)
    const hrefs = localize ? [c.absHref, deltasLib.normalizeHref(c.absHref, localize)] : [c.absHref];
    // An in-page link (#id) stays on the rendered page, pointed at the heading id EDS generates (stream-render), so
    // any same-page #href with its text is the CTA.
    const inPage = /^#/.test(c.href || '') ? new URL(renderedUrl) : null;
    const here = (h) => { try { const u = new URL(h); return !!u.hash && u.origin === inPage.origin && u.pathname === inPage.pathname; } catch { return false; } };
    const hit = rendered.hrefs.find((h) => (hrefs.includes(h.href) || (inPage && here(h.href))) && h.text.includes(ctaTexts[ci]));
    R('slot-coverage', `${s.slot} CTA "${c.text.slice(0, 30)}" -> ${c.absHref.slice(0, 60)}`, !!hit);
  }
  if (deltas?.images) {
    // count + alt + width. Attribution is positional by cumulative count: slot s takes the next s.images.length
    // visible rendered images, so a missing, extra or reordered image fails the slot where the page diverges, but
    // an image moved across a slot boundary with the document order kept, or replaced by one with the same alt,
    // is not detected. The total check below covers everything after the last owned image.
    const all = rendered.imgs.slice(nextImg, nextImg + s.images.length);
    nextImg += s.images.length;
    // a live widget's own images are n/a on both sides; the slot's other images are compared as usual
    const mine = s.images.filter((im) => !inWidget(im.currentSrc)); const owned = all.filter((r2) => !inWidget(r2.src));
    if (mine.length < s.images.length) notApplicable.push({ check: `${s.slot} live data widget images (${s.images.length - mine.length})`, why: na.why });
    if (mine.length) {
      const cmp = deltasLib.compareImages(mine, owned, deltas.images);
      R('slot-coverage', `${s.slot} images (${deltas.images})`, cmp.pass, cmp.detail);
      owned.forEach((r2, i) => paintCheck(`${s.slot} image ${mine[i]?.alt ? JSON.stringify(mine[i].alt.slice(0, 40)) : `#${i + 1}`}`, r2.painted));
    }
    continue;
  }
  for (const im of s.images) {
    if (inWidget(im.currentSrc)) { notApplicable.push({ check: `${s.slot} image …${normPath(im.currentSrc).slice(-50)}`, why: na.why }); continue; }
    const matches = rendered.imgs.filter((r2) => normPath(r2.src) === normPath(im.currentSrc));
    R('slot-coverage', `${s.slot} image …${normPath(im.currentSrc).slice(-50)}`, matches.length > 0);
    if (matches.length > 0) paintCheck(`${s.slot} image …${normPath(im.currentSrc).slice(-50)}`, matches.some((r2) => r2.painted));
  }
}
if (deltas?.images) {
  const total = deltasLib.compareImages(model.sections.flatMap((s) => s.images), rendered.imgs, deltas.images);
  R('slot-coverage', `images total (${deltas.images})`, total.pass, total.detail);
}

// ---- (5) embeds: provider + video id, else src host + path ----------------------
const renderedEmbedKeys = new Set(rendered.embeds.map((u) => embedIdentity(u)?.key).filter(Boolean));
for (const e of model.embeds ?? []) {
  R('embeds', `${e.slot ?? 'page'} ${e.kind} ${e.key}`, renderedEmbedKeys.has(e.key), renderedEmbedKeys.has(e.key) ? '' : `no counterpart on the rendered page (${e.src.slice(0, 80)})`);
}

// ---- (4) metadata carried verbatim -------------------------------------------
const meta = await page.evaluate(() => {
  const og = {}; const tw = {}; let description = '';
  const carried = [];
  document.querySelectorAll('meta').forEach((m) => {
    const p = m.getAttribute('property') || ''; const n = m.getAttribute('name') || '';
    const c = m.getAttribute('content'); if (c === null) return;
    carried.push(...[p, n].filter(Boolean));
    if (p.startsWith('og:')) og[p] = c;
    if (n.startsWith('twitter:') || p.startsWith('twitter:')) tw[n || p] = c;
    if (n === 'description') description = c;
  });
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || null;
  if (canonical) carried.push('canonical');
  if (document.title) carried.push('title');
  return {
    title: document.title, description, canonical, carried,
    og, tw, jsonLdCount: document.querySelectorAll('script[type="application/ld+json"]:not([data-migrate-default])').length,
  };
});
const md0 = model.metadata;
// --deltas: an ignored key skips its check; a key the page must not carry is asserted absent instead of equal.
const plan = deltas ? deltasLib.metadataPlan(deltas) : null;
const ignored = new Set();
const metaCheck = (key, label, pass, detail = '') => {
  if (plan?.ignore.has(key)) ignored.add(key);
  else if (!plan?.absent.has(key)) R('metadata', label, pass, detail);
};
metaCheck('title', 'title', meta.title === md0.title, meta.title);
metaCheck('description', 'description', meta.description === md0.description);
metaCheck('canonical', 'canonical', meta.canonical === md0.canonical, `${meta.canonical}`);
for (const [k, v] of Object.entries(md0.ogTags)) metaCheck(k, `og ${k}`, meta.og[k] === v);
for (const [k, v] of Object.entries(md0.twitterTags)) metaCheck(k, `tw ${k}`, meta.tw[k] === v);
if (plan?.jsonLd === 'ignore') ignored.add('jsonLd');
else R('metadata', 'jsonLd block count', meta.jsonLdCount === md0.jsonLd.length, `${meta.jsonLdCount}/${md0.jsonLd.length}`);
for (const k of plan?.absent ?? []) R('metadata', `absent ${k}`, !meta.carried.includes(k), meta.carried.includes(k) ? 'the rendered page carries it' : '');

await browser.close();

// ---- report -------------------------------------------------------------------
const byGate = {};
for (const r of results) (byGate[r.gate] ??= []).push(r);
const normalisationLine = `Measurement normalisation (measured only, page restored): ${prep.details} details opened, ${prep.dialogs} dialogs opened, ${prep.panels} aria-controls panels revealed, `
  + `${prep.fragments.length} fragments resolved${prep.fragments.length ? ` (${prep.fragments.join(', ')})` : ''}, ${prep.modals.length} modals resolved${prep.modals.length ? ` (${prep.modals.join(', ')})` : ''}`
  + `${prep.outside ? `, ${prep.outside} EDS regions outside main read` : ''}${prep.deduped.length ? `, already shown, not added: ${prep.deduped.join(', ')}` : ''}${prep.failed.length ? `, fetch FAILED: ${prep.failed.join(', ')}` : ''}`
  + ' — slot text passes as shown or opened';
let md = `# Slot-coverage + metadata report\n\n- Model: ${args.model}\n- Rendered: ${args.rendered} (scope: \`${args['rendered-scope']}\`)\n- Generated: ${new Date().toISOString()}\n- ${normalisationLine}\n\n`;
let allPass = true;
for (const [gate, rs] of Object.entries(byGate)) {
  const fails = rs.filter((r) => !r.pass);
  if (fails.length) allPass = false;
  md += `## ${gate} — ${rs.length - fails.length}/${rs.length} pass\n\n`;
  for (const r of rs) md += `- [${r.pass ? 'x' : ' '}] ${r.check}${r.detail ? ` — ${r.detail}` : ''}\n`;
  md += `\n`;
}
if (notApplicable.length) {
  md += `## n/a — ${notApplicable.length} check(s), live data widgets (the dynamics owner's, stardust/dynamic-features.md)\n\n`;
  for (const n of notApplicable) md += `- n/a ${n.check} — ${n.why}\n`;
  md += `\n`;
}
const altFlags = model.altFlags ?? [];
if (altFlags.length) {
  md += `## alt-text (advisory) — ${altFlags.length} flagged\n\nNon-descriptive alt text on the source, carried as is: a residual to fix with the client, not a failure.\n\n`;
  for (const f of altFlags) md += `- ${f.slot ?? 'page'} ${JSON.stringify(f.alt)} (${f.reason}) — ${f.src}\n`;
  md += `\n`;
}
md += `**Overall: ${allPass ? 'PASS' : 'FAIL'}**\n`;
// deltas: what applied, what was ignored, and what matched nothing (a declared entry nothing needed, or an ignore
// key that names no check); blocking false turns a failure into an advisory.
const advisory = !!deltas && !allPass && !deltasLib.isBlocking(deltas);
const applied = textDeltas?.applied ?? [];
const ignoredKeys = [...ignored];
const unused = deltas ? [...textDeltas.unused, ...[...plan.ignore].filter((k) => !ignored.has(k)).map((k) => `metadata.ignore ${JSON.stringify(k)}`)] : [];
if (deltas) {
  const notes = [];
  if (deltas.images) notes.push(`Images: ${deltas.images} over the visible images in scope (as the model capture counts them): per slot, positional by cumulative count (slot s takes the next k), plus one total over every image. An image moved across a slot boundary with the document order kept, or replaced by one with the same alt, is not detected`);
  if (deltas.links.localize) notes.push(localize ? `Links: CTA hrefs on \`${deltas.links.localize.sourceHost}\` also match as localized onto \`${localize.renderedOrigin}\`${localize.redirects ? `, through ${localize.redirects.size} declared redirect(s)` : ''}` : 'Links: localize not applied (the rendered target is not an http(s) origin)');
  if (deltas.metadata.jsonLd === 'count-only') notes.push('JSON-LD: count-only (the block count is compared, not the content)');
  if (advisory) md += `\n${deltasLib.ADVISORY}: the failed checks above are reported, the exit code is 0\n`;
  md += `\n${deltasLib.reportSection(deltas, { file: args.deltas, applied, unused, ignored: ignoredKeys, notes })}`;
}
if (args.report) {
  mkdirSync(dirname(resolve(args.report)), { recursive: true });
  writeFileSync(args.report, md);
}
const failLines = results.filter((r) => !r.pass);
console.log(`[slot-coverage] ${allPass ? 'PASS' : 'FAIL'} — ${results.length - failLines.length}/${results.length} checks${args.report ? ` — report: ${args.report}` : ''}`);
// stdout names the normalisation only when it revealed or resolved something (the line format is otherwise unchanged)
if (prep.details + prep.dialogs + prep.panels + prep.fragments.length + prep.modals.length + prep.outside + prep.failed.length) console.log(`  ${normalisationLine}`);
for (const f of failLines.slice(0, 15)) console.log(`  FAIL ${f.gate}: ${f.check}${f.detail ? ` — ${f.detail}` : ''}`);
for (const n of notApplicable.slice(0, 15)) console.log(`  n/a ${n.check} — live data widget, the dynamics owner's`);
for (const f of altFlags.slice(0, 15)) console.log(`  ADVISORY alt: ${f.slot ?? 'page'} ${JSON.stringify(f.alt)} (${f.reason}) — ${f.src}`);
if (deltas) {
  console.log(`  deltas applied: ${applied.length ? applied.map((a) => `${a.id} ×${a.count}`).join(', ') : 'none'}`);
  if (ignoredKeys.length) console.log(`  ignored by delta: ${ignoredKeys.join(', ')}`);
  for (const line of deltasLib.warningLines(deltas, unused)) console.log(`  ${line}`);
  if (advisory) console.log(`[slot-coverage] ${deltasLib.ADVISORY}: ${failLines.length} failed check(s) reported, not enforced — exit 0`);
}
process.exit(allPass || advisory ? 0 : 1);
