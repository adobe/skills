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
 *   CTAs (text + href + ABSOLUTE href + classes), ordered VISIBLE images
 *   (currentSrc + alt + intrinsic size), form controls (select with ordered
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
import { loadNormalize, IMG_VISIBLE, EMBED_SOURCES, embedIdentity, altFlags } from './source-normalize.mjs';
import { placements } from './placement.mjs';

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
  const opts = { url: null, out: null, scope: 'main', normalize: null, ua: null, waitUntil: 'domcontentloaded', headed: false, locale: null };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--url') opts.url = argv[++i];
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--scope') opts.scope = argv[++i];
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
  console.log('usage: node capture-content.mjs --url <page-url> --out <dir> [--scope sel1,sel2!] [--normalize ledger.mjs]');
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

// Settle (source-coverage S2): content a page renders after first paint (a feed fetched over XHR, a
// listing hydrated by a widget) is content. Capturing before it lands makes the byte gate pass
// against an incomplete reference. Wait until the rendered text stops growing; each growth re-scrolls
// so lazily observed sections get their turn.
const SETTLE_CAP_MS = Number(process.env.CAPTURE_SETTLE_CAP_MS || 15000);
const textLen = () => page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' ').trim().length);
const settle = { firstLen: await textLen(), waitedMs: 0, stable: false };
{
  let last = settle.firstLen; let still = 0; const t0 = Date.now();
  while (Date.now() - t0 < SETTLE_CAP_MS) {
    await page.waitForTimeout(500);
    const now = await textLen();
    if (now === last) { still += 1; if (still >= 3) { settle.stable = true; break; } continue; }
    still = 0; last = now;
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 100)); }
      window.scrollTo(0, 0);
    });
  }
  settle.waitedMs = Date.now() - t0;
  settle.settledLen = last;
  settle.lateChars = Math.max(0, last - settle.firstLen);
}

// Each disclosure's rest state, read before the ledger opens it (an accordion expanded by N3 renders closed
// again only when the source had it closed).
await page.evaluate(() => {
  document.querySelectorAll('[aria-expanded][aria-controls]').forEach((b) => { b.dataset.sdRest = b.getAttribute('aria-expanded') === 'true' ? 'open' : 'closed'; });
  document.querySelectorAll('details').forEach((d) => { d.dataset.sdRest = d.open ? 'open' : 'closed'; });
});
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

const model = await page.evaluate(({ scopeSelList, imgVisibleSrc, embedSrc }) => {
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
  const kindOf = (el) => {
    const t = el.tagName.toLowerCase();
    if (/^h[1-6]$/.test(t)) return 'heading';
    if (t === 'p') return 'paragraph';
    if (t === 'li') return 'listItem';
    if (t === 'a') return 'cta';
    if (t === 'img') return 'image';
    if (t === 'table') return 'table';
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
  const sectionEls = [];
  scopes.forEach((scope, si) => {
    if (scopeDefs[si].whole) { sectionEls.push(scope); return; }
    let root = scope;
    while (contentKids(root).length === 1) [root] = contentKids(root);
    contentKids(root)
      .filter((el) => norm(el.innerText).length > 0 || el.querySelector('img'))
      .forEach((el) => sectionEls.push(el));
  });

  // Disclosures: a toggle (button[aria-expanded][aria-controls], or a <summary>) and the panel it controls.
  const detailsIds = new Map();
  const detailsId = (d) => { if (!detailsIds.has(d)) detailsIds.set(d, `details-${detailsIds.size + 1}`); return detailsIds.get(d); };
  const controlled = new Set(Array.from(document.querySelectorAll('[aria-expanded][aria-controls]'))
    .map((b) => (b.getAttribute('aria-controls') || '').trim().split(/\s+/)[0]).filter((id) => id && document.getElementById(id)));
  const toggleOf = (el) => {
    const b = el.closest('[aria-expanded][aria-controls], summary');
    if (!b) return null;
    if (b.tagName === 'SUMMARY') {
      const d = b.parentElement;
      return d?.tagName === 'DETAILS' ? { id: detailsId(d), open: d.dataset.sdRest === 'open' } : null;
    }
    const id = (b.getAttribute('aria-controls') || '').trim().split(/\s+/)[0];
    return controlled.has(id) ? { id, open: b.dataset.sdRest === 'open' } : null;
  };
  const panelsOf = (el) => {
    const out = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (e.id && controlled.has(e.id)) out.push(e.id);
      else if (e.tagName === 'DETAILS' && !el.closest('summary')?.parentElement?.isSameNode(e)) out.push(detailsId(e));
    }
    return out;
  };
  // An icon-font ligature ("keyboard_arrow_down" drawn as a chevron) is a glyph, not prose.
  const isGlyph = (el, t) => /^[a-z][a-z0-9_]*$/.test(t) && !!el.closest('[aria-hidden="true"]')
    && /icon|symbol/i.test(getComputedStyle(el).fontFamily);
  // Visually hidden (sr-only / skip link): rendered, so in innerText, but painted at ≤ 1px or clipped away.
  const isSrOnly = (el) => {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return (r.width <= 1 && r.height <= 1) || r.bottom + window.scrollY < 0 || r.right + window.scrollX < 0 || /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(cs.clip) || cs.clipPath === 'inset(50%)';
  };
  const discl = (n, el) => {
    const tg = toggleOf(el);
    if (tg) { n.toggle = tg.id; if (tg.open) n.toggleOpen = true; }
    const ps = panelsOf(el); if (ps.length) n.panels = ps;
    return n;
  };
  // An accordion in a slot (content-model.md § Behaviour): two or more disclosure items —
  // <details>/<summary>, or a control naming its panel with aria-controls (not a tab, a popup, or
  // navigation). Its closed panels are page content: open for the slot's capture, restored after.
  const accordionOf = (sec) => {
    const inside = (el, sel) => { const n = el.closest(sel); return n && sec.contains(n); };
    const items = [];
    for (const d of sec.querySelectorAll('details')) {
      const head = d.querySelector(':scope > summary');
      if (head) items.push({ head, panel: d, details: d });
    }
    for (const c of sec.querySelectorAll('[aria-controls]')) {
      if (c.matches('[role="tab"], [aria-haspopup]:not([aria-haspopup="false"])')) continue;
      if (inside(c, 'nav, header, [role="navigation"], [role="menu"], [role="menubar"], [role="tablist"]')) continue;
      const panel = document.getElementById(c.getAttribute('aria-controls'));
      if (!panel || !sec.contains(panel) || panel.contains(c)) continue;
      items.push({ head: c.closest('h1,h2,h3,h4,h5,h6') || c, panel });
    }
    return items.length > 1 ? items : null;
  };
  const openAccordion = (items) => {
    const undo = [];
    for (const { panel, details } of items) {
      if (details) { if (!details.open) { details.open = true; undo.push(() => { details.open = false; }); } continue; }
      const was = { hidden: panel.hidden, style: panel.getAttribute('style') };
      panel.hidden = false;
      const st = getComputedStyle(panel);
      if (st.display === 'none') panel.style.setProperty('display', 'block', 'important');
      if (st.visibility === 'hidden') panel.style.setProperty('visibility', 'visible', 'important');
      undo.push(() => { panel.hidden = was.hidden; if (was.style === null) panel.removeAttribute('style'); else panel.setAttribute('style', was.style); });
    }
    return () => undo.reverse().forEach((f) => f());
  };

  const sections = sectionEls.map((sec, i) => {
    const accordion = accordionOf(sec);
    const closeAccordion = accordion ? openAccordion(accordion) : () => {};
    // querySelectorAll never matches the root element itself — a slot root
    // that IS an h1..h6/p/li/a (an sr-only h2 scoped with "!") must be
    // classified as that kind, not fall through to leftovers.
    const q = (sel) => (sec.matches(sel) ? [sec] : []).concat(Array.from(sec.querySelectorAll(sel)));
    const headings = q('h1,h2,h3,h4,h5,h6')
      .filter(isVisible)
      .map((h) => ({ level: h.tagName.toLowerCase(), text: norm(h.innerText) }))
      .filter((h) => h.text);
    const ctas = q('a')
      .filter(isVisible)
      .map((a) => ({
        text: norm(a.innerText),
        href: a.getAttribute('href') || '',
        absHref: a.href || '',
        classes: (typeof a.className === 'string' ? a.className : ''),
      }))
      .filter((a) => a.text);
    // An icon-only link (a social icon, a logo link) has no text, so ctas drops it; keep it by its accessible name.
    const iconLinks = q('a')
      .filter((a) => isVisible(a) && !norm(a.innerText) && (a.getAttribute('href') || '').trim())
      .map((a) => {
        const named = a.getAttribute('aria-label') || a.getAttribute('title')
          || a.querySelector('img[alt]')?.getAttribute('alt') || a.querySelector('svg title')?.textContent || '';
        let host = '';
        try { host = new URL(a.href).hostname.replace(/^www\./, ''); } catch { /* not a URL */ }
        return { label: norm(named) || host, href: a.getAttribute('href'), absHref: a.href || '' };
      });
    const paragraphs = q('p')
      .filter(isVisible)
      .map((p) => norm(p.innerText))
      .filter(Boolean);
    const listItems = q('li')
      .filter(isVisible)
      .map((li) => norm(li.innerText))
      .filter(Boolean);
    const images = q('img')
      .filter(imgVisible)
      .map((img) => ({
        currentSrc: img.currentSrc || img.src || '',
        alt: img.getAttribute('alt') || '',
        w: img.naturalWidth, h: img.naturalHeight,
      }));
    // Form controls (F-R3) — visibility is tested on the CONTROL, not its
    // options (options compute display:none); input[type=hidden] is excluded
    // by the same predicate.
    const formControls = q('select,input,textarea')
      .filter(isVisible)
      .map(formControlData);
    // Text nodes not inside h*/p/li/a — leftovers (eyebrows, spans, button
    // labels, figcaptions…). These carry real content; never drop them.
    const covered = new Set();
    q('h1,h2,h3,h4,h5,h6,p,li,a').forEach((el) => {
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
    function nodeFor(el, inherited = null) {
      const kind = kindOf(el);
      if (kind === 'image') {
        if (!imgVisible(el)) return null;
        return { kind: 'image', currentSrc: el.currentSrc || el.src || '', alt: el.getAttribute('alt') || '', rw: Math.round(el.getBoundingClientRect().width) };
      }
      if (kind === 'table') {
        if (!isVisible(el)) return null;
        const rows = Array.from(el.rows).filter(isVisible).map((tr) => Array.from(tr.cells).map((c) => {
          const cell = { text: norm(c.innerText) };
          if (c.tagName === 'TH') cell.header = true;
          if (c.colSpan > 1) cell.colspan = c.colSpan;
          const kids = streamOf(c);
          if (kids.length && !(kids.length === 1 && kids[0].kind === 'text' && kids[0].text === cell.text)) { cell.children = kids; assignSeps(cell.text, kids); }
          return cell;
        }));
        return { kind: 'table', text: norm(el.innerText), rows };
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
      // visually hidden (an sr-only heading such as a sidebar's "Section navigation"): carried, never shown
      if (kind !== 'cta' && isSrOnly(el)) n.srOnly = true;
      withClamp(n, clampOf(el) || inherited);
      if (kind === 'heading') n.level = el.tagName.toLowerCase();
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
        if (isSrOnly(el)) n.srOnly = true;
        // Styled as a button whatever its class names (utility-CSS sites): a painted background or a
        // visible border, plus button-sized padding.
        const cs = getComputedStyle(el); const px = (v) => parseFloat(v) || 0;
        const painted = !/^(transparent|rgba\(\d+,\s*\d+,\s*\d+,\s*0\))$/.test(cs.backgroundColor)
          || (cs.borderStyle !== 'none' && px(cs.borderTopWidth) > 0 && px(cs.borderLeftWidth) > 0);
        if (painted && px(cs.paddingLeft) >= 8 && px(cs.paddingRight) >= 8 && px(cs.paddingTop) >= 4) n.buttonLike = true;
      }
      const children = streamOf(el);
      // Pure-text leaves need no children; keep them only when they add
      // structure (nested cta/heading/image, interleaved text runs).
      if (!(children.length === 1 && children[0].kind === 'text' && children[0].text === n.text)
          && children.length) n.children = children;
      if (!n.text && !(n.children && n.children.length)) return null;
      return n;
    }
    function streamOf(rootEl, rootClamp = null) {
      const out = [];
      (function walk(el, clamp) {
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
                ...(isGlyph(el, t) ? { glyph: true } : {}),
                ...(isSrOnly(el) ? { srOnly: true } : {}),
              }, clamp);
              out.push(discl(tn, el)); nodeEl.set(tn, el);
            }
            continue;
          }
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(node.tagName)) continue;
          if (kindOf(node)) {
            const n = nodeFor(node, clamp);
            if (n) { out.push(discl(n, node)); nodeEl.set(n, node); }
            continue;
          }
          walk(node, clampOf(node) || clamp); // transparent wrapper — descend
        }
      })(rootEl, rootClamp);
      return out;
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
    const orderedVerified = assignSeps(visibleText, ordered);
    // Behaviour the source gives this slot (content-model.md § Behaviour): a tray pinned to the
    // viewport's bottom edge, tabs (their labels and each panel's run of top-level stream nodes), an
    // accordion (each item's header and panel runs), a scroll box. The mapping keeps or drops each one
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
    const tabEls = [...(sec.querySelector('[role="tablist"]')?.querySelectorAll('[role="tab"]') || [])];
    if (tabEls.length > 1) {
      const byRef = tabEls.map((t) => document.getElementById(t.getAttribute('aria-controls') || (t.getAttribute('href') || '').replace(/^#/, '')));
      const panels = byRef.every(Boolean) ? byRef : [...sec.querySelectorAll('[role="tabpanel"]')];
      if (panels.length === tabEls.length) {
        const rects = panels.map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
        const list = sec.querySelector('[role="tablist"]');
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
      if (items.length > 1 && apart) behaviour.accordion = { items };
    }
    const box = [sec, ...sec.querySelectorAll('*')].find((e) => {
      const st = getComputedStyle(e);
      return e !== pinned && /^(auto|scroll)$/.test(st.overflowY) && e.clientHeight > 0 && e.scrollHeight > e.clientHeight + 1 && norm(e.innerText).length > 0;
    });
    if (box) behaviour.scroll = { maxHeight: box.clientHeight };
    closeAccordion();
    return {
      slot: `s${String(i + 1).padStart(2, '0')}`,
      rootTag: sec.tagName.toLowerCase(),
      rootClass: (typeof sec.className === 'string' ? sec.className : ''),
      visibleText,
      headings, paragraphs, listItems, ctas, iconLinks, images, formControls, leftovers,
      ordered, orderedVerified,
      ...(Object.keys(behaviour).length ? { behaviour } : {}),
    };
  });

  // Scope-coverage diagnostic (reference/content-model.md § Scope discovery):
  // the whole-body normalized text is the ceiling; the h1 must live in scope.
  const scopeText = norm(scopes.map((s) => s.innerText || '').join(' '));

  // Measured band tone (source-coverage S3): the painted background behind a slot — the opaque
  // background of the largest box inside it (≥ 50% of its area, 3 levels down), else of its nearest
  // painted ancestor. dark = relative luminance < 0.2, tinted = painted but not the page colour.
  const rgba = (c) => { const m = (c || '').match(/[\d.]+/g); return m ? m.map(Number) : null; };
  const opaque = (el) => { const c = rgba(getComputedStyle(el).backgroundColor); return c && (c[3] === undefined || c[3] > 0.5) ? c : null; };
  const lum = ([r, g, b]) => { const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const pageBg = (() => { for (const el of [document.body, document.documentElement]) { const c = opaque(el); if (c) return c; } return [255, 255, 255]; })();
  const selPath = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      const cls = (typeof e.className === 'string' && e.className.trim()) ? `.${e.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
      parts.unshift(e.id ? `${e.tagName.toLowerCase()}#${e.id}` : `${e.tagName.toLowerCase()}${cls}`);
      if (e.id) break;
    }
    return parts.join(' > ');
  };
  const paintedBy = (el) => {
    const r = el.getBoundingClientRect(); const area = r.width * r.height;
    let best = null;
    (function down(e, depth) {
      if (depth > 3) return;
      for (const k of e.children) {
        const kr = k.getBoundingClientRect();
        if (area && kr.width * kr.height >= area * 0.5) { if (opaque(k)) best = k; down(k, depth + 1); }
      }
    }(el, 0));
    if (best) return best;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) if (opaque(e)) return e;
    return null;
  };
  const toneOf = (el) => {
    const painter = paintedBy(el);
    const c = painter ? opaque(painter) : pageBg;
    const same = c.slice(0, 3).every((v, i) => Math.abs(v - pageBg[i]) < 6);
    const tone = lum(c) < 0.2 ? 'dark' : (same ? 'page' : 'tinted');
    return { tone, bg: `rgb(${c.slice(0, 3).map(Math.round).join(', ')})`, ...(painter && tone !== 'page' ? { toneEl: selPath(painter) } : {}) };
  };
  sections.forEach((s, i) => Object.assign(s, toneOf(sectionEls[i])));
  // Placement input (placement.mjs, source-coverage S4): each slot's document box at 1440 and whether it
  // holds the h1. The elements stay on window for the mobile visibility pass.
  const docRect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  sections.forEach((s, i) => { s.rect = docRect(sectionEls[i]); if (sectionEls[i].querySelector('h1') || sectionEls[i].matches('h1')) s.hasH1 = true; });
  window.__stardustSlotEls = sectionEls;

  // Residue inventory (source-coverage S1): every visible, text-bearing region OUTSIDE the scopes —
  // the siblings of each scope's ancestor chain that hold no scope. A sidebar, a breadcrumb, a
  // utility bar: none of it is in the byte-gate reference, so a gate can only see its loss here.
  const inScope = (e) => scopes.some((s) => s === e || s.contains(e) || e.contains(s));
  const residueEls = new Set();
  scopes.forEach((s) => {
    for (let e = s; e && e !== document.body; e = e.parentElement) {
      for (const sib of (e.parentElement ? e.parentElement.children : [])) {
        if (sib !== e && !inScope(sib) && !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(sib.tagName)) residueEls.add(sib);
      }
    }
  });
  const regionKind = (el) => {
    const is = (sel) => el.matches(sel) || !!el.closest(sel);
    if (is('header, footer, [role="banner"], [role="contentinfo"]')) return 'chrome';
    const label = `${el.getAttribute('aria-label') || ''} ${typeof el.className === 'string' ? el.className : ''} ${el.id}`.toLowerCase();
    if (/breadcrumb/.test(label) || el.querySelector('[aria-label*="readcrumb" i], [class*="breadcrumb" i]')) return 'breadcrumb';
    if (is('aside, [role="complementary"]') || /sidebar|side-nav|sidenav|subnav|local-nav|in-page/.test(label) || el.querySelector('aside, [role="complementary"]')) return 'aside';
    if (is('nav, [role="navigation"]') || el.querySelector('nav, [role="navigation"]')) return 'nav';
    return 'other';
  };
  // One line per rendered text node (a breadcrumb's inline items are separate lines, not one run).
  const textLines = (el) => {
    const out = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && out.length < 60; n = walker.nextNode()) {
      const t = norm(n.nodeValue);
      const host = n.parentElement;
      if (t.length < 2 || !host || !host.getClientRects().length) continue;
      if (getComputedStyle(host).visibility === 'hidden') continue;
      if (out[out.length - 1] !== t) out.push(t);
    }
    return out;
  };
  const residueKept = [...residueEls]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; })
    .filter((el) => norm(el.innerText).length > 0)
    .sort((a, b) => (a.getBoundingClientRect().y - b.getBoundingClientRect().y) || (a.getBoundingClientRect().x - b.getBoundingClientRect().x));
  window.__stardustResidueEls = residueKept;
  const residue = residueKept
    .map((el) => {
      const text = norm(el.innerText);
      const r = el.getBoundingClientRect();
      return {
        sel: selPath(el),
        kind: regionKind(el),
        textLen: text.length,
        lines: textLines(el),
        rect: { x: Math.round(r.x), y: Math.round(r.y + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) },
      };
    });
  const bodyText = norm(document.body.innerText || '');
  const h1 = document.querySelector('h1');
  const h1Text = h1 ? norm(h1.innerText) : null;
  // embed inventory: players in each slot, plus page-level player scripts (named by video id node-side)
  const embedsOf = (0, eval)(embedSrc);
  const embeds = sections.flatMap((s, i) => embedsOf(sectionEls[i]).map(({ kind, src }) => ({ kind, slot: s.slot, src })))
    .concat(embedsOf(document, { scripts: true }).filter((e) => e.kind === 'script').map(({ kind, src }) => ({ kind, slot: null, src })));
  return {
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
    residue,
    embeds,
  };
}, { scopeSelList: opts.scope, imgVisibleSrc: IMG_VISIBLE, embedSrc: EMBED_SOURCES });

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

// Placement (placement.mjs): classify every slot and residue region against the content column at 1440,
// then record which ones the source hides on a phone (a desktop-only sidebar). Shown at 390 = rendered with
// a box; the 1440 viewport is restored before the screenshot.
{
  const items = [
    ...model.sections.map((s) => ({ rect: s.rect, hasH1: !!s.hasH1, textLen: (s.visibleText || '').length, kind: s.rootTag === 'nav' && /breadcrumb/i.test(s.rootClass || '') ? 'breadcrumb' : 'slot' })),
    ...model.residue.map((r) => ({ rect: r.rect, textLen: r.textLen, kind: r.kind })),
  ];
  const placed = placements(items);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  const shown = await page.evaluate(() => {
    const vis = (el) => { if (!el?.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    return { slots: (window.__stardustSlotEls || []).map(vis), residue: (window.__stardustResidueEls || []).map(vis) };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);
  const n = model.sections.length;
  model.sections.forEach((s, i) => { s.placement = { region: placed[i].region, ...(shown.slots[i] === false ? { hiddenMobile: true } : {}) }; delete s.hasH1; });
  model.residue.forEach((r, i) => { r.placement = { region: placed[n + i].region, ...(shown.residue[i] === false ? { hiddenMobile: true } : {}) }; });
}
// embeds: one per identity (a script names a video only by provider id); altFlags: non-descriptive alt text
const embedKeys = new Set();
model.embeds = model.embeds.flatMap((e) => {
  const id = embedIdentity(e.src);
  if (!id || (e.kind === 'script' && id.provider === 'url') || embedKeys.has(id.key)) return [];
  embedKeys.add(id.key);
  return [{ ...e, ...id }];
});
model.altFlags = altFlags(model.sections.flatMap((sec) => sec.images.map((im) => ({ slot: sec.slot, src: im.currentSrc, alt: im.alt }))));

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
    settle,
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
const { captureSmells } = await import(pathToFileURL(resolvePath(dirname(fileURLToPath(import.meta.url)), 'stream-render.mjs')).href);
const smells = captureSmells(model);
for (const w of smells.warnings) console.log(`[capture-content] WARNING: ${w}`);
for (const n of smells.notes) console.log(`[capture-content] note: ${n}`);
const unverified = model.sections.filter((s) => !s.orderedVerified).map((s) => s.slot);
if (unverified.length) {
  console.log(`[capture-content] WARNING: ordered stream did not tile visibleText for ${unverified.join(', ')} — renderers must not trust sep flags on those slots; inspect before rendering.`);
  console.log('[capture-content] sanctioned resolution: drop stream text absent from the slot\'s visibleText and record the drop in the model\'s provenance (content-model.md § The ordered stream — orderedVerified:false fallback).');
}
// Source-coverage evidence (reference/gates.md § (a′)): what the reference did NOT take in.
console.log(`[capture-content] settle: ${settle.stable ? 'stable' : 'NOT stable'} after ${settle.waitedMs}ms — ${settle.lateChars} chars rendered after the fixed waits${settle.lateChars ? ' (captured)' : ''}`);
if (!settle.stable) console.log(`[capture-content] WARNING: page text still growing at the ${SETTLE_CAP_MS}ms settle cap — a feed or widget may be incomplete in the reference; re-capture or raise CAPTURE_SETTLE_CAP_MS.`);
const tones = model.sections.filter((s) => s.tone !== 'page').map((s) => `${s.slot}:${s.tone}`);
console.log(`[capture-content] tones: ${tones.length ? tones.join(' ') : 'all slots on the page colour'}`);
{
  const rails = [...model.sections.map((s) => ({ id: s.slot, p: s.placement, w: s.rect?.w })), ...model.residue.map((r) => ({ id: `residue ${r.sel}`, p: r.placement, w: r.rect?.w }))]
    .filter((x) => x.p && /^rail/.test(x.p.region));
  if (rails.length) console.log(`[capture-content] placement: ${rails.map((x) => `${x.id} ${x.p.region} (${x.w}px${x.p.hiddenMobile ? ', hidden on mobile' : ''})`).join(' · ')} — a rail renders beside the content, never stacked after it: set mapping.json "rail" (reference/mapping-json.md § rail)`);
}
for (const r of model.residue.filter((x) => x.kind !== 'chrome')) {
  console.log(`[capture-content] residue (${r.kind}) ${r.sel} — ${r.textLen} chars outside the scope: "${r.lines.slice(0, 4).join(' | ').slice(0, 100)}"`);
}
if (model.residue.some((x) => x.kind !== 'chrome')) console.log('[capture-content] each residue region is carried to the target or declared dropped — source-coverage.mjs gates it (gates.md § (a′)).');
console.log(`[capture-content] wrote ${out} + ${shot}`);
await browser.close();
