#!/usr/bin/env node
/**
 * skills/reskin/scripts/donor-probe.mjs — the DESIGN-ADOPTION GATE.
 *
 * Computed-style assertions of donor token values against the rendered
 * reskin page, plus the overflow sanity check. Ported and generalized from
 * the UC2-E1 experiment's probe.mjs / measure.mjs.
 *
 * Reads stardust/reskin/donor-tokens.json (shape documented in
 * skills/reskin/reference/donor-sources.md § donor-tokens.json) and asserts
 * each spec entry: querySelector(selector) → getComputedStyle()[property]; an optional `exclude`
 *   selector skips elements that carry a declared override (SKIP when every match does); a vertical padding entry also skips
 *   source-spaced bands (.src-pad), which are held to at most 2 × the token instead
 * compared to the token value.
 *
 * Comparison modes (see reference/gates.md § Tolerances):
 *   - default: exact string equality of the computed value
 *   - fontFamily: quote-stripped, case-insensitive family-string equality
 *   - compare "firstFamily": only the first family of the computed
 *     fontFamily, quote-stripped and case-folded, against the value treated
 *     the same way (a generated spec names one family, not the fallback stack)
 *   - served: true (a fontFamily entry): the declared first family must also
 *     be the font the element renders from: a generic family, a loaded
 *     @font-face of that family covering the element's weight and style, or
 *     (no @font-face of it) a family installed where the page is measured.
 *     A family that matches but is not served is status UNSERVED, detail
 *     "declared <family>, served fallback" (or "... no <weight> <style> face
 *     loaded"): never a FAIL, the exit code is unchanged, but it is no PASS
 *   - custom property (property starts with `--`): the computed
 *     getPropertyValue, trimmed, compared whitespace-collapsed, each colour
 *     in one notation (hex, rgb() and rgba() alike) and a name holding
 *     "family" on its first family (as compare "firstFamily")
 *   - tolerancePx: componentwise numeric comparison (each px component of
 *     the computed value within ±tolerancePx of the token's component) —
 *     for paddings (±2), container width (±20), section rhythm (±16)
 *   - onPageBg: true keeps only matches whose nearest painted ancestor is
 *     as light (or dark) as the page, not an image; with no painted
 *     ancestor, a match whose centre lies over an image or a layer of the
 *     opposite tone inside main (a hero image and its scrim positioned
 *     behind a banner) is not on the page either; SKIP when none is
 *   - pageLevel: true keeps only matches outside a block or a card: no
 *     ancestor (or the match itself) with the class `block` (EDS) or a class
 *     token cards?/teasers?, alone or hyphen-joined (`card`, `cards`,
 *     `cards-card-body`; an EDS `cards-wrapper` / `cards-container` section
 *     class is no card). The same rule on the reskin page and the EDS preview;
 *     every match inside one is paired by text with --pair-page (the
 *     default heading color entry and deployed-gate's)
 *   - match "all": the entry is asserted on EVERY element the selector
 *     matches (default: the first match only). One result per entry; it
 *     passes when all matches do, and a failure names each failing match
 *     as "match <i> of <n>: <computed value>" (1-based, document order)
 *
 * The DEFAULT SPEC assumes the rendered-page conventions the reskin
 * renderer must follow (reference/gates.md § Rendered-page conventions):
 * content in <main>, `main .container` for the page measure, `main .btn`
 * for the donor primary button (chrome buttons outside <main> are ignored
 * — nav CTAs carry trimmed overrides and would fail the button spec
 * spuriously). A selector that resolves to nothing is a FAIL,
 * not a skip — silent skips fake passes. A token path absent from
 * donor-tokens.json is a SKIP (reported). Override or extend with --spec.
 * With --model, a spec entry marked `"needs": "button"` (the default
 * `main .btn` entries) is a SKIP when the page's content model has nothing
 * the renderer turns into a button (stream-render's rendersButton) — a
 * page with no button is not drift; without --model it stays a FAIL.
 *
 * Usage:
 *   node donor-probe.mjs --tokens <donor-tokens.json> --rendered <url|file>
 *       [--spec <probe-spec.json>]   JSON array of spec entries:
 *              { "label": "...", "selector": "...", "property": "backgroundColor",
 *                "token": "buttons.primary.background" | "value": "rgb(...)",
 *                "tolerancePx": 2,         (property in camelCase, or a --custom-property)
 *                "compare": "firstFamily", "needs": "button",
 *                "served": true,           (fontFamily: the family must be served, else UNSERVED)
 *                "pageLevel": true,        (only matches outside blocks and cards)
 *                "match": "all" }          (every match of the selector, not the first)
 *       [--model <content-model.json>] the page's content model: button
 *                                    probes are SKIP when it has no button
 *       [--report <path>]            markdown report
 *       [--shot <path>]              full-page screenshot at 1440 for the
 *                                    side-by-side eyeball vs donor screenshots
 *       [--viewport <w>]             load the page at width <w> (positive
 *                                    integer, default 1440) and measure the
 *                                    assertions there
 *       [--no-sanity]                skip the overflow sanity checks
 *       [--json <path>]              write { pass, results: [{ check, label,
 *                                    status, detail }] } — label is the spec
 *                                    entry's label (null for overflow checks)
 *       [--widths 1440,360]          overflow-sanity viewport widths
 *       [--ua <string>]              user agent (default: live-session's
 *                                    real-Chrome UA + standard headers)
 *       [--wait-until <state>]       live-target goto waitUntil (default
 *                                    domcontentloaded; local/file targets
 *                                    keep networkidle)
 *       [--headed]                   headed stealth real Chrome (escalation
 *                                    for bot-managed sites)
 *       [--locale <tag>]             pin Accept-Language + locale
 *       [--wait-eds]                 settle the rendered page's EDS decoration
 *                                    (body.appear, every data-section-status /
 *                                    data-block-status "loaded") before probing;
 *                                    on by default when --rendered is an EDS host
 *                                    (aem.page/live, hlx.page/live,
 *                                    DEPLOY_VERIFY_ORIGIN). A stall exits 2
 *                                    "stalled decoration: …", nothing probed
 *       [--eds-timeout <ms>]         settle bound (default 20000)
 *       [--pair-page <url|file>]     for a pageLevel entry with every match
 *                                    in a block or a card: the first match
 *                                    whose text (case and spaces folded) is a
 *                                    heading's on this page (the reskin page)
 *                                    is held to that heading's value, PASS
 *                                    or FAIL "paired by text …"; no heading
 *                                    text on both sides (or no --pair-page)
 *                                    is a FAIL "no page-level heading …"
 *
 * Live --rendered targets (a staged deploy, a served page on a real host)
 * navigate via the shared browser.mjs module (F-G/F-R1): a bot
 * challenge FAILS LOUD (exit 3) — probing an interstitial's computed styles
 * is a false measurement. Local/file targets keep legacy networkidle.
 *
 * Exit: 0 all assertions + sanity pass, 1 fail, 2 setup error (incl. a stalled
 *       decoration), 3 bot challenge / blocked live target (fail loud, never
 *       probed).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = { widths: '1440,360', 'wait-until': 'domcontentloaded' };
  // Enumerated value-taking flags — an unknown --flag (e.g. a typo like
  // --tokns) must be rejected, not silently stored and defaulted.
  const VALUE_FLAGS = new Set(['tokens', 'rendered', 'spec', 'model', 'report', 'shot', 'widths', 'ua', 'wait-until', 'locale', 'viewport', 'json', 'eds-timeout', 'pair-page']);
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--headed') opts.headed = true;
    else if (a === '--no-sanity') opts.noSanity = true;
    else if (a === '--wait-eds') opts.waitEds = true;
    else if (a.startsWith('--') && VALUE_FLAGS.has(a.slice(2))) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) { console.error(`[donor-probe] ${a} needs a value`); process.exit(2); }
      opts[a.slice(2)] = v; i += 1;
    }
    else { console.error(`[donor-probe] unknown arg: ${a}`); process.exit(2); }
  }
  return opts;
}

const args = parseArgs(process.argv);
if (args.help || !args.tokens || !args.rendered) {
  console.log('usage: node donor-probe.mjs --tokens <donor-tokens.json> --rendered <url|file>');
  console.log('         [--spec <probe-spec.json>] [--model <content-model.json>] [--report <path>] [--shot <path>] [--widths 1440,360]');
  console.log('         [--viewport <w>] [--no-sanity] [--json <path>]');
  console.log('         [--ua <string>] [--wait-until domcontentloaded] [--headed] [--locale <tag>]');
  console.log('         [--wait-eds] [--eds-timeout <ms>] [--pair-page <url|file>]');
  console.log('Asserts donor token values (computed styles) on the rendered reskin + overflow sanity.');
  console.log('Default spec expects: content in <main>, main .container measure, main .btn primary button.');
  console.log('A --spec entry takes "match": "all" to assert every element its selector matches (default: the first);');
  console.log('a failure names each failing match as "match <i> of <n>: <computed value>".');
  console.log('Live --rendered targets get the shared live-session hardening; escalate with --headed.');
  console.log('--wait-eds settles the rendered page\'s EDS decoration first (default on for an EDS host,');
  console.log('bounded by --eds-timeout, 20000 ms); a stall exits 2 and probes nothing.');
  console.log('Exit: 0 pass, 1 fail, 2 setup error, 3 bot challenge / blocked live target (never probed).');
  process.exit(args.help ? 0 : 2);
}
if (Object.hasOwn(args, 'viewport') && !/^[1-9]\d*$/.test(args.viewport ?? '')) {
  console.error(`[donor-probe] --viewport needs a positive integer width, got "${args.viewport ?? ''}"`);
  process.exit(2);
}
const viewportWidth = args.viewport ? Number(args.viewport) : 1440;
if (Object.hasOwn(args, 'eds-timeout') && !/^[1-9]\d*$/.test(args['eds-timeout'])) {
  console.error(`[donor-probe] --eds-timeout needs a positive integer (milliseconds), got "${args['eds-timeout']}"`);
  process.exit(2);
}

// Siblings are imported here, after the --help guard: --help answers from a directory holding only this script.
// browser.mjs lives in the master skill's scripts dir (two layouts, resolved by eds.mjs: the plugin tree and
// the documented project copy stardust/scripts/reskin ↔ stardust/scripts/stardust).
let eds; let live;
try {
  eds = await import('./deployed/eds.mjs');
  live = await eds.loadLiveSession();
} catch (e) {
  if (e.name !== 'UsageError' && e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  console.error(`[donor-probe] ${e.message.split('\n')[0]}`);
  console.error('Copy skills/reskin/scripts/* (deployed/ and figma/ included) and the master skill\'s scripts into the project (SKILL.md § Setup).');
  process.exit(2);
}
const { edsSettle, isEdsHost } = eds;
const { goto, isLiveHttpUrl, loadPlaywright, newLiveContext, openBrowser, gotoLive } = live;

try { await loadPlaywright(); } catch (e) {
  console.error(`[donor-probe] ${e.message}`);
  process.exit(2);
}

const toUrl = (p) => (/^(https?|file):/.test(p) ? p : pathToFileURL(resolve(p)).href);
const renderedUrl = toUrl(args.rendered);
const die = (m, c = 2) => { console.error(`[donor-probe] ${m}`); process.exit(c); };
const waitEds = !!args.waitEds || isEdsHost(renderedUrl);
const edsTimeoutMs = args['eds-timeout'] ? Number(args['eds-timeout']) : 20000;
const tokens = JSON.parse(readFileSync(resolve(args.tokens), 'utf8'));
const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

// Default spec — donor-tokens.json paths × rendered-page conventions. Heading probes take the first heading
// of any level: form and auth pages often have no h1/h2. The heading colour is the first page-level one (pageLevel):
// a card or block title carries the card's own colour.
const DEFAULT_SPEC = [
  { label: 'page bg', selector: 'body', property: 'backgroundColor', token: 'palette.pageBg' },
  { label: 'body fg', selector: 'body', property: 'color', token: 'palette.bodyFg' },
  { label: 'font-family token string', selector: 'body', property: 'fontFamily', token: 'type.family' },
  { label: 'body font size', selector: 'body', property: 'fontSize', token: 'type.body.fontSize' },
  { label: 'display weight', selector: 'main :is(h1, h2, h3)', property: 'fontWeight', token: 'type.display.fontWeight' },
  { label: 'heading color', selector: 'main :is(h1, h2, h3, h4, h5, h6)', property: 'color', token: 'palette.headingFg', pageLevel: true },
  { label: 'primary button bg', selector: 'main .btn', property: 'backgroundColor', token: 'buttons.primary.background', needs: 'button' },
  { label: 'primary button fg', selector: 'main .btn', property: 'color', token: 'buttons.primary.color', needs: 'button' },
  { label: 'primary button radius', selector: 'main .btn', property: 'borderRadius', token: 'buttons.primary.borderRadius', needs: 'button' },
  { label: 'primary button padding (±2px)', selector: 'main .btn', property: 'padding', token: 'buttons.primary.padding', tolerancePx: 2, needs: 'button' },
  { label: 'primary button font size', selector: 'main .btn', property: 'fontSize', token: 'buttons.primary.fontSize', needs: 'button' },
  { label: 'container max-width (±20px)', selector: 'main .container', exclude: '.inset > .container', property: 'maxWidth', token: 'layout.containerMaxWidth', tolerancePx: 20 },
  { label: 'section rhythm (±16px)', selector: 'main section', property: 'paddingTop', token: 'layout.sectionPaddingY', tolerancePx: 16 },
];
const spec = args.spec ? JSON.parse(readFileSync(resolve(args.spec), 'utf8')) : DEFAULT_SPEC;
for (const entry of spec) {
  if (entry.match !== undefined && entry.match !== 'all' && entry.match !== 'first') die(`spec entry "${entry.label}": match must be "all" (every match) or "first" (the default), got ${JSON.stringify(entry.match)}`);
}
let noButton = false;
if (args.model) {
  const { modelHasButton } = await import(pathToFileURL(resolve(HERE, 'stream-render.mjs')).href);
  noButton = !modelHasButton(JSON.parse(readFileSync(resolve(args.model), 'utf8')));
}

const normFamily = (s) => (s || '').replace(/["']/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const firstFamily = (s) => normFamily(String(s || '').split(',')[0]);
const collapse = (s) => String(s).replace(/\s+/g, ' ').trim();
// A custom property is read as declared, not computed: one colour written two ways (#fff, #ffffff, rgb(255 255 255),
// rgba(255, 255, 255, 1)) becomes rgb(255, 255, 255) or rgba(r, g, b, a) before the comparison.
const channel = (c, max) => (c.endsWith('%') ? (parseFloat(c) / 100) * max : parseFloat(c));
function rgbOf(r, g, b, a) {
  const k = [r, g, b].map((v) => Math.round(v));
  const alpha = Math.round(a * 1000) / 1000;
  return alpha === 1 ? `rgb(${k.join(', ')})` : `rgba(${k.join(', ')}, ${alpha})`;
}
function canonColours(v) {
  return v
    .replace(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi, (m, h) => {
      const x = h.length <= 4 ? [...h].map((d) => d + d).join('') : h;
      const n = (i) => parseInt(x.slice(i, i + 2), 16);
      return rgbOf(n(0), n(2), n(4), x.length === 8 ? n(6) / 255 : 1);
    })
    .replace(/rgba?\(([^()]*)\)/gi, (m, body) => {
      const c = body.trim().split(/\s*[,/]\s*|\s+/).filter(Boolean);
      if (c.length !== 3 && c.length !== 4) return m;
      if (c.some((x) => !/^-?\d*\.?\d+%?$/.test(x))) return m;
      return rgbOf(channel(c[0], 255), channel(c[1], 255), channel(c[2], 255), c[3] === undefined ? 1 : channel(c[3], 1));
    })
    .replace(/\s*,\s*/g, ', ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
}
function compare(entry, got, want) {
  if (entry.compare === 'firstFamily') return firstFamily(got) === firstFamily(want);
  if (entry.property === 'fontFamily') return normFamily(got) === normFamily(want);
  if (String(entry.property ?? '').startsWith('--')) {
    // A family token is held to its first family, like the body's (the page adds a fallback face to the stack).
    if (/family/i.test(entry.property)) return firstFamily(got) === firstFamily(want);
    got = canonColours(collapse(got)); want = canonColours(collapse(want));
  }
  if (entry.tolerancePx != null) {
    const nums = (v) => String(v).match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const g = nums(got); const w = nums(want);
    if (!g.length || !w.length) return String(got) === String(want);
    // Componentwise, with CSS BOX-SHORTHAND expansion: a 1–4-value side is
    // expanded to the canonical [top, right, bottom, left] per the CSS rules
    // (1 → [v,v,v,v]; 2 → [v1,v2,v1,v2]; 3 → [v1,v2,v3,v2] — the 4th copies
    // the 2nd, NOT the 1st) so "15.5px 24px 16.5px" matches the computed
    // "15.5px 24px 16.5px 24px". A side with >4 components is not a box
    // shorthand (multi-part value): strict positional comparison, and a
    // component-count mismatch is a FAIL.
    if (g.length > 4 || w.length > 4) {
      if (g.length !== w.length) return false; // not a box shorthand; component counts differ
      return g.every((v, i) => Math.abs(v - w[i]) <= entry.tolerancePx);
    }
    const expand = (n) => {
      if (n.length === 1) return [n[0], n[0], n[0], n[0]];
      if (n.length === 2) return [n[0], n[1], n[0], n[1]];
      if (n.length === 3) return [n[0], n[1], n[2], n[1]];
      return n;
    };
    const ge = expand(g); const we = expand(w);
    return ge.every((v, i) => Math.abs(v - we[i]) <= entry.tolerancePx);
  }
  return String(got) === String(want);
}

const browser = await openBrowser({ mode: args.headed ? 'headed' : 'plain' });
// UA + standard headers + webdriver spoof (live-session) — harmless on
// local/file targets, mandatory on live ones (F-G/F-R1).
const ctx = await newLiveContext(browser, {
  ua: args.ua, locale: args.locale, viewport: { width: viewportWidth, height: 900 },
  stateUrl: renderedUrl,
});
const page = await ctx.newPage();
if (isLiveHttpUrl(renderedUrl)) {
  // A challenge/blocked interstitial must fail loud — its computed styles
  // are not the rendered page's.
  // solveWindow only under --headed: headless clearance never lands, and the
  // solve loop would spend the Akamai block budget (1 hit vs up to 4).
  try {
    await gotoLive(page, renderedUrl, { waitUntil: args['wait-until'], timeoutMs: 60000, settleMs: 0, solveWindow: !!args.headed });
  } catch (e) {
    console.error(`[donor-probe] ${e.message}`);
    await browser.close();
    process.exit(e.name === 'BotChallengeError' ? 3 : 2);
  }
} else {
  await goto(page, renderedUrl, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
}
if (waitEds) {
  const { stalled } = await edsSettle(page, { timeoutMs: edsTimeoutMs });
  if (stalled.length) { await browser.close(); die(`stalled decoration: ${stalled.join(', ')}`); }
}
await page.waitForTimeout(1500);
if (spec.some((e) => e.served)) await page.evaluate(() => document.fonts.ready);

// In the page: whether the element renders from its declared first family → null (served), or why not.
// document.fonts.check() is no test: it answers true for a family no face declares.
const unservedWhy = (el) => {
  const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong', 'inherit', 'initial']);
  const unquote = (v) => v.trim().replace(/^["']|["']$/g, '');
  const cs = getComputedStyle(el);
  const family = unquote(cs.fontFamily.split(',')[0]);
  if (!family || GENERIC.has(family.toLowerCase())) return null;
  const weight = Number(cs.fontWeight) || 400;
  const italic = cs.fontStyle !== 'normal';
  const range = (w) => {
    const n = String(w).trim().split(/\s+/).map((x) => (x === 'normal' ? 400 : x === 'bold' ? 700 : Number(x)));
    return [n[0], n[1] ?? n[0]];
  };
  const faces = [...document.fonts].filter((f) => unquote(f.family).toLowerCase() === family.toLowerCase());
  if (!faces.length) {
    const ctx = document.createElement('canvas').getContext('2d');
    const widthIn = (font) => { ctx.font = font; return ctx.measureText('mmmmmmmmmmlli1WQ@#').width; };
    const installed = ['monospace', 'serif', 'sans-serif'].some((base) => widthIn(`72px ${base}`) !== widthIn(`72px "${family}", ${base}`));
    return installed ? null : `declared ${family}, served fallback`;
  }
  const loaded = faces.filter((f) => f.status === 'loaded');
  if (!loaded.length) return `declared ${family}, served fallback`;
  const fits = loaded.some((f) => { const [lo, hi] = range(f.weight); return weight >= lo && weight <= hi && ((f.style !== 'normal') === italic); });
  return fits ? null : `declared ${family}, no ${weight}${italic ? ' italic' : ''} face loaded (synthesized)`;
};

// --pair-page's headings (h1–h6 and role=heading, in main when it has any), loaded once: text → the first one's value.
let pairCache;
const pairHeadings = async (prop) => {
  if (!args['pair-page']) return null;
  if (!pairCache) {
    const other = await ctx.newPage();
    await goto(other, toUrl(args['pair-page']), { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
    await other.waitForTimeout(500);
    pairCache = { page: other, byProp: new Map() };
  }
  if (!pairCache.byProp.has(prop)) {
    const list = await pairCache.page.evaluate((p) => {
      const SEL = ':is(h1, h2, h3, h4, h5, h6, [role="heading"])';
      const els = document.querySelector(`main ${SEL}`) ? document.querySelectorAll(`main ${SEL}`) : document.querySelectorAll(SEL);
      return [...els].map((e) => [e.textContent.replace(/\s+/g, ' ').trim().toLowerCase(), String(p).startsWith('--') ? getComputedStyle(e).getPropertyValue(p).trim() : getComputedStyle(e)[p]]);
    }, prop).catch(() => []);
    const map = new Map();
    for (const [t, v] of list) if (t && !map.has(t)) map.set(t, v);
    pairCache.byProp.set(prop, map);
  }
  return pairCache.byProp.get(prop);
};

// A band the renderer spaces from the source (stream-render `.src-pad`: min(the source's padding, 2 × the section
// rhythm)) declares its vertical padding: it is no match for a vertical padding token, and is held instead to the cap
// it is bound by (at most 2 × the token, the entry's tolerance on top).
const SOURCE_SPACED = '.src-pad';
const VERTICAL_PAD = /^padding(Top|Bottom)$/;
const results = []; // { check, label, status: 'PASS'|'FAIL'|'SKIP'|'UNSERVED', detail }
const MAX_NAMED = 5; // failing matches an "all" entry names; the rest are counted
for (const entry of spec) {
  const want = entry.value !== undefined ? entry.value : get(tokens, entry.token);
  if (want === undefined) {
    results.push({ check: entry.label, label: entry.label, status: 'SKIP', detail: `token path "${entry.token}" absent from ${args.tokens}` });
    continue;
  }
  if (entry.needs === 'button' && noButton) {
    results.push({ check: entry.label, label: entry.label, status: 'SKIP', detail: `the page's content (${args.model}) has no button` });
    continue;
  }
  const every = entry.match === 'all';
  const spacedPad = VERTICAL_PAD.test(String(entry.property || ''));
  const exclude = spacedPad ? [entry.exclude, SOURCE_SPACED].filter(Boolean).join(', ') : entry.exclude;
  if (spacedPad && Number.isFinite(parseFloat(want))) {
    const cap = 2 * parseFloat(want) + (entry.tolerancePx || 0);
    const spaced = await page.evaluate(([sel, prop, ss]) => [...document.querySelectorAll(sel)].filter((e) => e.matches(ss)).map((e) => getComputedStyle(e)[prop]), [entry.selector, entry.property, SOURCE_SPACED]);
    if (spaced.length) {
      const over = spaced.filter((v) => parseFloat(v) > cap);
      results.push({ check: `${entry.label}: source-spaced bands ≤ 2 × ${want}`, label: entry.label, status: over.length ? 'FAIL' : 'PASS', detail: over.length ? `${over.length} of ${spaced.length} over ${cap}px: ${[...new Set(over)].join(', ')}` : `${spaced.length} band(s): ${[...new Set(spaced)].join(', ')}` });
    }
  }
  const gots = await page.evaluate(([sel, prop, all, exclude, onPageBg, pageLevel]) => {
    // onPageBg: only matches drawn on a background as light (or as dark) as the page's, not on an image or an
    // inverted band: a heading colour token is the colour of a heading on the page, not of a white hero title.
    const toneOf = (cs) => {
      if (cs.backgroundImage !== 'none') return 'image';
      const m = cs.backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (!m || (m.length > 3 && m[3] === 0)) return null;
      return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 >= 0.5 ? 'light' : 'dark';
    };
    const tone = (el) => toneOf(getComputedStyle(el));
    const pageTone = tone(document.body) ?? tone(document.documentElement) ?? 'light';
    // The tones of the element's positioned ::before / ::after (an image or scrim drawn as a layer), at least
    // minW × minH when given: a small decorative pseudo is no surface.
    const layers = (c, minW = 0, minH = 0) => ['::before', '::after'].map((p) => getComputedStyle(c, p))
      .filter((ps) => /^(absolute|fixed)$/.test(ps.position) && (!minW || (parseFloat(ps.width) >= minW && parseFloat(ps.height) >= minH)))
      .map(toneOf).filter(Boolean);
    // A surface under the element's centre that is no ancestor: a positioned image or scrim layered behind it.
    const under = (el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const x = r.left + r.width / 2; const y = r.top + r.height / 2;
      for (const c of document.querySelectorAll('main *')) {
        if (c === el || c.contains(el) || el.contains(c)) continue;
        const q = c.getBoundingClientRect();
        if (!(q.width && q.height && x >= q.left && x <= q.right && y >= q.top && y <= q.bottom)) continue;
        const cs = getComputedStyle(c);
        if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        if (/^(IMG|VIDEO|CANVAS|PICTURE)$/.test(c.tagName)) return 'image';
        for (const t of [toneOf(cs), ...layers(c)]) if (t && t !== pageTone) return t;
      }
      return null;
    };
    // An ancestor's positioned pseudo layer (the usual EDS hero's image and scrim) is painted over its own background.
    const onPage = (el) => {
      const r = el.getBoundingClientRect();
      for (let a = el; a && a !== document.body; a = a.parentElement) { const t = layers(a, r.width, r.height).at(-1) ?? tone(a); if (t) return t === pageTone; }
      return !under(el);
    };
    // pageLevel: a match inside a block (EDS `.block`) or a card or teaser (a class token cards?/teasers?, alone or
    // hyphen-joined, but not an EDS `<name>-wrapper` / `<name>-container` section class) is no page-level match.
    const ITEM = /(^|-)(cards?|teasers?)(-|$)/;
    const inItem = (el) => {
      for (let a = el; a && a !== document.body && a.tagName !== 'MAIN'; a = a.parentElement) {
        if ([...a.classList].some((c) => c === 'block' || (ITEM.test(c) && !/-(wrapper|container)$/.test(c)))) return true;
      }
      return false;
    };
    const all0 = [...document.querySelectorAll(sel)];
    const found = pageLevel ? all0.filter((e) => !inItem(e)) : all0;
    const valueOf = (el) => (String(prop ?? '').startsWith('--') ? getComputedStyle(el).getPropertyValue(prop).trim() : getComputedStyle(el)[prop]);
    if (!found.length && all0.length) return { inItems: all0.map((e) => ({ text: e.textContent.replace(/\s+/g, ' ').trim().toLowerCase(), value: valueOf(e) })) };
    const kept = (exclude ? found.filter((e) => !e.matches(exclude)) : found).filter((e) => !onPageBg || onPage(e));
    if (!kept.length && onPageBg && found.length) return { onBand: found.length };
    if (!kept.length) return found.length ? { excluded: found.length } : null;
    const els = all ? kept : [kept[0]];
    return els.map((el) => (String(prop ?? '').startsWith('--') ? getComputedStyle(el).getPropertyValue(prop).trim() : getComputedStyle(el)[prop]));
  }, [entry.selector, entry.property, every, exclude, !!entry.onPageBg, !!entry.pageLevel]);
  if (gots?.inItems) {
    // No page-level match: the same heading on both sides, paired by its text, carries the comparison instead.
    const pairs = await pairHeadings(entry.property);
    const hit = gots.inItems.find((x) => x.text && pairs?.has(x.text));
    if (!hit) {
      results.push({ check: entry.label, label: entry.label, status: 'FAIL', detail: `no page-level heading: all ${gots.inItems.length} match(es) sit inside a block or a card, and ${pairs ? 'no heading text matches one on the paired page' : 'no --pair-page to pair one by text'}` });
      continue;
    }
    const other = pairs.get(hit.text);
    const ok = compare(entry, hit.value, other);
    results.push({ check: `${entry.label} = ${other} (paired)`, label: entry.label, status: ok ? 'PASS' : 'FAIL', detail: `paired by text "${hit.text}" (no page-level heading): got ${hit.value}, the paired page's ${other}` });
    continue;
  }
  if (gots?.onBand) {
    results.push({ check: entry.label, label: entry.label, status: 'SKIP', detail: `all ${gots.onBand} match(es) sit on an image or a band of the opposite tone to the page` });
    continue;
  }
  if (gots && !Array.isArray(gots)) {
    // Every match carries a declared per-slot override (e.g. mapping.json `inset`), which
    // figma-gate geometry measures instead; the token has no undeclared surface to check.
    results.push({ check: entry.label, label: entry.label, status: 'SKIP', detail: `all ${gots.excluded} match(es) declare an override (${exclude})` });
    continue;
  }
  // The first unserved match's why (a matching family only: a mismatch is a FAIL anyway).
  const unserved = entry.served && entry.property === 'fontFamily' && gots !== null
    ? await page.evaluate(`(() => {
      const why = ${unservedWhy.toString()};
      const sel = ${JSON.stringify(entry.selector)};
      const els = ${every} ? [...document.querySelectorAll(sel)] : [document.querySelector(sel)].filter(Boolean);
      return els.map(why).find(Boolean) ?? null;
    })()`)
    : null;
  if (gots === null) {
    // A missing selector is a FAIL: either the renderer broke the documented
    // conventions or the spec is stale — both need a human, not a silent skip.
    results.push({ check: entry.label, label: entry.label, status: 'FAIL', detail: `selector "${entry.selector}" matched nothing` });
    continue;
  }
  if (!every) {
    const ok = compare(entry, gots[0], want);
    results.push({ check: `${entry.label} = ${want}`, label: entry.label, status: !ok ? 'FAIL' : unserved ? 'UNSERVED' : 'PASS', detail: ok && unserved ? unserved : gots[0] });
    continue;
  }
  const off = gots.map((got, i) => ({ got, at: i + 1 })).filter(({ got }) => !compare(entry, got, want));
  const shown = off.slice(0, MAX_NAMED).map(({ got, at }) => `match ${at} of ${gots.length}: ${got}`);
  if (off.length > shown.length) shown.push(`… ${off.length - shown.length} more`);
  results.push({
    check: `${entry.label} = ${want}`,
    label: entry.label,
    status: off.length ? 'FAIL' : unserved ? 'UNSERVED' : 'PASS',
    detail: off.length ? shown.join('; ') : unserved || `all ${gots.length} matches: ${[...new Set(gots)].join(', ')}`,
  });
}

// ---- overflow sanity ---------------------------------------------------------
const widths = args.noSanity ? [] : args.widths.split(',').map((w) => parseInt(w.trim(), 10)).filter(Boolean);
for (const w of widths) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.waitForTimeout(400);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  results.push({ check: `no horizontal overflow @${w}`, label: null, status: over <= 0 ? 'PASS' : 'FAIL', detail: `overflow=${over}px` });
}

if (args.shot) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(500);
  mkdirSync(dirname(resolve(args.shot)), { recursive: true });
  await page.screenshot({ path: args.shot, fullPage: true });
}
await browser.close();

// ---- report -------------------------------------------------------------------
const fails = results.filter((r) => r.status === 'FAIL');
const skips = results.filter((r) => r.status === 'SKIP');
const unservedRows = results.filter((r) => r.status === 'UNSERVED');
const pass = fails.length === 0;
let md = `# Design-adoption gate — donor token probe\n\n- Tokens: ${args.tokens}\n- Rendered: ${args.rendered}\n- Spec: ${args.spec || 'default (rendered-page conventions)'}\n- Generated: ${new Date().toISOString()}\n\n`;
const passed = results.length - fails.length - skips.length - unservedRows.length;
md += `## Assertions — ${passed}/${results.length - skips.length} pass${skips.length ? ` (${skips.length} skipped)` : ''}${unservedRows.length ? ` (${unservedRows.length} font not served)` : ''}\n\n`;
for (const r of results) md += `- [${r.status === 'PASS' ? 'x' : ' '}]${r.status === 'SKIP' || r.status === 'UNSERVED' ? ` (${r.status})` : ''} ${r.check}${r.detail ? ` — ${r.detail}` : ''}\n`;
md += `\n**Overall: ${pass ? 'PASS' : 'FAIL'}**\n\n`;
md += `> The probe proves tokens; it does not prove the page READS as the donor.\n`;
md += `> Complete the gate with the side-by-side eyeball vs the donor screenshots\n`;
md += `> (stardust/canon-source/assets/screenshots/) per reference/gates.md.\n`;
if (args.report) {
  mkdirSync(dirname(resolve(args.report)), { recursive: true });
  writeFileSync(args.report, md);
}
if (args.json) {
  mkdirSync(dirname(resolve(args.json)), { recursive: true });
  writeFileSync(args.json, `${JSON.stringify({ pass, results: results.map(({ check, label, status, detail }) => ({ check, label, status, detail })) }, null, 2)}\n`);
}
console.log(`[donor-probe] ${pass ? 'PASS' : 'FAIL'} — ${passed}/${results.length - skips.length} assertions${skips.length ? `, ${skips.length} skipped` : ''}${unservedRows.length ? `, ${unservedRows.length} font not served` : ''}${args.report ? ` — report: ${args.report}` : ''}`);
for (const f of fails.slice(0, 15)) console.log(`  FAIL ${f.check} — ${f.detail}`);
for (const u of unservedRows) console.log(`  UNSERVED ${u.check} — ${u.detail}`);
for (const s of skips) console.log(`  SKIP ${s.check} — ${s.detail}`);
process.exit(pass ? 0 : 1);
