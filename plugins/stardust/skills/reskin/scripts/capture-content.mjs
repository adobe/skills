#!/usr/bin/env node
/**
 * skills/reskin/scripts/capture-content.mjs
 *
 * Byte-oriented CONTENT-MODEL capture of a content page (reskin Phase 2).
 * Distinct from extract's design-oriented capture: this one exists so a
 * renderer can interpolate every visible string and the content gate can
 * assert byte equality.
 *
 * Captures, per section slot (children of the declared content-root scope):
 *   headings (level + rendered text), body paragraphs, list items,
 *   CTAs (text + href + ABSOLUTE href + classes; an <a> with no href is
 *   text, a tab a control), ordered VISIBLE images
 *   (currentSrc + alt + intrinsic size; a photo the source paints as a CSS
 *   background is one too, `background: true`, sized by its box —
 *   source-normalize.mjs CONTENT_IMAGES), form controls (select with ordered
 *   option texts, input value/placeholder, textarea — their text is part of
 *   innerText and therefore of the byte-gate reference, F-R3), "leftovers"
 *   — text nodes not inside h1..h6, p, li, or a (eyebrows, spans,
 *   figcaptions, button labels) —
 *   and `ordered`: the render-ready ORDERED STREAM — the same content as
 *   kind-tagged nodes in document order, nesting preserved (a CTA wrapping
 *   its heading, a heading wrapping its CTA), each node carrying `sep`
 *   ('' tight join | ' ' separated) so renderers never reconstruct order or
 *   separators from visibleText (reference/content-model.md § The ordered
 *   stream). A slot root that IS itself an h1..h6/p/li/a (an sr-only h2
 *   scoped with "!") is classified as that kind, not as leftovers.
 *   Stream text nodes are built on an innerText-CONSISTENT basis (F-R2):
 *   a text node enters the stream only if its text is part of its parent's
 *   rendered innerText — Chrome's innerText is the byte-gate reference, so
 *   SVG <title>/<desc> a11y labels ("Arrow right", "Play") and other
 *   innerText-invisible text never become ghost nodes that a spec-compliant
 *   renderer would emit and fail the gate on.
 *   A node whose source text is line-clamped (computed -webkit-line-clamp
 *   on a vertical -webkit-box, or line-clamp — on its element or a
 *   transparent wrapper) carries lineClamp + clampGroup, so the target
 *   clamps it too (content-model.md § The ordered stream).
 *
 * Live navigation is hardened via the shared browser.mjs module
 * (real-Chrome UA + the standard request headers — UA alone still 403s on
 * Akamai (F-R1) — domcontentloaded on live targets, webdriver spoof,
 * challenge-solve window). A bot challenge or a blocked/degraded live
 * source FAILS LOUD (exit 3) — it is never silently captured as the source.
 * Local/file targets keep the legacy networkidle behavior.
 * Plus page-level:
 *   full SEO metadata (title / description / canonical / OG / Twitter /
 *   JSON-LD / lang / favicon), the whitespace-normalized visible text of
 *   the whole scope (the content-gate reference string), a scope-coverage
 *   diagnostic (bodyTextLen vs scopeTextLen + h1-in-scope), and a
 *   full-page screenshot.
 *   `embeds`: the page's embedded players — iframes, <video>, Wistia /
 *   YouTube / Vimeo / Brightcove players (by element, iframe src or player
 *   script) — as [{ kind, slot, src, provider, id, key }], one per video id
 *   (else src host + path); slot-coverage.mjs fails one with no counterpart.
 *   `altFlags`: content images whose alt is non-descriptive (generic,
 *   a file name, or one alt on several images) as [{ slot, src, alt,
 *   reason }]; slot-coverage.mjs lists them as advisory residuals.
 *
 * Text is captured via innerText, i.e. RENDERED case — text-transform is
 * reflected. The reskin reproduces casing via CSS text-transform, never by
 * editing strings (reference/mapping-brief.md § Casing policy).
 *
 * The normalization ledger (--normalize) is applied BEFORE capture and must
 * be the SAME file the gates receive (reference/content-model.md
 * § Normalization ledger).
 *
 * Usage:
 *   node capture-content.mjs --url <page-url> --out <dir>
 *       [--scope 'sel1,sel2!,...']   content-root scope; default "main".
 *                                    Comma-separated scopes captured in
 *                                    order and concatenated. A trailing "!"
 *                                    keeps that scope WHOLE as one slot
 *                                    (don't descend into children).
 *                                    A scope inside one source band that
 *                                    yields 2+ slots is refused (exit 2).
 *       [--main <sel>]               the source content root the bands
 *                                    are read from — the same --main as
 *                                    parity-gate.mjs (default main,
 *                                    [role=main]; check skipped if absent)
 *       [--normalize <ledger.mjs>]   page normalization ledger module
 *                                    (default: the shared default ledger)
 *       [--ua <string>]              user agent (default: live-session's
 *                                    real-Chrome UA + standard headers)
 *       [--wait-until <state>]       live-target goto waitUntil (default
 *                                    domcontentloaded; local/file targets
 *                                    keep networkidle)
 *       [--headed]                   headed stealth real Chrome (escalation
 *                                    for bot-managed sites)
 *       [--locale <tag>]             pin Accept-Language + locale (e.g.
 *                                    en-GB) for geo determinism
 *
 * Exit: 0 captured, 2 setup/scope error,
 *       3 bot challenge / blocked live source (fail loud, never captured).
 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadNormalize, IMG_VISIBLE, CONTENT_IMAGES, PLAIN_TABS, EMBED_SOURCES, embedIdentity, altFlags } from './source-normalize.mjs';

// browser.mjs lives in the master skill's scripts dir. Two layouts exist:
// the plugin tree (skills/reskin/scripts ↔ skills/stardust/scripts) and the
// documented project copy (stardust/scripts/reskin ↔ stardust/scripts/stardust)
// — resolve either, so a project re-copy can't silently sever the shared
// live-target hardening (F-G/F-R1).
const BROWSER = ['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!BROWSER) {
  console.error('[capture-content] browser.mjs not found (looked in ../../stardust/scripts/ and ../stardust/).');
  console.error('Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
  process.exit(2);
}
const { goto, isLiveHttpUrl, loadPlaywright, newLiveContext, openBrowser, gotoLive } = await import(BROWSER.href);

function parseArgs(argv) {
  const opts = { url: null, out: null, scope: 'main', main: null, normalize: null, ua: null, waitUntil: 'domcontentloaded', headed: false, locale: null };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--url') opts.url = argv[++i];
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--scope') opts.scope = argv[++i];
    else if (a === '--main') opts.main = argv[++i];
    else if (a === '--normalize') opts.normalize = argv[++i];
    else if (a === '--ua') opts.ua = argv[++i];
    else if (a === '--wait-until') opts.waitUntil = argv[++i];
    else if (a === '--headed') opts.headed = true;
    else if (a === '--locale') opts.locale = argv[++i];
    else if (a === '--help' || a === '-h') opts.help = true;
    else { console.error(`[capture-content] unknown arg: ${a}`); process.exit(2); }
  }
  return opts;
}

const opts = parseArgs(process.argv);
if (opts.help || !opts.url || !opts.out) {
  console.log('usage: node capture-content.mjs --url <page-url> --out <dir> [--scope sel1,sel2!] [--main <sel>] [--normalize ledger.mjs]');
  console.log('         [--ua <string>] [--wait-until domcontentloaded] [--headed] [--locale <tag>]');
  console.log('Writes <dir>/content-model.json + <dir>/source-full.png.');
  console.log('The model also lists the page\'s embeds (players, by video id) and altFlags (non-descriptive alt text).');
  console.log('Scope: comma-separated selectors captured in order; trailing "!" keeps a scope whole as one slot.');
  console.log('Each selector captures exactly ONE element (querySelector, first match) — to capture N');
  console.log('siblings, scope their common container (content-model.md § Scope discovery step 4).');
  console.log('Each slot carries per-type arrays (mapping/gates) AND sections[].ordered — the');
  console.log('document-ordered, sep-flagged stream renderers consume (content-model.md § The ordered stream).');
  console.log('Pass the SAME --normalize ledger to dom-equality.mjs at gate time.');
  console.log('Live targets get the shared live-session hardening (real-Chrome UA + standard headers,');
  console.log('domcontentloaded, challenge detection); escalate bot-managed sites with --headed.');
  console.log('Exit: 0 captured, 2 setup/scope error, 3 bot challenge / blocked live source.');
  process.exit(opts.help ? 0 : 2);
}

try { await loadPlaywright(); } catch (e) {
  console.error(`[capture-content] ${e.message}`);
  process.exit(2);
}

const { script: NORMALIZE, ledger, source: normalizeSource } = await loadNormalize(opts.normalize);
mkdirSync(opts.out, { recursive: true });

const browser = await openBrowser({ mode: opts.headed ? 'headed' : 'plain' });
// UA + standard headers + webdriver spoof on the context (live-session) —
// harmless on local/file targets, mandatory on live ones (F-G/F-R1).
const ctx = await newLiveContext(browser, {
  ua: opts.ua, locale: opts.locale, viewport: { width: 1440, height: 900 },
  stateUrl: opts.url,
});
const page = await ctx.newPage();
if (isLiveHttpUrl(opts.url)) {
  // Challenge/blocked interstitial or non-challenge HTTP >= 400 → loud
  // failure. A challenge page must NEVER be silently captured as the source:
  // the model built from it would gate the render against an interstitial.
  // solveWindow only under --headed: headless clearance never lands, and the
  // solve loop would spend the Akamai block budget (1 hit vs up to 4).
  try {
    await gotoLive(page, opts.url, { waitUntil: opts.waitUntil, timeoutMs: 60000, settleMs: 0, solveWindow: opts.headed });
  } catch (e) {
    console.error(`[capture-content] ${e.message}`);
    await browser.close();
    process.exit(e.name === 'BotChallengeError' ? 3 : 2);
  }
} else {
  // local/file target — legacy behavior (a served prototype reaches
  // networkidle; analytics-free local pages don't hang on it).
  await goto(page, opts.url, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
}
await page.waitForTimeout(2000);

// Trigger lazy loading.
await page.evaluate(async () => {
  for (let y = 0; y < document.body.scrollHeight; y += 700) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 200));
  }
  window.scrollTo(0, 0);
});
await page.waitForTimeout(2000);

// Apply the declared source normalizations (shared with the gates).
await page.evaluate(NORMALIZE);
await page.waitForTimeout(300);

const metadata = await page.evaluate(() => {
  const ogTags = {}; const twitterTags = {}; let description = '';
  document.querySelectorAll('meta').forEach((meta) => {
    const property = meta.getAttribute('property') || '';
    const name = meta.getAttribute('name') || '';
    const content = meta.getAttribute('content');
    if (content === null) return;
    if (property.startsWith('og:')) ogTags[property] = content;
    else if (name.startsWith('twitter:') || property.startsWith('twitter:')) twitterTags[name || property] = content;
    if (name === 'description') description = content;
  });
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || null;
  const jsonLd = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try { jsonLd.push(JSON.parse(s.textContent || '')); } catch {}
  });
  return {
    title: document.title || '', description, canonical, ogTags, twitterTags, jsonLd,
    lang: document.documentElement.lang || '',
    favicon: document.querySelector('link[rel*="icon"]')?.href || null,
  };
});

const model = await page.evaluate(({ scopeSelList, mainSel, imgVisibleSrc, contentImagesSrc, plainTabsSrc, embedSrc }) => {
  // A trailing "!" on a selector means: keep this scope whole as ONE slot
  // (don't descend into children). Without it, children become slots.
  const scopeDefs = scopeSelList.split(',').map((s) => s.trim()).map((s) => ({
    sel: s.replace(/!$/, ''), whole: s.endsWith('!'),
  }));
  const scopes = scopeDefs.map((d) => document.querySelector(d.sel));
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  // Case-insensitive locate that NEVER reuses an index across case-folded
  // strings: some case folds change the string length — Turkish dotted
  // capital İ (U+0130) lowercases to 'i' + U+0307, ONE UTF-16 unit becoming
  // TWO — so an index found in haystack.toLowerCase(), applied to the
  // unlowered haystack, is shifted and returns a corrupted slice
  // ("İstanbul Hotels" + "Hotels" → "otels…" → orderedVerified:false → the
  // sanctioned fallback silently drops the node). Instead: exact indexOf on
  // the original first; else scan the ORIGINAL string's offsets, testing
  // candidate windows of the needle's length ±1 (the fold can grow/shrink
  // per İ-class char), accepting a slice only when the slice itself
  // case-folds to the needle. Returns the verified slice (in the haystack's
  // rendered case) or null. Dependency-free; O(n·m) worst case is fine at
  // text-node sizes.
  const ciFind = (hay, needle) => {
    if (!hay || !needle) return null;
    if (hay.indexOf(needle) >= 0) return needle;
    const nLow = needle.toLowerCase();
    for (let i = 0; i <= hay.length - needle.length + 1; i += 1) {
      for (const len of [needle.length, needle.length + 1, needle.length - 1]) {
        if (len <= 0 || i + len > hay.length) continue;
        const cand = hay.slice(i, i + len);
        if (cand.toLowerCase() === nLow) return cand;
      }
    }
    return null;
  };
  if (scopes.some((s) => !s)) {
    // Scope-discovery hint (F-D): a zero-output failure must carry the
    // evidence the discovery procedure needs — the largest-text-child chain
    // from <body> is the candidate-root ladder (each element on it covers
    // the most page text at its depth; the real content root is on it).
    const bodyTextLen = norm(document.body.innerText || '').length;
    const selOf = (e) => e.tagName.toLowerCase()
      + (e.id ? `#${e.id}` : '')
      + ((typeof e.className === 'string' && e.className.trim()) ? `.${e.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '');
    const candidates = [];
    let el = document.body;
    for (let depth = 0; depth < 8 && el; depth += 1) {
      let best = null; let bestLen = 0;
      for (const k of el.children) {
        if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(k.tagName)) continue;
        const L = norm(k.innerText || '').length;
        if (L > bestLen) { best = k; bestLen = L; }
      }
      if (!best || !bestLen) break;
      candidates.push({ sel: selOf(best), textLen: bestLen, ratio: bodyTextLen ? +(bestLen / bodyTextLen).toFixed(3) : null });
      el = best;
    }
    const missing = scopeDefs.filter((d, i) => !scopes[i]).map((d) => d.sel);
    return { error: `scope not found: ${missing.join(', ')} (among: ${scopeSelList})`, bodyTextLen, candidates };
  }
  const isVisible = (el) => {
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0 || el.offsetParent !== null;
  };
  // The number of lines an element clamps its text to, or null: a computed
  // -webkit-line-clamp on a vertical -webkit-box (the legacy clamp; Chrome
  // computes that display as flow-root / inline-block) or a standard
  // line-clamp. A -webkit-line-clamp on any other box clamps nothing. A card
  // that clamps a post body in the source clamps it in the target too
  // (content-model.md § The ordered stream, lineClamp).
  const linesClamped = (el) => {
    const st = getComputedStyle(el);
    const std = parseInt(st.getPropertyValue('line-clamp'), 10);
    if (std > 0) return std;
    const n = parseInt(st.webkitLineClamp || st.getPropertyValue('-webkit-line-clamp'), 10);
    const box = /^(-webkit-box|-webkit-inline-box|flow-root|inline-block)$/.test(st.display) && st.webkitBoxOrient === 'vertical';
    return n > 0 && box ? n : null;
  };
  // Shared image predicate — the SAME code dom-equality.mjs runs at gate
  // time (source-normalize.mjs IMG_VISIBLE), so capture and gate can never
  // drift on which images count as content.
  const imgVisible = (0, eval)(imgVisibleSrc);
  // The same collector, with CSS background photos: dom-equality counts them on the source too.
  const contentImages = (0, eval)(contentImagesSrc);
  // Tabs with no tab markup (source-normalize.mjs PLAIN_TABS, the detector measurePrep runs at gate time too).
  const plainTabs = (0, eval)(plainTabsSrc);
  // A link is an <a> with an href; one without is inline text. A tab (role=tab, or a control PLAIN_TABS found) is
  // a control, not a link: the slot's tabs behaviour carries its label (content-model.md § ctas).
  const tabControls = new Set();
  const isLink = (a) => /\S/.test(a.getAttribute('href') || '') && !a.matches('[role="tab"]') && !tabControls.has(a);
  // An <a> that goes nowhere — href "#" alone, or role=button on a "#…" / javascript: href — is a control (a popup or
  // toggle opener): a stream cta with control: true, never a link the slot's ctas must keep (content-model.md § ctas).
  const isControl = (a) => { const h = (a.getAttribute('href') || '').trim(); return h === '#' || (a.matches('[role="button"]') && /^(#|javascript:)/i.test(h)); };
  const kindOf = (el) => {
    const t = el.tagName.toLowerCase();
    if (/^h[1-6]$/.test(t)) return 'heading';
    if (t === 'p') return 'paragraph';
    if (t === 'li') return 'listItem';
    if (t === 'a') return isLink(el) ? 'cta' : null;
    if (t === 'img') return 'image';
    // Form controls are stream nodes (F-R3): a <select>'s option text is
    // part of innerText — the byte-gate reference — but getComputedStyle on
    // <option> is display:none, so without an explicit kind the options are
    // skipped by the stream AND every per-type array, leaving the slot's
    // bytes unreconstructable from structured fields (nonprofit site, s03).
    if (t === 'select' || t === 'input' || t === 'textarea') return 'formControl';
    return null;
  };
  // Shared shape for the stream node and the per-type formControls array.
  const formControlData = (el) => {
    const tag = el.tagName.toLowerCase();
    const d = { control: tag, text: norm(el.innerText) };
    const name = el.getAttribute('name'); if (name) d.name = name;
    if (tag === 'select') {
      // option texts VERBATIM, in order — the renderer emits them as an
      // equivalent control, option order preserved (content-model.md).
      d.options = Array.from(el.options).map((o) => norm(o.textContent));
      d.selectedIndex = el.selectedIndex;
    } else {
      if (tag === 'input') d.inputType = el.type || 'text';
      if (el.value) d.value = el.value;
      const ph = el.getAttribute('placeholder'); if (ph) d.placeholder = ph;
    }
    return d;
  };

  // Section slots: for each scope, descend single-child wrappers, then take
  // children as content blocks — unless the scope is marked whole ("!").
  // Never content: a JSON-LD <script> (its text is its innerText) in the scope would be a slot of its own.
  const contentKids = (el) => Array.from(el.children).filter((k) => !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(k.tagName));
  // A background photo counts as content: a band that holds only one is a slot, and a wrapper that paints one is
  // kept whole rather than descended through (its photo would be lost with it).
  const bgPhotos = (el) => contentImages([el], { backgrounds: true }).filter((e) => e.background);
  const sectionEls = [];
  scopes.forEach((scope, si) => {
    if (scopeDefs[si].whole) { sectionEls.push(scope); return; }
    let root = scope;
    while (contentKids(root).length === 1) {
      [root] = contentKids(root);
      if (bgPhotos(root).some((e) => e.el === root)) { sectionEls.push(root); return; }
    }
    contentKids(root)
      .filter((el) => norm(el.innerText).length > 0 || el.querySelector('img') || bgPhotos(el).length > 0)
      .forEach((el) => sectionEls.push(el));
  });

  // The parity gate pairs each source band with one slot. A source band is read as replica's source-spec reads it
  // (children of the content root, lone wrappers descended): a scope inside one band that yields 2+ slots splits it,
  // and every extra slot fails reskin-parity as an extra section.
  const bandRoot = mainSel ? document.querySelector(mainSel) : document.querySelector('main, [role="main"]');
  let bandCheck = null;
  if (!bandRoot) bandCheck = `band-split check skipped: content root ${mainSel || 'main, [role="main"]'} not found — pass --main as to parity-gate.mjs`;
  else {
    const SKIP = /^(SCRIPT|STYLE|LINK|META|TEMPLATE|NOSCRIPT|BR|HEAD|TITLE|BASE|WBR)$/;
    const hasBox = (el) => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width >= 1 && r.height >= 1; };
    const bandKids = (host) => [...host.children].flatMap((c) => {
      if (SKIP.test(c.tagName)) return [];
      const cs = getComputedStyle(c);
      if (cs.display === 'contents') return bandKids(c);
      return cs.position !== 'fixed' && hasBox(c) ? [c] : [];
    });
    const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    let bands = bandKids(bandRoot);
    for (let d = 0; d < 6 && bands.length === 1; d += 1) {
      const only = bands[0];
      if (only.tagName === 'SECTION' || only.classList.contains('section') || ownText(only) || /^(IMG|PICTURE|VIDEO|IFRAME|CANVAS|svg)$/i.test(only.tagName)) break;
      const inner = bandKids(only);
      if (!inner.length) break;
      bands = inner;
    }
    // Every band a scope splits is named at once, with the scope to use instead: each such band kept whole in place
    // of the scopes inside it, every other scope as given.
    const rootSel = mainSel || (bandRoot.id ? `#${bandRoot.id}` : bandRoot.tagName.toLowerCase());
    const splits = [];
    for (const [bi, band] of bands.entries()) {
      const narrowed = scopes.map((s, si) => (s !== band && band.contains(s) ? si : -1)).filter((si) => si >= 0);
      const slots = sectionEls.filter((el) => narrowed.some((si) => scopes[si] === el || scopes[si].contains(el)));
      if (slots.length < 2) continue;
      const steps = []; for (let e = band; e && e !== bandRoot; e = e.parentElement) steps.unshift(`:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`);
      const hint = `${band.tagName.toLowerCase()}${band.classList[0] ? `.${band.classList[0]}` : ''}`;
      splits.push({ bi, narrowed, n: slots.length, sel: `${rootSel} > ${steps.join(' > ')}`, said: `--scope "${narrowed.map((si) => scopeDefs[si].sel).join(', ')}" splits source band ${bi} (${hint}, "${norm(band.innerText).slice(0, 40)}") into ${slots.length} slots` });
    }
    if (splits.length) {
      const bandAt = new Map(splits.map((s) => [s.narrowed[0], s.sel])); const dropped = new Set(splits.flatMap((s) => s.narrowed));
      const fixed = scopeDefs.flatMap((d, si) => (bandAt.has(si) ? [`${bandAt.get(si)}!`] : dropped.has(si) ? [] : [`${d.sel}${d.whole ? '!' : ''}`])).join(',');
      return { error: `${splits.map((s) => s.said).join('; ')} — the parity gate pairs each source band with ONE slot, so the extra slots fail as extra sections. Scope the band itself or its parent (reference/content-model.md § Scope discovery); with ${splits.length > 1 ? 'these bands' : 'this band'} kept whole: --scope "${fixed}"` };
    }
  }

  const panelOf = (t) => document.getElementById(t.getAttribute('aria-controls') || (t.getAttribute('href') || '').replace(/^#/, ''));
  // A [role=tablist] whose every tab is followed by its own panel before the next tab (a jQuery UI accordion:
  // header, panel, header, panel) is an accordion, not tabs.
  const stacked = new Map();
  const accordionList = (list) => {
    if (!list) return false;
    if (!stacked.has(list)) {
      const tabs = [...list.querySelectorAll('[role="tab"]')].filter((t) => t.closest('[role="tablist"]') === list);
      const panels = tabs.map(panelOf);
      const before = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      stacked.set(list, tabs.length > 0 && panels.every(Boolean)
        && tabs.every((t, k) => before(t, panels[k]) && (k === tabs.length - 1 || before(panels[k], tabs[k + 1]))));
    }
    return stacked.get(list);
  };
  // An accordion in a slot (content-model.md § Behaviour): disclosure items — <details>/<summary>, or a control
  // naming its panel with aria-controls (not a tab, a popup, or navigation; a tab of a stacked tablist is one).
  // Two or more items, or one <details>, stacked tab or [aria-expanded] control. Its closed panels are page
  // content: open for the slot's capture, restored after.
  // A popup an [aria-expanded][aria-controls] control opens: its hidden target holds its own close control (a button
  // or role=button labelled close / dismiss / ×). An accordion panel has none: a popup is a dialog, never an accordion.
  const CLOSE = /^(close|dismiss|×|✕|x)\b|\bclose\b/i;
  const popupOf = (c, target) => c.matches('[aria-expanded][aria-controls]') && !isVisible(target)
    && [...target.querySelectorAll('button, [role="button"]')].some((b) => CLOSE.test(norm(b.getAttribute('aria-label') || b.textContent || '')));
  const accordionOf = (sec) => {
    const inside = (el, sel) => { const n = el.closest(sel); return n && sec.contains(n); };
    const items = [];
    for (const d of sec.querySelectorAll('details')) {
      const head = d.querySelector(':scope > summary');
      if (head) items.push({ head, panel: d, details: d, one: true });
    }
    for (const c of sec.querySelectorAll('[aria-controls]')) {
      const tab = c.matches('[role="tab"]') && accordionList(c.closest('[role="tablist"]'));
      if (tabControls.has(c) || (!tab && c.matches('[role="tab"], [aria-haspopup]:not([aria-haspopup="false"])'))) continue;
      if (inside(c, 'nav, header, [role="navigation"], [role="menu"], [role="menubar"]') || (!tab && inside(c, '[role="tablist"]'))) continue;
      const panel = document.getElementById(c.getAttribute('aria-controls'));
      if (!panel || !sec.contains(panel) || panel.contains(c) || popupOf(c, panel)) continue;
      items.push({ head: c.closest('h1,h2,h3,h4,h5,h6') || c, panel, one: tab || c.hasAttribute('aria-expanded') });
    }
    return items.length > 1 || items[0]?.one ? items : null;
  };
  const openAccordion = (items) => {
    const undo = [];
    for (const { panel, details } of items) {
      if (details) { if (!details.open) { details.open = true; undo.push(() => { details.open = false; }); } continue; }
      const was = { hidden: panel.hidden, style: panel.getAttribute('style') };
      panel.hidden = false;
      // No transition: a visibility or opacity transition (0.5s on a popup) keeps the old value through this tick.
      panel.style.setProperty('transition', 'none', 'important');
      const st = getComputedStyle(panel);
      if (st.display === 'none') panel.style.setProperty('display', 'block', 'important');
      if (st.visibility === 'hidden') panel.style.setProperty('visibility', 'visible', 'important');
      if (st.opacity === '0') panel.style.setProperty('opacity', '1', 'important');
      // Restored with no transition first (style flushed), so closing does not fade it out visibly for 0.5s.
      undo.push(() => {
        panel.hidden = was.hidden;
        panel.setAttribute('style', `${was.style || ''};transition:none !important`);
        getComputedStyle(panel).visibility; // eslint-disable-line no-unused-expressions
        if (was.style === null) panel.removeAttribute('style'); else panel.setAttribute('style', was.style);
      });
    }
    return () => undo.reverse().forEach((f) => f());
  };
  // Tabs in a slot (content-model.md § Behaviour): the first [role=tablist] that is not stacked, else the first
  // strip PLAIN_TABS finds (run before anything opens). Every panel is page content: hidden panels open for the
  // slot's capture like an accordion's and close again after.
  const tabsOf = (sec) => {
    const plain = plainTabs(sec).filter((g) => g.panels.every((p) => sec.contains(p)));
    plain.forEach((g) => g.tabs.forEach((t) => tabControls.add(t)));
    const list = [...sec.querySelectorAll('[role="tablist"]')].find((l) => !accordionList(l));
    const tabs = [...(list?.querySelectorAll('[role="tab"]') || [])];
    return { first: list ? { list, tabs, panels: tabs.map(panelOf) } : plain[0] || null, plain };
  };
  const hiddenTabPanels = (sec, { first, plain }) => [...(first?.panels || []), ...plain.flatMap((g) => g.panels)]
    .filter((panel, k, all) => panel && all.indexOf(panel) === k && sec.contains(panel) && !isVisible(panel)).map((panel) => ({ panel }));

  // Band tone: the band's effective background (its first opaque ancestor's colour, or the colour of a child that
  // covers the band — a transparent wrapper round a painted hero) by WCAG luminance, dark below 0.25, light above 0.85.
  // Set only where the band stands apart from the page's own colour: by tone class, or as a visibly darker light band
  // (over 0.06 below the page) — a band in the page colour is the page, not a toned band.
  const opaqueOf = (e) => {
    const m = getComputedStyle(e).backgroundColor.match(/rgba?\(([^)]+)\)/);
    const c = m ? m[1].split(/[\s,/]+/).filter(Boolean).map(Number) : null;
    return c && (c.length < 4 || c[3] === 1) ? c.slice(0, 3) : null;
  };
  const coverBg = (el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    for (let e = el, depth = 0; e && depth < 4; depth += 1) {
      const kids = [...e.children].filter(isVisible);
      e = kids.length === 1 ? kids[0] : null;
      if (!e) return null;
      const k = e.getBoundingClientRect();
      if (k.width < r.width * 0.95 || k.height < r.height * 0.95) return null;
      const c = opaqueOf(e);
      if (c) return c;
    }
    return null;
  };
  const opaqueBg = (el) => {
    const own = opaqueOf(el);
    if (own) return own;
    const cover = coverBg(el);
    if (cover) return cover;
    for (let e = el.parentElement; e; e = e.parentElement) { const c = opaqueOf(e); if (c) return c; }
    return [255, 255, 255];
  };
  const lum = ([r, g, b]) => [r, g, b].map((x) => { const c = x / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
    .reduce((a, c, k) => a + c * [0.2126, 0.7152, 0.0722][k], 0);
  const toneOfLum = (l) => (l < 0.25 ? 'dark' : l > 0.85 ? 'light' : null);
  const pageLum = lum(opaqueBg(document.body));
  const toneOf = (sec) => {
    const l = lum(opaqueBg(sec)); const t = toneOfLum(l);
    return t && (t !== toneOfLum(pageLum) || pageLum - l > 0.06) ? t : null;
  };

  // The body copy size: the font size that sets the most visible paragraph text in the scopes.
  let bodySize;
  const bodyPx = () => {
    if (bodySize !== undefined) return bodySize;
    // The mode over every visible text run, weighted by length: body copy set in li, td or a bare div counts as
    // much as body copy in a p. Headings are display type, not body.
    const weight = new Map(); const shownEl = new Map();
    for (const root of scopes) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        const el = t.parentElement; const len = norm(t.data).length;
        if (!len || !el || el.closest('h1,h2,h3,h4,h5,h6,[role="heading"],script,style,noscript,template')) continue;
        if (!shownEl.has(el)) shownEl.set(el, isVisible(el));
        if (shownEl.get(el)) { const px = parseFloat(getComputedStyle(el).fontSize); weight.set(px, (weight.get(px) || 0) + len); }
      }
    }
    bodySize = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
    return bodySize;
  };

  // In-page link targets (a[href="#id"] anywhere on the page): each id goes to the first stream node at or after
  // its element, once, so the rendered page keeps the target (content-model.md § The ordered stream, anchor).
  const linkedIds = new Set([...document.querySelectorAll('a[href^="#"]')].map((a) => { try { return decodeURIComponent(a.getAttribute('href').slice(1)); } catch { return ''; } }).filter(Boolean));
  const anchored = new Set();

  const sections = sectionEls.map((sec, i) => {
    const tabSet = tabsOf(sec);
    const accordion = accordionOf(sec);
    const closeAccordion = accordion ? openAccordion(accordion) : () => {};
    const closeTabs = openAccordion(hiddenTabPanels(sec, tabSet));
    // querySelectorAll never matches the root element itself — a slot root
    // that IS an h1..h6/p/li/a (an sr-only h2 scoped with "!") must be
    // classified as that kind, not fall through to leftovers.
    const q = (sel) => (sec.matches(sel) ? [sec] : []).concat(Array.from(sec.querySelectorAll(sel)));
    const headings = q('h1,h2,h3,h4,h5,h6')
      .filter(isVisible)
      .map((h) => ({ level: h.tagName.toLowerCase(), text: norm(h.innerText) }))
      .filter((h) => h.text);
    const ctas = q('a')
      .filter((a) => isLink(a) && !isControl(a) && isVisible(a))
      .map((a) => ({
        text: norm(a.innerText),
        href: a.getAttribute('href') || '',
        absHref: a.href || '',
        classes: (typeof a.className === 'string' ? a.className : ''),
      }))
      .filter((a) => a.text);
    const paragraphs = q('p')
      .filter(isVisible)
      .map((p) => norm(p.innerText))
      .filter(Boolean);
    const listItems = q('li')
      .filter(isVisible)
      .map((li) => norm(li.innerText))
      .filter(Boolean);
    // A background photo is an image node like an <img>: its alt is the aria-label of a role="img" host, its
    // size the host box (content-model.md § images).
    const secImages = contentImages([sec], { backgrounds: true });
    const bgNodes = new Map(secImages.filter((e) => e.background).map((e) => [e.el, {
      kind: 'image', currentSrc: e.src, alt: e.el.getAttribute('role') === 'img' ? (e.el.getAttribute('aria-label') || '') : '', background: true,
    }]));
    const images = secImages.map(({ el, src, background }) => {
      if (!background) return { currentSrc: src, alt: el.getAttribute('alt') || '', w: el.naturalWidth, h: el.naturalHeight };
      const r = el.getBoundingClientRect();
      return { currentSrc: src, alt: bgNodes.get(el).alt, w: Math.round(r.width), h: Math.round(r.height), background: true };
    });
    // Form controls (F-R3) — visibility is tested on the CONTROL, not its
    // options (options compute display:none); input[type=hidden] is excluded
    // by the same predicate.
    const formControls = q('select,input,textarea')
      .filter(isVisible)
      .map(formControlData);
    // Text nodes not inside h*/p/li/a — leftovers (eyebrows, spans, button
    // labels, figcaptions…). These carry real content; never drop them.
    const covered = new Set();
    q('h1,h2,h3,h4,h5,h6,p,li').concat(q('a').filter(isLink)).forEach((el) => {
      el.querySelectorAll('*').forEach((c) => covered.add(c)); covered.add(el);
    });
    const leftovers = [];
    const walker = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || covered.has(parent) || !isVisible(parent)) continue;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName)) continue;
      const t = norm(node.textContent);
      if (t) {
        leftovers.push({
          text: t,
          parentTag: parent.tagName.toLowerCase(),
          parentClass: (typeof parent.className === 'string' ? parent.className : '').slice(0, 60),
        });
      }
    }
    // ---- The ordered stream (reference/content-model.md § The ordered
    // stream): the same content as kind-tagged nodes in DOCUMENT ORDER,
    // nesting preserved (a hero <a> wrapping its h2 is a cta node with a
    // heading child; a news h3 wrapping its <a> is the reverse), each node
    // carrying `sep` — '' when it joins the previous text with NO separator
    // (inline zero-separator runs), ' ' when whitespace separates them.
    // Renderers consume this; they no longer reconstruct order from
    // visibleText as an oracle.
    // Clamped text: a node whose element clamps (or that sits in a clamped
    // transparent wrapper) carries lineClamp + clampGroup; nodes sharing a
    // group came from one clamped element, and the renderer clamps them
    // together. Groups are numbered per slot.
    let clampSeq = 0;
    const clampOf = (el) => { const n = linesClamped(el); return n ? { lines: n, group: ++clampSeq } : null; };
    const withClamp = (n, c) => (c ? Object.assign(n, { lineClamp: c.lines, clampGroup: c.group }) : n);
    const nodeEl = new WeakMap(); // stream node → its element (a text node → its parent), for behaviourOf
    const listIds = new Map();
    const tableIds = new Map();
    const MARKS = { B: 'strong', STRONG: 'strong', I: 'em', EM: 'em', SUP: 'sup', SUB: 'sub' };
    // A cell's column in the table's grid: cellIndex counts cells, so a colspan or a rowspan from a row above shifts it.
    const grids = new Map();
    const gridCol = (table, cell) => {
      if (!grids.has(table)) {
        const at = new Map(); const taken = [];
        [...table.rows].forEach((tr, r) => {
          let c = 0;
          for (const td of tr.cells) {
            while (taken[r]?.has(c)) c++;
            at.set(td, c);
            const cs = Math.max(1, parseInt(td.getAttribute('colspan'), 10) || 1); const rs = Math.max(1, parseInt(td.getAttribute('rowspan'), 10) || 1);
            for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) (taken[r + dr] ||= new Set()).add(c + dc);
            c += cs;
          }
        });
        grids.set(table, at);
      }
      return grids.get(table).get(cell) ?? cell.cellIndex;
    };
    const cellOf = (el) => {
      if (el.tagName !== 'TD' && el.tagName !== 'TH') return null;
      const table = el.closest('table');
      if (!table || /^(presentation|none)$/.test(table.getAttribute('role') || '')) return null;
      if (!tableIds.has(table)) tableIds.set(table, tableIds.size);
      const tw = table.getBoundingClientRect().width;
      const w = tw ? Math.round((el.getBoundingClientRect().width / tw) * 100) : 0;
      const span = (a) => Math.max(1, parseInt(el.getAttribute(a), 10) || 1);
      const colspan = span('colspan'); const rowspan = span('rowspan');
      return { table: tableIds.get(table), row: el.parentElement.rowIndex, col: gridCol(table, el), ...(colspan > 1 ? { colspan } : {}), ...(rowspan > 1 ? { rowspan } : {}), ...(el.tagName === 'TH' || el.closest('thead') ? { header: true } : {}), ...(w ? { w } : {}) };
    };
    function nodeFor(el, inherited = null, marks = []) {
      const kind = kindOf(el);
      if (kind === 'image') {
        if (!imgVisible(el)) return null;
        const rw = Math.round(el.getBoundingClientRect().width);
        return { kind: 'image', currentSrc: el.currentSrc || el.src || '', alt: el.getAttribute('alt') || '', ...(rw ? { rw } : {}) };
      }
      if (kind === 'formControl') {
        if (!isVisible(el)) return null;
        // text is norm(innerText) — for a <select> that includes the option
        // texts, so the node tiles visibleText like any other stream node;
        // the structured fields (options/value/placeholder) are the render
        // surface (F-R3). No descent: options ARE the structure.
        return { kind: 'formControl', ...formControlData(el), display: getComputedStyle(el).display };
      }
      if (!isVisible(el)) return null;
      const n = { kind, text: norm(el.innerText), display: getComputedStyle(el).display };
      withClamp(n, clampOf(el) || inherited);
      if (kind === 'heading') n.level = el.tagName.toLowerCase();
      // Small print (references, abbreviations, footnotes): a paragraph or list item set clearly below the body copy.
      if ((kind === 'paragraph' || kind === 'listItem') && bodyPx() && parseFloat(getComputedStyle(el).fontSize) < bodyPx() * 0.9) n.small = true;
      // A large stat (72%, $45bn): copy set at 1.6x the body copy or more. Headings are display type already.
      if (kind === 'paragraph' && bodyPx() && parseFloat(getComputedStyle(el).fontSize) >= bodyPx() * 1.6) n.emphasis = 'large';
      // A list item names its list and that list's vertical box: a header with a utility list above the logo
      // row keeps it as its own tier (render.md § Header tiers).
      if (kind === 'listItem' && el.parentElement && /^(UL|OL)$/.test(el.parentElement.tagName)) {
        const listEl = el.parentElement;
        if (!listIds.has(listEl)) listIds.set(listEl, listIds.size);
        const r = listEl.getBoundingClientRect();
        Object.assign(n, { list: listIds.get(listEl), listTop: Math.round(r.top + scrollY), listBottom: Math.round(r.bottom + scrollY) });
      }
      if (kind === 'cta') {
        n.href = el.getAttribute('href') || '';
        n.absHref = el.href || '';
        n.classes = (typeof el.className === 'string' ? el.className : '');
        if (isControl(el)) n.control = true;
        // Styled as a button whatever its class names (utility-CSS sites): a painted background or a
        // visible border, plus button-sized padding.
        const cs = getComputedStyle(el); const px = (v) => parseFloat(v) || 0;
        const painted = !/^(transparent|rgba\(\d+,\s*\d+,\s*\d+,\s*0\))$/.test(cs.backgroundColor)
          || (cs.borderStyle !== 'none' && px(cs.borderTopWidth) > 0 && px(cs.borderLeftWidth) > 0);
        if (painted && px(cs.paddingLeft) >= 8 && px(cs.paddingRight) >= 8 && px(cs.paddingTop) >= 4) n.buttonLike = true;
      }
      const children = streamOf(el, null, marks);
      // Pure-text leaves need no children; keep them only when they add
      // structure (nested cta/heading/image, interleaved text runs) or a
      // paragraph's or list item's marks (a paragraph that is all bold).
      const lone = children.length === 1 && children[0].kind === 'text' && children[0].text === n.text
        && !(children[0].marks && (kind === 'paragraph' || kind === 'listItem'));
      if (!lone && children.length) n.children = children;
      if (!n.text && !(n.children && n.children.length)) return null;
      return n;
    }
    // A node after a <br> carries br; a text run inside <b>/<strong>, <i>/<em>, <sup> or <sub> names its
    // marks; a node in a <td>/<th> names its cell (content-model.md § The ordered stream).
    function streamOf(rootEl, rootClamp = null, rootMarks = []) {
      const out = []; let br = false;
      const push = (n, el, cell) => {
        if (br) { n.br = true; br = false; }
        if (cell) n.cell = cell;
        out.push(n); nodeEl.set(n, el);
      };
      (function walk(el, clamp, marks, cell) {
        for (const node of el.childNodes) {
          if (node.nodeType === Node.TEXT_NODE) {
            let t = norm(node.textContent);
            if (t && isVisible(el) && !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) {
              // innerText-consistent basis (F-R2): the stream must tile
              // visibleText, and visibleText (plus both gates) is Chrome's
              // innerText. A text node enters the stream only if its text is
              // part of its parent's rendered innerText; the matched slice
              // is taken FROM innerText, so casing is Chrome's own rendered
              // case (text-transform included — no reimplementation).
              // What this drops, deliberately: SVG <title>/<desc> a11y
              // labels ("Arrow right", "Play" — no innerText on SVG
              // elements) and any text the UA renders invisible — the ghost
              // nodes that made spec-compliant renderers fail the byte gate.
              // Located via ciFind (never an index from a case-folded copy
              // applied to the original — the İ U+0130 offset-shift trap).
              const pInner = typeof el.innerText === 'string' ? norm(el.innerText) : '';
              const slice = ciFind(pInner, t);
              if (slice === null) continue; // absent from innerText → not in the byte reference → not a stream node
              t = slice;
              const tn = withClamp({
                kind: 'text',
                text: t,
                parentTag: el.tagName.toLowerCase(),
                parentClass: (typeof el.className === 'string' ? el.className : '').slice(0, 60),
                // An icon button's label sits in a nested span (often sr-only): the node is still the button.
                ...(el.tagName !== 'BUTTON' && el.closest('button') ? { inButton: true } : {}),
                ...(marks.length ? { marks } : {}),
                ...(bodyPx() && parseFloat(getComputedStyle(el).fontSize) >= bodyPx() * 1.6 && !el.closest('h1,h2,h3,h4,h5,h6,[role="heading"]') ? { emphasis: 'large' } : {}),
              }, clamp);
              push(tn, el, cell);
            }
            continue;
          }
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(node.tagName)) continue;
          if (node.tagName === 'BR') { if (out.length) br = true; continue; }
          if (bgNodes.has(node)) push({ ...bgNodes.get(node) }, node, cell);
          if (kindOf(node)) {
            const n = nodeFor(node, clamp, marks);
            if (n) push(n, node, cell);
            continue;
          }
          const mark = MARKS[node.tagName];
          // transparent wrapper — descend
          walk(node, clampOf(node) || clamp, mark && !marks.includes(mark) ? [...marks, mark] : marks, cellOf(node) || cell);
        }
      })(rootEl, rootClamp, rootMarks, null);
      return out;
    }
    // The side an image sits on beside its text: the text runs level with it (their boxes overlap it by
    // half their height) all lie on one side. Text over or under the image, or none level with it: null.
    // besideEls keeps, per image with a side, the text elements level with it.
    const besideEls = new Map();
    function sideOf(imgEl, texts) {
      const R = imgEl.getBoundingClientRect();
      if (R.width < 2 || R.height < 2) return null;
      let left = 0; let right = 0; const level = [];
      for (const el of texts) {
        if (el.contains(imgEl)) continue;
        const rg = document.createRange(); rg.selectNodeContents(el);
        const T = rg.getBoundingClientRect();
        if (T.width < 1 || T.height < 1) continue;
        if (Math.min(T.bottom, R.bottom) - Math.max(T.top, R.top) <= Math.min(T.height, R.height) / 2) continue;
        if (T.left >= R.right - 1) right += 1; else if (T.right <= R.left + 1) left += 1;
        // A button set on the image (its panel overlapping a corner) leaves the image beside the prose around it.
        else if (el.closest('a,button')) continue; else return null;
        level.push(el);
      }
      const side = right && !left ? 'left' : left && !right ? 'right' : null;
      if (side) besideEls.set(imgEl, level);
      return side;
    }
    const painted = (e) => {
      const st = getComputedStyle(e);
      const a = st.backgroundColor.match(/rgba?\(([^)]*)\)/);
      const alpha = a ? a[1].split(/[\s,/]+/).filter(Boolean)[3] : undefined;
      return (a && (alpha === undefined || parseFloat(alpha) > 0)) || st.backgroundImage !== 'none';
    };
    // A translucent layer over most of the image: a gradient on the image host, a positioned ::before or
    // ::after of the host, or an absolutely positioned sibling, painting a colour with alpha below 1.
    const translucent = (st) => /rgba?\([^)]*[,/]\s*0?\.\d+\s*\)|gradient\(/.test(`${st.backgroundColor} ${st.backgroundImage}`);
    function scrimOf(imgEl, R) {
      const covers = (r) => r.width * r.height >= (R.width * R.height) / 2;
      const host = getComputedStyle(imgEl);
      if (/gradient\(/.test(host.backgroundImage)) return true;
      for (const p of ['::before', '::after']) {
        const st = getComputedStyle(imgEl, p);
        if (st.content !== 'none' && /absolute|fixed/.test(st.position) && translucent(st)) return true;
      }
      for (const s of imgEl.parentElement ? imgEl.parentElement.children : []) {
        if (s === imgEl) continue;
        const st = getComputedStyle(s);
        if (/absolute|fixed/.test(st.position) && translucent(st) && covers(s.getBoundingClientRect())) return true;
      }
      return false;
    }
    // Where box B sits on image R: x and y by the smaller gap (center when the gaps differ by under 10%),
    // width as a share of the image.
    const placeOf = (B, R) => {
      const axis = (lo, hi, size, a, b) => (Math.abs(lo - hi) < size * 0.1 ? 'center' : lo < hi ? a : b);
      return {
        x: axis(B.left - R.left, R.right - B.right, R.width, 'start', 'end'),
        y: axis(B.top - R.top, R.bottom - B.bottom, R.height, 'top', 'bottom').replace('center', 'middle'),
        width: Math.round((B.width / R.width) * 100) / 100,
      };
    };
    // Text over an image: runs that the image covers by half their own area. backdrop is panel when a
    // box between such a run and the image paints a background (a cta's own fill is its button, not a
    // backdrop), else bare; bleed is whether the image spans the viewport; height is its rendered height;
    // place is where the panel (else the runs' union) sits on the image; scrim is whether a translucent
    // layer darkens it.
    function overOf(n, imgEl, texts) {
      const R = imgEl.getBoundingClientRect();
      if (R.width < 2 || R.height < 2) return;
      let found = false; let panel = null; let veil = false;
      // A box that paints only a translucent gradient over most of the image darkens it: a scrim, not a panel.
      const gradientVeil = (a) => {
        const st = getComputedStyle(a);
        if (!/gradient\(/.test(st.backgroundImage) || /url\(/.test(st.backgroundImage)) return false;
        const c = st.backgroundColor.match(/rgba?\(([^)]*)\)/);
        if (c && parseFloat(c[1].split(/[\s,/]+/).filter(Boolean)[3] ?? '1') > 0) return false;
        const A = a.getBoundingClientRect();
        return (Math.min(A.right, R.right) - Math.max(A.left, R.left)) * (Math.min(A.bottom, R.bottom) - Math.max(A.top, R.top)) >= (R.width * R.height) / 2;
      };
      const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      for (const [t, el] of texts) {
        // An image beside its text (side) is no backdrop to a button set on it.
        if (el.contains(imgEl) || (n.side && el.closest('a,button'))) continue;
        const rg = document.createRange(); rg.selectNodeContents(el);
        const T = rg.getBoundingClientRect();
        if (T.width < 1 || T.height < 1) continue;
        const ix = Math.min(T.right, R.right) - Math.max(T.left, R.left);
        const iy = Math.min(T.bottom, R.bottom) - Math.max(T.top, R.top);
        if (ix <= 0 || iy <= 0 || ix * iy < (T.width * T.height) / 2) continue;
        found = true;
        box.left = Math.min(box.left, T.left); box.top = Math.min(box.top, T.top);
        box.right = Math.max(box.right, T.right); box.bottom = Math.max(box.bottom, T.bottom);
        for (let a = t.kind === 'cta' ? el.parentElement : el; a && !a.contains(imgEl); a = a.parentElement) {
          if (painted(a)) { if (gradientVeil(a)) { veil = true; continue; } panel = panel || a; break; }
        }
      }
      if (!found) return;
      n.backdrop = panel ? 'panel' : 'bare';
      n.bleed = R.width >= document.documentElement.clientWidth * 0.98;
      n.height = Math.round(R.height);
      const P = panel ? panel.getBoundingClientRect() : box;
      n.place = placeOf({ left: P.left, top: P.top, right: P.right, bottom: P.bottom, width: P.right - P.left }, R);
      n.scrim = veil || scrimOf(imgEl, R);
    }
    function assignSides(ordered) {
      const all = []; (function flat(ns) { for (const n of ns) { all.push(n); if (n.children) flat(n.children); } })(ordered);
      const textNodes = all.filter((n) => n.kind !== 'image' && n.text && nodeEl.get(n));
      const texts = textNodes.map((n) => nodeEl.get(n));
      for (const n of all) {
        if (n.kind !== 'image' || !nodeEl.get(n)) continue;
        n.side = sideOf(nodeEl.get(n), texts);
        overOf(n, nodeEl.get(n), textNodes.map((t) => [t, nodeEl.get(t)]));
      }
    }
    // The slot's text alignment: center when it has heading or paragraph text and every such run computes
    // text-align center. Anything else: none (the renderer keeps the type token's alignment).
    function alignOf(ordered) {
      const all = []; (function flat(ns) { for (const n of ns) { all.push(n); if (n.children) flat(n.children); } })(ordered);
      const els = all.filter((n) => /^(heading|paragraph|listItem)$/.test(n.kind) && n.text && nodeEl.get(n)).map((n) => nodeEl.get(n));
      return els.length && els.every((el) => /center/.test(getComputedStyle(el).textAlign)) ? 'center' : null;
    }
    // Assign `sep` flags by tiling each parent's normalized text with its
    // children's texts, left to right in document order — deterministic
    // (unlike oracle matching, order is known), and self-verifying: any
    // non-whitespace gap or unconsumed tail marks the slot unverified.
    function assignSeps(parentText, children) {
      let cursor = 0; let ok = true;
      for (const c of children) {
        c.sep = '';
        if (c.kind === 'image' || !c.text) continue;
        const idx = parentText.indexOf(c.text, cursor);
        if (idx < 0) { ok = false; c.sep = ' '; continue; }
        if (parentText.slice(cursor, idx).trim() !== '') ok = false;
        c.sep = idx === cursor ? '' : ' '; // first child is always '' (cursor 0, idx 0)
        cursor = idx + c.text.length;
        if (c.children) ok = assignSeps(c.text, c.children) && ok;
      }
      if (parentText.slice(cursor).trim() !== '') ok = false;
      return ok;
    }
    const visibleText = norm(sec.innerText);
    const ordered = kindOf(sec) ? [nodeFor(sec)].filter(Boolean) : streamOf(sec, clampOf(sec));
    if (bgNodes.has(sec)) { const n = { ...bgNodes.get(sec) }; ordered.unshift(n); nodeEl.set(n, sec); }
    const orderedVerified = assignSeps(visibleText, ordered);
    assignSides(ordered);
    for (const id of linkedIds) {
      const target = anchored.has(id) ? null : document.getElementById(id);
      if (!target || !(sec.contains(target) || target.contains(sec))) continue;
      const n = ordered.find((o) => { const el = nodeEl.get(o); return el && (el === target || target.contains(el) || (target.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)); });
      if (n && !n.anchor) { n.anchor = id; anchored.add(id); }
    }
    // The slot's components (its children past single-child wrappers, as slots are found): per top-level stream
    // node, the component holding it; per image beside its text, the components from the image to that text.
    // stream-render's slotParts turns them into `parts`, so a split puts only that pair beside each other.
    let croot = sec; while (contentKids(croot).length === 1) [croot] = contentKids(croot);
    const kids = contentKids(croot);
    const kidOf = (el) => (el ? kids.findIndex((k) => k.contains(el)) : -1);
    const media = [...besideEls].map(([imgEl, els]) => [imgEl, ...els].map(kidOf).filter((k) => k >= 0))
      .filter((ks) => ks.length).map((ks) => [Math.min(...ks), Math.max(...ks)]);
    const partInfo = kids.length > 1 && media.length ? { childOf: ordered.map((n) => kidOf(nodeEl.get(n))), media } : null;
    // Tiles: components set side by side, a row or more of them (a hero's columns, a mosaic). Per visible component in
    // stream order, its run of top-level nodes, its row (by top) and its width as a share of the slot's. A node outside
    // every component joins the one before it. Absent when the components stack, a run splits, or the stream opens outside one.
    // The components are found below any child that holds the whole stream (a row of columns beside an empty spacer).
    // tilesUnder(root, a, b): the tiles of ordered[a, b) by root's components, ranges in the slot's stream.
    const tilesUnder = (root, a, b) => {
      let troot = root; let tkids = contentKids(root);
      const els = ordered.slice(a, b).map((n) => nodeEl.get(n)).filter(Boolean);
      for (let d = 0; d < 8; d += 1) {
        const holder = tkids.find((k) => els.every((el) => k.contains(el)));
        if (!holder || holder === els[0] && els.length === 1) break;
        troot = holder; tkids = contentKids(troot);
      }
      const tkidOf = (el) => (el ? tkids.findIndex((k) => k.contains(el)) : -1);
      const W = troot.getBoundingClientRect().width;
      const rs = tkids.map((k) => k.getBoundingClientRect());
      const runs = [];
      for (let k = a; k < b; k += 1) {
        const c = tkidOf(nodeEl.get(ordered[k]));
        if (c < 0 || c === runs.at(-1)?.kid) { if (!runs.length) return null; runs.at(-1).range[1] = k + 1; continue; }
        if (runs.some((r) => r.kid === c)) return null;
        runs.push({ kid: c, range: [k, k + 1] });
      }
      const box = runs.map((r) => rs[r.kid]);
      if (runs.length < 2 || box.some((r) => r.width < 2 || r.height < 2) || !(W > 0)) return null;
      const level = (p, q) => Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > Math.min(p.height, q.height) / 2 && (p.right <= q.left + 1 || q.right <= p.left + 1);
      if (!box.some((p, x) => box.some((q, y) => x < y && level(p, q)))) return null;
      const tops = [...new Set(box.map((r) => Math.round(r.top)))].sort((p, q) => p - q).reduce((acc, t) => (acc.length && t - acc.at(-1) < 4 ? acc : [...acc, t]), []);
      return runs.map((r, x) => ({ range: r.range, row: tops.findLastIndex((t) => box[x].top >= t - 4), width: Math.round((box[x].width / W) * 100) / 100 }));
    };
    // A slot whose stream opens (or closes) outside its row of components (an intro heading and copy above a row of
    // cards, a band kept whole): the tiles of the largest run of top-level nodes one element holds alone, the nodes
    // before it the intro and after it the outro. Only a row of like components: every tile has a heading, or every
    // tile has the same node kinds — a text beside its image is a split, not tiles.
    const like = (ts) => ts.every((t) => ordered.slice(...t.range).some((n) => n.kind === 'heading'))
      || new Set(ts.map((t) => ordered.slice(...t.range).map((n) => n.kind).join())).size === 1;
    const innerTiles = () => {
      const at = new Map();
      ordered.forEach((n, k) => {
        for (let e = nodeEl.get(n)?.parentElement; e && e !== croot && croot.contains(e); e = e.parentElement) at.set(e, [...(at.get(e) || []), k]);
      });
      let best = null;
      for (const [el, ks] of at) {
        const [a] = ks; const b = ks.at(-1) + 1;
        if (b - a < 2 || ks.length !== b - a || (a === 0 && b === ordered.length) || (best && b - a <= best.n)) continue;
        const ts = tilesUnder(el, a, b);
        if (ts && like(ts)) best = { n: b - a, ts };
      }
      return best?.ts || null;
    };
    // Rows stacked in one band (a heading, a row of three, the next heading, its row): each component of the slot
    // whose own components are a row of like ones gives that row's tiles; any other component is one full-width tile
    // on its own row. Only with two such rows or more; one row is the intro, its tiles and the outro (innerTiles).
    const stackedRows = () => {
      let troot = croot;
      const els = ordered.map((n) => nodeEl.get(n)).filter(Boolean);
      for (let d = 0; d < 8; d += 1) { const h = contentKids(troot).find((k) => els.every((el) => k.contains(el))); if (!h) break; troot = h; }
      const comps = contentKids(troot);
      const W = troot.getBoundingClientRect().width;
      const runs = [];
      for (const [k, n] of ordered.entries()) {
        const c = comps.findIndex((e) => e.contains(nodeEl.get(n) || null));
        if (c < 0 || c === runs.at(-1)?.c) { if (!runs.length) return null; runs.at(-1).range[1] = k + 1; continue; }
        if (runs.some((r) => r.c === c)) return null;
        runs.push({ c, range: [k, k + 1] });
      }
      if (!(W > 0) || runs.length < 3) return null;
      const out = []; let row = 0; let rowsOf = 0;
      for (const r of runs) {
        const sub = r.range[1] - r.range[0] > 1 ? tilesUnder(comps[r.c], ...r.range) : null;
        if (sub && like(sub)) {
          rowsOf += 1;
          const base = row; for (const t of sub) out.push({ ...t, row: base + t.row });
          row = base + Math.max(...sub.map((t) => t.row)) + 1;
        } else {
          const w = comps[r.c].getBoundingClientRect().width;
          out.push({ range: r.range, row, width: Math.round((Math.min(w, W) / W) * 100) / 100 }); row += 1;
        }
      }
      return rowsOf >= 2 ? out : null;
    };
    const tiles = tilesUnder(croot, 0, ordered.length) || stackedRows() || innerTiles();
    // Behaviour the source gives this slot (content-model.md § Behaviour): a tray pinned to the
    // viewport's bottom edge, tabs (their labels and each panel's run of top-level stream nodes), an
    // accordion (each item's header and panel runs), a carousel (each real slide's run), a dialog (its trigger and content), a scroll box. The mapping keeps or drops each one
    // with a why (mapping-json.md `behaviour`).
    const behaviour = {};
    const range = (box, not = null) => {
      const at = ordered.map((n, k) => { const el = nodeEl.get(n) || null; return box.contains(el) && !(not && not.contains(el)) ? k : -1; }).filter((k) => k >= 0);
      return at.length ? [at[0], at[at.length - 1] + 1] : null;
    };
    let pinned = null;
    for (let e = sec; e && e !== document.body; e = e.parentElement) {
      const pos = getComputedStyle(e).position;
      if (pos !== 'fixed' && pos !== 'sticky') continue;
      const r = e.getBoundingClientRect();
      if (r.height > 0 && r.top + r.height / 2 > window.innerHeight / 2) {
        behaviour.tray = { position: pos, height: Math.round(r.height), toggle: !!e.querySelector('button, [aria-expanded]') };
        pinned = e;
      }
      break;
    }
    const tabEls = tabSet.first?.tabs || [];
    if (tabEls.length > 1) {
      const byRef = tabSet.first.panels;
      const panels = byRef.every(Boolean) ? byRef : [...sec.querySelectorAll('[role="tabpanel"]')];
      if (panels.length === tabEls.length) {
        const rects = panels.map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
        const { list } = tabSet.first;
        behaviour.tabs = {
          labels: tabEls.map((t) => norm(t.textContent)),
          visible: isVisible(list),
          list: range(list),
          panels: panels.map((p) => range(p)),
          columns: rects.length > 1 && rects.every((r) => Math.abs(r.top - rects[0].top) < 4) ? rects.length : 1,
        };
      }
    }
    if (accordion) {
      // Item order is document order; each header run sits before its panel run, none overlapping.
      const items = accordion.map(({ head, panel }) => ({ head: range(head), panel: range(panel, head) }))
        .filter((it) => it.head && it.panel).sort((a, b) => a.head[0] - b.head[0]);
      const apart = items.every((it, k) => it.head[1] <= it.panel[0] && (k === 0 || items[k - 1].panel[1] <= it.head[0]));
      // One item only when the source holds a one-item accordion (`one`), not one left of several.
      const one = accordion.length === 1 && accordion[0].one;
      if (apart && (items.length > 1 || (items.length && one))) behaviour.accordion = one ? { items, one: true } : { items };
    }
    // A carousel the normalize step marked (N-D2): each real slide's run of stream nodes, clones already gone. Tracks
    // with as many slides elsewhere in the slot (synced: an image track and its text track, slide k beside slide k) are
    // one carousel: `synced` holds each other track's slide runs, since a slide range cannot skip the nodes between.
    const tracks = [...sec.querySelectorAll('[data-sd-carousel]')].filter((t) => !t.parentElement.closest('[data-sd-carousel]'))
      .map((t) => [...t.querySelectorAll('[data-sd-slide]')].filter((e) => e.closest('[data-sd-carousel]') === t).map((e) => range(e)))
      .filter((s) => s.length > 1 && s.every(Boolean));
    if (tracks.length) {
      const [slides] = tracks;
      const synced = tracks.slice(1).filter((s) => s.length === slides.length && s.every((r) => slides.every((p) => r[1] <= p[0] || p[1] <= r[0])));
      behaviour.carousel = synced.length ? { slides, synced } : { slides };
    }
    // A dialog the slot opens (a modal, a bio popup): the trigger's top-level stream index and the hidden target's
    // content, captured with the same walker while it is opened for a moment. A target that is missing or already
    // shown records nothing (it is no dialog, or its text is already the slot's).
    const dialogs = [];
    for (const t of sec.querySelectorAll('[aria-haspopup="dialog"], [data-bs-toggle="modal"], [data-toggle="modal"], a[href^="#"], [aria-expanded][aria-controls]')) {
      // aria-controls names the id as written (a source id can hold a space: "AZD0120 DURGA-1"), else its first token.
      const ctl = t.getAttribute('data-bs-target') || t.getAttribute('data-target') ? null : t.getAttribute('aria-controls');
      const ref = t.getAttribute('data-bs-target') || t.getAttribute('data-target') || t.getAttribute('href') || '';
      const byCtl = ctl ? [ctl, ctl.trim().split(/\s+/)[0]].find((v) => v && document.getElementById(v)) : null;
      const id = byCtl || (ref.match(/^#([\w-]+)$/) || [])[1];
      const target = id ? document.getElementById(id) : null;
      if (!target || dialogs.some((d) => d.id === id) || isVisible(target) || target.contains(t)) continue;
      if (!t.matches('[aria-haspopup="dialog"], [data-bs-toggle="modal"], [data-toggle="modal"]') && !target.matches('dialog, [role="dialog"], [role="alertdialog"], .modal') && !popupOf(t, target)) continue;
      const trigger = ordered.findIndex((n) => { const el = nodeEl.get(n); return el && (el === t || el.contains(t) || t.contains(el)); });
      if (trigger < 0) continue;
      const popup = popupOf(t, target);
      const shut = openAccordion([{ panel: target }]);
      // A popup's own close control is chrome, not content: the rendered dialog has its own close button.
      const closers = popup ? [...target.querySelectorAll('button, [role="button"]')].filter((b) => CLOSE.test(norm(b.getAttribute('aria-label') || b.textContent || ''))) : [];
      const was = closers.map((b) => b.getAttribute('style'));
      closers.forEach((b) => b.style.setProperty('display', 'none', 'important'));
      const parts = streamOf(target);
      closers.forEach((b, k) => { if (was[k] === null) b.removeAttribute('style'); else b.setAttribute('style', was[k]); });
      shut();
      const headOf = (ns) => { for (const n of ns) { if (n.kind === 'heading') return n.text; const h = headOf(n.children || []); if (h) return h; } return null; };
      if (parts.length) dialogs.push({ trigger, id, title: headOf(parts) || norm(target.getAttribute('aria-label') || '') || norm(t.innerText), parts });
    }
    if (dialogs.length) behaviour.dialog = { items: dialogs };
    const box = [sec, ...sec.querySelectorAll('*')].find((e) => {
      const st = getComputedStyle(e);
      return e !== pinned && /^(auto|scroll)$/.test(st.overflowY) && e.clientHeight > 0 && e.scrollHeight > e.clientHeight + 1 && norm(e.innerText).length > 0;
    });
    if (box) behaviour.scroll = { maxHeight: box.clientHeight };
    closeTabs();
    closeAccordion();
    const align = alignOf(ordered);
    // The slot's layout on the source: measure, the horizontal span of its visible content (text by its line boxes; an
    // image its text sits on excluded: the band carries it); row, the most headings side by side at one top (a card grid's columns).
    const flatAll = []; (function flat(ns) { for (const n of ns) { flatAll.push(n); if (n.children) flat(n.children); } })(ordered);
    const lineBox = (n) => { const el = nodeEl.get(n); if (!el) return null; if (n.kind === 'image') return el.getBoundingClientRect(); const rg = document.createRange(); rg.selectNodeContents(el); return rg.getBoundingClientRect(); };
    const rects = flatAll.filter((n) => !n.backdrop).map(lineBox).filter((r) => r && r.width > 0 && r.height > 0);
    const measure = rects.length ? Math.round(Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left))) : 0;
    const tops = flatAll.filter((n) => n.kind === 'heading').map((n) => nodeEl.get(n)?.getBoundingClientRect()).filter((r) => r && r.width > 0).map((r) => r.top);
    const row = Math.max(0, ...tops.map((t) => tops.filter((u) => Math.abs(u - t) < 4).length));
    // Tiles from heading groups, when the components gave none but headings sit side by side (row > 1: a stats row, a
    // phase per column): each top-level heading of the level that shares a top starts a tile, up to the next one; the
    // nodes before the first are the slot's intro, outside every tile. Its row by heading top, its width the share of
    // its content's line boxes. None when a tile shows nothing or two tiles of one row overlap side to side.
    const headingTiles = () => {
      const W = croot.getBoundingClientRect().width;
      if (tiles || row < 2 || !(W > 0)) return null;
      const topOf = (n) => nodeEl.get(n)?.getBoundingClientRect().top;
      const heads = ordered.map((n, k) => [n, k]).filter(([n]) => n.kind === 'heading' && Number.isFinite(topOf(n)));
      const level = heads.find(([n]) => heads.some(([m]) => m !== n && m.level === n.level && Math.abs(topOf(m) - topOf(n)) < 4))?.[0].level;
      // A tile starts at its heading, or at the visually hidden labels (under 2px) right before it ("Phase II").
      const tiny = (n) => { const r = nodeEl.get(n)?.getBoundingClientRect(); return !!r && (r.width < 2 || r.height < 2); };
      const starts = heads.filter(([n]) => n.level === level).map(([, k]) => k)
        .map((k, x, all) => { let s = k; while (s - 1 > (all[x - 1] ?? -1) && tiny(ordered[s - 1])) s -= 1; return s; });
      if (starts.length < 2) return null;
      const box = starts.map((k, x) => {
        const range = [k, starts[x + 1] ?? ordered.length];
        // Each top-level node's own box: a hidden popup positioned inside a list item does not widen it, as its
        // content range would. A visually hidden label (1×1px, screen readers only) is no part of the tile's box.
        const rs = ordered.slice(...range).filter((n) => !n.backdrop).map((n) => nodeEl.get(n)?.getBoundingClientRect()).filter((r) => r && r.width >= 2 && r.height >= 2);
        return rs.length ? { range, top: topOf(ordered[k]), left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)) } : null;
      });
      if (box.some((b) => !b)) return null;
      const rowTops = [...new Set(box.map((b) => Math.round(b.top)))].sort((a, b) => a - b).reduce((acc, t) => (acc.length && t - acc.at(-1) < 4 ? acc : [...acc, t]), []);
      const rowOf = (b) => rowTops.findLastIndex((t) => b.top >= t - 4);
      if (box.some((a, x) => box.some((b, y) => x < y && rowOf(a) === rowOf(b) && a.left < b.right - 1 && b.left < a.right - 1))) return null;
      return box.map((b) => ({ range: b.range, row: rowOf(b), width: Math.round(((b.right - b.left) / W) * 100) / 100 }));
    };
    const tileRuns = tiles || headingTiles();
    return {
      slot: `s${String(i + 1).padStart(2, '0')}`,
      rootTag: sec.tagName.toLowerCase(),
      rootClass: (typeof sec.className === 'string' ? sec.className : ''),
      ...(norm(sec.getAttribute('aria-label') || '') ? { rootLabel: norm(sec.getAttribute('aria-label')) } : {}),
      visibleText,
      headings, paragraphs, listItems, ctas, images, formControls, leftovers,
      ordered, orderedVerified,
      ...(partInfo ? { partInfo } : {}),
      ...(tileRuns ? { tiles: tileRuns } : {}),
      ...(align ? { align } : {}),
      ...(measure ? { measure } : {}),
      ...(row > 1 ? { row } : {}),
      ...(toneOf(sec) ? { tone: toneOf(sec) } : {}),
      ...(Object.keys(behaviour).length ? { behaviour } : {}),
    };
  });

  // Scope-coverage diagnostic (reference/content-model.md § Scope discovery):
  // the whole-body normalized text is the ceiling; the h1 must live in scope.
  const scopeText = norm(scopes.map((s) => s.innerText || '').join(' '));
  const bodyText = norm(document.body.innerText || '');
  const h1 = document.querySelector('h1');
  const h1Text = h1 ? norm(h1.innerText) : null;
  // embed inventory: players in each slot, plus page-level player scripts (named by video id node-side)
  const embedsOf = (0, eval)(embedSrc);
  const embeds = sections.flatMap((s, i) => embedsOf(sectionEls[i]).map(({ kind, src }) => ({ kind, slot: s.slot, src })))
    .concat(embedsOf(document, { scripts: true }).filter((e) => e.kind === 'script').map(({ kind, src }) => ({ kind, slot: null, src })));
  // The section's own navigation (content-model.md § sectionNav): a visible link list above the content root, outside
  // it and the footer, whose links sit under one section path (two or more segments deep) holding this page — the
  // current section's pages, which the site-wide nav does not carry. A site-wide menu (links across top-level
  // sections) and a breadcrumb (from the home page down) share no such path.
  const sectionNav = (() => {
    const root = bandRoot || sectionEls[0];
    if (!root) return null;
    const top = root.getBoundingClientRect().top;
    const dir = (p) => p.replace(/\.html?$/, '').replace(/\/+$/, '').split('/').filter(Boolean);
    const here = dir(location.pathname);
    const prefix = (a, b) => { let k = 0; while (k < a.length && k < b.length && a[k] === b[k]) k += 1; return k; };
    for (const list of document.querySelectorAll('ul, ol')) {
      if (root.contains(list) || list.closest('footer, [role="contentinfo"]') || !isVisible(list)) continue;
      const r = list.getBoundingClientRect();
      if (r.bottom > top + 1 || r.height < 2) continue;
      const links = [...list.querySelectorAll('a[href]')].filter((a) => isVisible(a) && a.getBoundingClientRect().width >= 2 && norm(a.innerText) && a.origin === location.origin);
      if (links.length < 2) continue;
      const paths = links.map((a) => dir(a.pathname));
      const depth = Math.min(...paths.map((p) => prefix(p, here)));
      if (depth < 2 || paths.filter((p) => prefix(p, here) >= depth).length < links.length) continue;
      return { links: links.map((a) => ({ text: norm(a.innerText), href: a.getAttribute('href'), absHref: a.href, ...(dir(a.pathname).join('/') === here.join('/') ? { current: true } : {}) })) };
    }
    return null;
  })();
  return {
    ...(sectionNav ? { sectionNav } : {}),
    scope: scopeDefs,
    visibleTextNormalized: scopeText,
    coverage: {
      bodyTextLen: bodyText.length,
      scopeTextLen: scopeText.length,
      ratio: bodyText.length ? +(scopeText.length / bodyText.length).toFixed(3) : null,
      h1Text,
      h1InScope: h1Text ? scopeText.includes(h1Text) : null,
    },
    sections,
    embeds,
    bandCheck,
  };
}, { scopeSelList: opts.scope, mainSel: opts.main, imgVisibleSrc: IMG_VISIBLE, contentImagesSrc: CONTENT_IMAGES, plainTabsSrc: PLAIN_TABS, embedSrc: EMBED_SOURCES });

if (model.error) {
  console.error(`[capture-content] ${model.error}`);
  // Scope-discovery hint (F-D): never a bare zero-output error — print the
  // candidate-root ladder so the next --scope attempt is informed, not blind.
  if (model.candidates) {
    console.error(`[capture-content] body text: ${model.bodyTextLen} chars. Candidate content roots (largest-text-child chain from <body>):`);
    for (const c of model.candidates) {
      console.error(`  ${c.sel}  — ${c.textLen} chars (${Math.round((c.ratio || 0) * 100)}% of body)`);
    }
    console.error('[capture-content] run the scope-discovery procedure: reference/content-model.md § Scope discovery.');
    console.error('[capture-content] (a missing obvious root like `main` on a live URL can also mean a degraded/bot-served page — this capture is hardened, but check the exit-3 path and --headed if the site is bot-managed.)');
  }
  await browser.close();
  process.exit(2);
}

if (model.bandCheck) console.log(`[capture-content] note: ${model.bandCheck}`);
delete model.bandCheck;

// embeds: one per identity (a script names a video only by provider id); altFlags: non-descriptive alt text
const embedKeys = new Set();
model.embeds = model.embeds.flatMap((e) => {
  const id = embedIdentity(e.src);
  if (!id || (e.kind === 'script' && id.provider === 'url') || embedKeys.has(id.key)) return [];
  embedKeys.add(id.key);
  return [{ ...e, ...id }];
});
model.altFlags = altFlags(model.sections.flatMap((sec) => sec.images.map((im) => ({ slot: sec.slot, src: im.currentSrc, alt: im.alt }))));
const { captureSmells, slotParts } = await import(pathToFileURL(resolvePath(dirname(fileURLToPath(import.meta.url)), 'stream-render.mjs')).href);
for (const sec of model.sections) {
  const parts = sec.partInfo ? slotParts(sec.partInfo.childOf, sec.partInfo.media) : null;
  delete sec.partInfo;
  if (parts) sec.parts = parts;
}

const shot = `${opts.out.replace(/\/$/, '')}/source-full.png`;
await page.screenshot({ path: shot, fullPage: true });

const out = `${opts.out.replace(/\/$/, '')}/content-model.json`;
writeFileSync(out, JSON.stringify({
  _provenance: {
    writtenBy: 'stardust:reskin/capture-content.mjs',
    capturedAt: new Date().toISOString(),
    url: opts.url,
    viewport: '1440x900',
    scope: opts.scope,
    normalize: { source: normalizeSource, ledger },
    nav: {
      live: isLiveHttpUrl(opts.url),
      waitUntil: isLiveHttpUrl(opts.url) ? opts.waitUntil : 'networkidle',
      headed: opts.headed,
      ...(opts.ua ? { ua: opts.ua } : {}),
      ...(opts.locale ? { locale: opts.locale } : {}),
    },
  },
  metadata,
  ...model,
}, null, 2));

const imgCount = model.sections.reduce((n, s) => n + s.images.length, 0);
console.log(`[capture-content] slots=${model.sections.length} textLen=${model.visibleTextNormalized.length} images=${imgCount}`);
if (model.embeds.length) console.log(`[capture-content] embeds: ${model.embeds.map((e) => `${e.slot ?? 'page'} ${e.key}`).join(', ')}`);
for (const f of model.altFlags) console.log(`[capture-content] alt flag (${f.reason}): ${f.slot} ${JSON.stringify(f.alt)} — ${f.src}`);
console.log(`[capture-content] coverage: scope ${model.coverage.scopeTextLen} / body ${model.coverage.bodyTextLen} chars (ratio ${model.coverage.ratio}) — h1 in scope: ${model.coverage.h1InScope}`);

// Slot-granularity smell (content-model.md § Scope discovery step 3b): a
// whole page collapsing to ~2 slots, or one slot carrying most of the scope
// text, means the scope sits on a page-wide wrapper (CMS parsys), not on
// the real sections. Coverage ratio and h1InScope both pass in that state.
// stream-render's captureSmells drops the known false positives (all-whole
// scopes, a mega-slot that is a repeating card grid) to notes.
const largestSlot = model.sections.reduce((m, s) => Math.max(m, s.visibleText.length), 0);
const largestShare = model.visibleTextNormalized.length ? largestSlot / model.visibleTextNormalized.length : 0;
console.log(`[capture-content] granularity: ${model.sections.length} slots — largest slot carries ${Math.round(largestShare * 100)}% of scope text`);
const smells = captureSmells(model);
for (const w of smells.warnings) console.log(`[capture-content] WARNING: ${w}`);
for (const n of smells.notes) console.log(`[capture-content] note: ${n}`);
const unverified = model.sections.filter((s) => !s.orderedVerified).map((s) => s.slot);
if (unverified.length) {
  console.log(`[capture-content] WARNING: ordered stream did not tile visibleText for ${unverified.join(', ')} — renderers must not trust sep flags on those slots; inspect before rendering.`);
  console.log('[capture-content] sanctioned resolution: drop stream text absent from the slot\'s visibleText and record the drop in the model\'s provenance (content-model.md § The ordered stream — orderedVerified:false fallback).');
}
console.log(`[capture-content] wrote ${out} + ${shot}`);
await browser.close();
