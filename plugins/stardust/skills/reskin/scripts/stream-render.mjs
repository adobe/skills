#!/usr/bin/env node
/**
 * skills/reskin/scripts/stream-render.mjs — the generic Phase 4 renderer: any captured content model ×
 * any donor token sheet (Figma or URL donor) × one per-site mapping.json → a reskinned page.
 *
 * Every visible string, href and image URL is interpolated from content-model.json (never retyped);
 * every surface value is a CSS custom property generated from donor-tokens.json (each string leaf,
 * path-named: type.display.fontWeight → --type-display-font-weight; a missing token falls back to a
 * neutral default). Output follows the renderer contract the gates and the canon bridge read:
 * .site-header / .site-main / .site-footer (data-canon="header|footer", data-template on main), one
 * <section data-slot="sNN" [data-module]> per content-model slot with its stream in [data-slot-body],
 * page resets in :where() so a lifted canon never outranks block CSS, the primary button `.btn` inside
 * main (2nd+ button of a slot: `.btn btn-secondary`), heading alignment from type.display.textAlign
 * (default left). An unknown stream node kind throws — extend the renderer, never drop content.
 *
 * Images are hot-linked to the source by default (the gates compare host+path). --localize-images
 * downloads each one to <dir>/prototypes/assets/img/<host>/<path> (the migrate bundler's root; a query
 * becomes a short hash on the file name so image-proxy URLs stay distinct), copies it beside the page as
 * <out dir>/assets/img/<host>/<path> and writes src="assets/img/<host>/<path>": the one ref form both a
 * browser opening the page (the local gates) and migrate's bundler with its default --proto-dir resolve
 * (its `assets/` prefix → <proto-dir>/assets/img/…), since the page and the proto dir sit at different
 * depths. It keeps data-source-src="<original>" — dom-equality and slot-coverage match on it, so the gates
 * hold on a localized page. A failed download (or two URLs landing on one local file) keeps the remote
 * src and is listed.
 *
 * mapping.json (the only per-site input; schema and defaults: reference/mapping-json.md):
 *   { "chrome": { "model": "<dir holding a content-model.json>", "header": ["s01"], "footer": ["s03"], "footerTone": "dark|light|accent",
 *       "navAlign": "start|center|end" },
 *     "blocks": { "M2": "<eds block name>" },   (optional; read by --deploy-map only, default the module's
 *                                                donor-modules.md EDS block (deploy Step 2), else the id lower-cased)
 *     "pages": { "<slug>": { "template": "<archetype slug>",
 *       "slots": { "s01": { "module": "M2", "layout": "stack|grid-2|media-band|overlay|split|cards|tiles (space-separated)",
 *         "width": "narrow|wide", "tone": "dark|light|accent", "columns": 3,
 *         "heading": "display|h2|h3|h4", "inset": "80px", "split": "531px 1fr" } } } } }
 *   chrome.navAlign: where a branded header row (logo + menu list) puts its menu between the logo and the
 *   actions; an override of the donor's layout.navAlign (a Figma donor's curate measures it), default end.
 *   layout stack: the stream in order; grid-2: form fields two-up; media-band: the slot's first image as a
 *   cover backdrop behind a panel; overlay (with media-band): palette.overlay as a scrim over the whole
 *   image and the text on it in palette.darkBandFg, no panel box (required when the capture's image backdrop is bare); a band
 *   image the capture marks bleed false sits inside the panel at its captured height; the capture's place puts the text
 *   where the source does (x start|center|end, y top|middle|bottom; a panel backdrop keeps its width share), and a donor
 *   with no palette.overlay paints the darkBandBg scrim only where the capture's scrim is true (or absent); cards overlay:
 *   each card whose image the capture marks backdrop takes it as the card's cover, text over it per place; split: the first image beside the text, top-aligned, a closing
 *   button level with the image bottom, the image first on mobile; cards: the stream's repeating
 *   run (findRepeat — same node-kind sequence back to back, e.g. image+h3+p per team member) as a grid of
 *   cards, `columns` wide (default 3 for one card or a count that divides by 3, else 2), intro above and tail below;
 *   tiles: the capture's tiles (components side by side) in their source rows, each at its width share of a
 *   12-column grid, a tile whose image the capture marks backdrop as a cover with its text over it; one column on mobile.
 *   tone paints the panel from palette.darkBandBg/Fg, lightBandBg or accent. Content-driven, never per
 *   site: 3+ consecutive images render as one logo row; h2–h4 take type.h2–h4 sizes when the donor has
 *   them; a slot's leading heading in the h2 role (an h2 with no heading option, or heading: h2) sits on an
 *   accent label when the donor has radii.label; a label's required marker takes type.required's weight when the
 *   donor has that role (else the label's). heading picks the
 *   type role of the slot's .heading (default display) when the frame sets the title smaller; inset
 *   replaces the centred container with a full-width one and that side gutter (a frame padded from the
 *   viewport edge, not centred); split sets the split layout's two column tracks (px | fr | %) where the
 *   frame's text column is not half the row. Card titles take type.h3 whatever their level (the
 *   source keeps its h2/h3; the donor's card title is one role). The style opens with the token-contract :root block (render/root-tokens,
 *   M2b D10) that figma-gate's ramp asserts, then the flattened donor variables. --max-width is the
 *   content width (the container pads outside it, as a Figma container does); grid-2, split and cards
 *   share layout.columnGap (default 40px). Stream nodes the source clamps (capture's lineClamp/clampGroup)
 *   render in one `.clamp` box per group with the source's line count; the `.clamp` rule is emitted only then.
 *
 * Usage:
 *   node stream-render.mjs <slug> [--dir stardust] [--mapping <dir>/reskin/mapping.json]
 *     [--model-dir <dir>/reskin/content-model] [--out <dir>/reskin/pages/<slug>.html] [--localize-images]
 *     [--register [--type <archetype type>]]
 *     --register (flow "reskin" only; any other flow is exit 2 before rendering) records the page in
 *     <dir>/state.json through skills/stardust/scripts/state.mjs (history + _provenance writtenBy
 *     stardust:reskin): prototypePath = --out relative to the project root (the parent of --dir), so
 *     reskin-ledger, canon-from-reskin, preflight and migrate find it; an extracted/directed page advances
 *     to prototyped — a sibling of a type with an approved/migrated archetype only to directed, the status
 *     migrate renders at the sibling tier; a page at prototyped or later keeps its status. A slug not in
 *     state.json is rendered and noted, not registered. --type <t> (with --register only) also writes the
 *     page's `type` — the page type its archetype is gated for, which reskin-preflight's archetypes check,
 *     the sibling role and migrate's sibling tier read; set before the sibling role is decided. An
 *     approved/migrated page whose type differs is refused (exit 2, before rendering).
 *   node stream-render.mjs --check [<slug>…] [--dir stardust] [--mapping <f>] [--model-dir <d>]
 *     validates mapping.json (reference/mapping-json.md): unknown keys, values outside the enums above,
 *     slot ids the page's content model lacks, requested slugs without a pages entry — one problem per
 *     line on stdout, nothing rendered or written; exit 0 valid, 1 problems, 2 setup error. Warnings
 *     (mappingWarnings: a card the slot does not lay out as cards) go to stderr and never fail it.
 *   node stream-render.mjs <slug> --deploy-map [--dir stardust] [--mapping <f>] [--model-dir <d>]
 *     prints deploy's block-roundtrip arguments for the page (the deployed leg, reference/deployed-leg.md):
 *     `--map '<block>=section[data-slot="sNN"],…'`, one per block, instances in page order. The block is
 *     mapping.json blocks.<module id> when set, else the module's EDS block in donor-modules.md (deploy
 *     Step 2, figma/eds-map.mjs), else the module id lower-cased; slots with no module, and slots whose
 *     module is default content, are listed on stderr. Nothing rendered or written.
 *   A render or --deploy-map whose page --check fails is refused: its problems on stderr, exit 1, nothing
 *   printed or written; other pages' problems do not block it.
 *
 * Reads:  <dir>/reskin/content-model/<slug>/content-model.json, <dir>/reskin/donor-tokens.json,
 *         the mapping, the chrome model when mapped.
 *         <dir>/reskin/figma-type/<slug>.css when present (figma-gate.mjs type-css): the page's last
 *         <style data-figma-type>.
 * Writes: --out (parent dirs created); with --localize-images also <dir>/prototypes/assets/img/** and
 *         <out dir>/assets/img/**;
 *         with --register <dir>/state.json.
 * Exit:   0 rendered, 1 render error (unknown node kind, label round-trip) or a --check problem for the
 *         page, 2 setup error.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rootTokens } from './render/root-tokens.mjs';
import { RULES, assetKey } from './parity/layout.mjs';
import { normText, slotHints } from './parity/hints.mjs';
import { donorModulesEds } from './figma/eds-map.mjs';
import { injectTypeCss, typeCssPath } from './figma-gate/type-css.mjs';

const HELP = `usage: node stream-render.mjs <slug> [--dir stardust] [--mapping <file>] [--model-dir <d>] [--spec-dir <d>] [--out <file>]
         [--localize-images] [--register [--type <t>]]
       node stream-render.mjs --check [<slug>…] [--dir stardust] [--mapping <file>] [--model-dir <d>]
       node stream-render.mjs <slug> --deploy-map [--dir stardust] [--mapping <file>] [--model-dir <d>]

Render one page from <dir>/reskin/content-model/<slug>/content-model.json with the donor tokens in
<dir>/reskin/donor-tokens.json and the slot mapping in <dir>/reskin/mapping.json.
  --dir <d>            stardust state dir (default stardust)
  --mapping <file>     mapping.json (default <dir>/reskin/mapping.json; schema: reference/mapping-json.md)
  --model-dir <d>      content models (default <dir>/reskin/content-model)
  --spec-dir <d>       source measurements (default <dir>/reskin/spec; parity-gate --capture-only writes them)
  --out <file>         output HTML (default <dir>/reskin/pages/<slug>.html); --register hands it to
                       the ledger, the canon bridge and migrate
  --localize-images    download images to <dir>/prototypes/assets/img/ (migrate's root), copy them to
                       <out dir>/assets/img/, src="assets/img/…", keep data-source-src
  --register           record the page in <dir>/state.json through state.mjs (flow "reskin" only, else
                       exit 2 before rendering): prototypePath = --out relative to the project root;
                       extracted/directed → prototyped, or → directed for a sibling of a type that has
                       an approved archetype (migrate's sibling tier); later statuses keep their status
  --type <t>           with --register: also set the page's type in state.json (the page type = its
                       archetype's type, which preflight and migrate's sibling tier group by); refused
                       (exit 2) on an approved/migrated page of another type
  --deploy-map         print block-roundtrip's --map arguments for <slug>: one block per EDS block of the
                       mapped modules (mapping.json blocks.<module>, else the module's EDS block in
                       <dir>/reskin/donor-modules.md — deploy Step 2 — else the module id lower-cased), its
                       section[data-slot] instances in page order; a module that is default content gets no
                       block (listed on stderr); nothing rendered or written; refused (exit 1) when --check
                       fails for <slug>
  --check              validate mapping.json only (unknown keys, bad values, slots missing from the
                       content model, requested <slug>s without a page entry): one problem per line on
                       stdout; warnings (a card not laid out as cards) on stderr, never failing; renders
                       and writes nothing. Exit 0 valid, 1 problems, 2 setup error.
Exit 0 rendered, 1 render error or a --check problem for <slug> (on stderr; nothing written), 2 setup error.`;

class SetupError extends Error {}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
// An in-page link (#…) stays on the page: its absHref would point back at the source.
const url = (n) => esc(/^#/.test(n.href || '') ? n.href : n.absHref || n.href);
const SKIP = new Set(['donor', 'curatedFrom', 'note', 'nodeRefs', 'coverage', 'motifs', '_provenance', 'familyNote']);
// Captured images at most this wide on the source (icons) keep that width; a card stretches anything larger.
const ICON_MAX = 160;
const SMALL_IMG_MAX = 480;
const GAP_ABOVE_MIN = 64;

// DA→EDS drops every authored id and gives each heading of <main> one made from its text (github-slugger: lower
// case, punctuation and symbols dropped, each space a hyphen, a repeat suffixed -1, -2). So an in-page href is
// pointed at the heading its target sits in: the target itself, else the heading before it, else the next one; that
// heading takes the same id here. A target with no heading on the page keeps its href, for the deployed gate.
const slugOf = (html) => unesc(html).trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
const TOKEN = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>|<[a-z][\w-]*\b[^>]*?\sid="([^"]*)"[^>]*>/gi;
function edsAnchors(main) {
  const targets = new Set([...main.matchAll(/\shref="#([^"]+)"/g)].map((m) => m[1]).filter((t) => t !== 'top'));
  if (!targets.size) return main;
  const seen = new Map(); const heads = []; const at = new Map(); const pending = [];
  for (const m of main.matchAll(TOKEN)) {
    if (m[1]) {
      const base = slugOf(m[3]); let s = base;
      if (base) { while (seen.has(s)) { seen.set(base, seen.get(base) + 1); s = `${base}-${seen.get(base)}`; } seen.set(s, 0); }
      const h = heads.push(s) - 1;
      for (const id of [...m[0].matchAll(/\sid="([^"]*)"/g)].map((x) => x[1])) if (targets.has(id)) at.set(id, h);
      if (s) pending.splice(0).forEach((id) => at.set(id, h));
    } else if (targets.has(m[4]) && !at.has(m[4])) {
      const prev = heads.findLastIndex(Boolean);
      if (prev >= 0) at.set(m[4], prev); else pending.push(m[4]);
    }
  }
  const used = new Set([...at.values()].filter((h) => heads[h]));
  // A heading id the markup itself references (a tray toggle's aria-labelledby) follows the heading to its new id.
  const renamed = new Map();
  let h = -1;
  return main.replace(TOKEN, (all, lv, attrs, inner) => {
    if (!lv || !used.has(++h)) return all;
    const old = attrs.match(/\sid="([^"]*)"/)?.[1];
    if (old && old !== heads[h]) renamed.set(old, heads[h]);
    return `<h${lv} id="${esc(heads[h])}"${attrs.replace(/\sid="[^"]*"/, '')}>${inner}</h${lv}>`;
  }).replace(/\shref="#([^"]+)"/g, (all, t) => (at.has(t) && heads[at.get(t)] ? ` href="#${esc(heads[at.get(t)])}"` : all))
    .replace(/\saria-labelledby="([^"]+)"/g, (all, ref) => (renamed.has(ref) ? ` aria-labelledby="${esc(renamed.get(ref))}"` : all));
}

// Every string leaf of the donor sheet becomes a path-named CSS custom property (type.display.fontWeight →
// --type-display-font-weight). Pure; exported for tests.
export function tokenVars(tokens) {
  const vars = [];
  (function walk(o, path) {
    for (const [k, val] of Object.entries(o || {})) {
      if (SKIP.has(k)) continue;
      const p = [...path, k];
      if (val && typeof val === 'object' && !Array.isArray(val)) walk(val, p);
      else if (typeof val === 'string') vars.push([`--${p.join('-').replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}`, val]);
    }
  })(tokens, []);
  return vars;
}

// Custom properties the renderer sets in markup (a style attribute on the element its rule styles), not in
// :root — canon.css reads them without defining them. reskin-preflight's canon-tokens check skips them.
export const MARKUP_VARS = ['--band-inset', '--split-columns', '--cards-columns', '--tray-height', '--scroll-max', '--tab-columns', '--tile-span', '--tile-span-sm', '--band-min-h', '--band-min-h-sm', '--media-share', '--media-gap', '--icon-links', '--gap-above', '--media-grid', '--media-grid-sm', '--src-pt', '--src-pb', '--src-pt-sm', '--src-pb-sm', '--src-cols', '--src-gap', '--src-at', '--src-measure', '--src-fs', '--src-fs-sm'];

// Which top-level stream nodes render as a `.btn` (the donor primary/secondary button): a cta whose classes
// say button or that capture saw styled as one (buttonLike), a submit/button form control, a bare text run
// inside a <button>. Exported so donor-probe can tell "this page has no button" from "the renderer broke
// the .btn convention".
export const isButtonish = (n) => n?.kind === 'cta' && (!!n.buttonLike || /\b(btn|button)\b/i.test(n.classes || ''));
export const rendersButton = (n) => isButtonish(n)
  || (n?.kind === 'formControl' && /submit|button/.test(n.inputType || ''))
  || (n?.kind === 'text' && (n.parentTag === 'button' || !!n.inButton));
export const modelHasButton = (model) => (model?.sections || []).some((s) => (s.ordered || []).some(rendersButton));

// The page's section navigation row (content-model.md § sectionNav) for the header: '' when the capture has none.
// The current link carries aria-current="page". Pure; exported.
export function sectionNavHtml(nav) {
  const links = (nav?.links || []).filter((l) => l && String(l.text || '').trim() && (l.absHref || l.href));
  if (!links.length) return '';
  return `<div class="section-nav-row"><div class="container"><div class="section-nav" role="navigation" aria-label="Section">${links.map((l) => `<a href="${url(l)}"${l.current ? ' aria-current="page"' : ''}>${esc(String(l.text).trim())}</a>`).join('')}</div></div></div>`;
}
// The EDS side of a page's section navigation (render.md § Section navigation): the nav document every page of the
// section names in its `nav` metadata — the site /nav plus this row — at the section path the links share
// (`/our-therapy-areas/oncology/nav`). null when the capture has none or the links share no path. Pure; exported.
export function sectionNavDoc(nav) {
  const paths = (nav?.links || []).map((l) => { try { return new URL(l.absHref || l.href, 'https://x.invalid').pathname.replace(/\.html$/, '').split('/').filter(Boolean); } catch { return null; } }).filter(Boolean);
  if (!paths.length) return null;
  let common = paths[0];
  for (const p of paths.slice(1)) { let k = 0; while (k < common.length && k < p.length && common[k] === p[k]) k += 1; common = common.slice(0, k); }
  if (!common.length) return null;
  const section = `/${common.join('/')}`;
  return { path: `${section}/nav`, metadata: { nav: `${section}/nav` }, links: nav.links.map((l) => ({ text: String(l.text || '').trim(), href: l.href, absHref: l.absHref, ...(l.current ? { current: true } : {}) })) };
}

// A stream control (a cta with control: true: an href="#" or role=button anchor, content-model.md § ctas) that no kept
// dialog opens renders as its text, never as a link to "#". `claimed` holds the kept dialogs' triggers (dialogFor);
// a node left as it was keeps its identity, so those triggers and every index still hold. Pure; exported.
export function unclaimedControls(ordered, claimed = new Map()) {
  const walk = (n) => {
    if (!n || typeof n !== 'object') return n;
    if (n.kind === 'cta' && n.control === true && !claimed.has(n)) {
      const { href, absHref, control, buttonLike, classes, ...rest } = n;
      return { ...rest, kind: 'text', ...(n.children ? { children: n.children.map(walk) } : {}) };
    }
    if (!Array.isArray(n.children)) return n;
    const kids = n.children.map(walk);
    return kids.every((c, k) => c === n.children[k]) ? n : { ...n, children: kids };
  };
  const out = (ordered || []).map(walk);
  return out.every((c, k) => c === ordered[k]) ? ordered : out;
}

// A slot's parts (content-model.md § parts): childOf is, per top-level stream node, the index of the slot component
// holding it (-1: none; it joins the node before it); media, per image beside its text, the [first, last] components
// from the image to that text. Overlapping spans merge. Each run of nodes in one span is a media part, every other run
// a flow part: [{ kind, range: [start, end) }]. Null unless there is at least one of each. Pure; exported.
// A slot's tiles (capture tiles: [{ range, row, width }]) as 12-column grid spans: per row, each tile's width share of
// the row, largest remainder first, so every row fills 12 columns. Pure; exported.
export function tileSpans(tiles) {
  const spans = tiles.map(() => 1);
  for (const row of new Set(tiles.map((t) => t.row))) {
    const at = tiles.map((t, k) => (t.row === row ? k : -1)).filter((k) => k >= 0);
    const sum = at.reduce((a, k) => a + Math.max(tiles[k].width, 0.01), 0);
    const raw = at.map((k) => (Math.max(tiles[k].width, 0.01) / sum) * 12);
    const fl = raw.map((r) => Math.max(1, Math.floor(r)));
    let left = 12 - fl.reduce((a, b) => a + b, 0);
    for (const j of raw.map((r, j) => j).sort((a, b) => (raw[b] - Math.floor(raw[b])) - (raw[a] - Math.floor(raw[a])))) if (left > 0) { fl[j]++; left--; }
    at.forEach((k, j) => { spans[k] = fl[j]; });
  }
  return spans;
}
// A tiles capture fit to render: ranges in order, each non-empty and inside the stream.
export const tilesOk = (tiles, n) => Array.isArray(tiles) && tiles.length > 1
  && tiles.every((t, k) => Array.isArray(t.range) && t.range[0] < t.range[1] && t.range[1] <= n && (k === 0 || tiles[k - 1].range[1] <= t.range[0]));

// A slot's layout when the mapping names none: the source's side-by-side components (capture tiles), else its image
// beside its text (the first media part's image has a side), else a stack. The mapping always wins.
export const defaultLayout = (s) => {
  if (tilesOk(s?.tiles, s?.ordered?.length || 0)) return 'tiles';
  const pair = (s?.parts || []).find((p) => p.kind === 'media')?.range;
  return pair && s.ordered.slice(...pair).find((n) => n.kind === 'image')?.side ? 'split' : 'stack';
};

export function slotParts(childOf, media) {
  const spans = [];
  for (const [a, b] of [...media].filter(([x, y]) => x >= 0 && y >= x).sort((p, q) => p[0] - q[0])) {
    const last = spans.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else spans.push([a, b]);
  }
  const parts = [];
  let prev = 'flow';
  childOf.forEach((c, k) => {
    const g = c < 0 ? -1 : spans.findIndex(([a, b]) => c >= a && c <= b);
    const id = c < 0 ? prev : g < 0 ? 'flow' : `media${g}`;
    prev = id;
    if (parts.at(-1)?.id === id) parts.at(-1).range[1] = k + 1; else parts.push({ id, range: [k, k + 1] });
  });
  const kinds = new Set(parts.map((p) => (p.id === 'flow' ? 'flow' : 'media')));
  return kinds.size === 2 ? parts.map(({ id, range }) => ({ kind: id === 'flow' ? 'flow' : 'media', range })) : null;
}

// The repeating run of a slot's ordered stream — the items of a card grid, team, process list. A node's
// signature is its kind (+ heading level, + parent class for bare text); the run is the start/period whose
// signature sequence repeats back to back, covering the most nodes (ties: the later start, then the smaller period).
// Nodes before it are the intro, nodes after it the tail. Null when nothing repeats twice. Pure; exported.
export function findRepeat(ordered, { maxStart = 6, maxPeriod = 12 } = {}) {
  const sig = ordered.map((n) => [n.kind, n.level || '', n.kind === 'text' ? n.parentClass || n.parentTag || '' : ''].join(':'));
  let best = null;
  for (let start = 0; start <= Math.min(maxStart, sig.length - 2); start++) {
    // An li card (ul > li, each holding its own image or heading) is one item on its own: period 1.
    const liCard = isLiCard(ordered[start]) || isLinkCard(ordered[start]);
    for (let period = liCard ? 1 : 2; period <= maxPeriod && start + 2 * period <= sig.length; period++) {
      let count = 1;
      while (start + (count + 1) * period <= sig.length
        && sig.slice(start, start + period).every((s, j) => s === sig[start + count * period + j])) count++;
      if (count < 2) continue;
      // A run of list items that are not cards (bare text, a link, emphasis) is one list; an li card repeats.
      if (ordered.slice(start, start + period).every((n) => n.kind === 'listItem' && !isLiCard(n))) continue;
      const covered = count * period;
      // Tie on coverage: the run that ends nearer the stream's end (a shifted run drags an intro node into
      // item 1 and leaves the last item's tail outside), then the smaller period.
      const better = !best || covered > best.covered
        || (covered === best.covered && (start > best.start || (start === best.start && period < best.period)));
      if (better) best = { start, period, count, covered };
    }
  }
  const anchored = anchorRun(ordered, { maxStart });
  // On a coverage tie the anchored run wins when it finds more items: the fixed period then spans several.
  if (anchored && (!best || anchored.covered > best.covered || (anchored.covered === best.covered && anchored.count > best.count))) return anchored;
  return best && withBounds({ start: best.start, period: best.period, count: best.count });
}
// An li holding card structure, an image or a heading at any depth; a link or emphasis alone is a list item.
const isLiCard = (n) => n.kind === 'listItem' && (function has(c) { return (c.children || []).some((k) => k.kind === 'image' || k.kind === 'heading' || has(k)); }(n));
// A link card: one link holding a photo (source ≥ iconShrinkPx[0] wide) and its title text — a card on its own.
const isLinkCard = (n) => n?.kind === 'cta' && !!String(n.text || '').trim()
  && (n.children || []).some((c) => c.kind === 'image' && c.rw >= RULES.iconShrinkPx[0]) && (n.children || []).some((c) => c.kind !== 'image');
// An icon link: one link holding an icon (source < iconShrinkPx[0] wide) and its label.
const isIconLink = (n) => n?.kind === 'cta' && !!String(n.text || '').trim()
  && (n.children || []).some((c) => c.kind === 'image' && c.rw > 0 && c.rw < RULES.iconShrinkPx[0]) && (n.children || []).some((c) => c.kind !== 'image');
// bounds: each item's start index in the stream, then the run's end (item k is bounds[k]..bounds[k + 1]).
const withBounds = (r) => ({ ...r, bounds: Array.from({ length: r.count + 1 }, (_, k) => r.start + k * r.period) });
// A listing whose items share an opening (image + heading, or a heading of one level) but differ in how many
// paragraphs follow: each item runs from one opening to the next. The last item keeps only the body kinds the
// others carry, up to the longest item's length, so a trailing stray node stays in the tail. Three or more items.
function anchorRun(ordered, { maxStart = 6 } = {}) {
  const sig = ordered.map((n) => `${n.kind}:${n.level || ''}`);
  let best = null;
  for (let start = 0; start <= Math.min(maxStart, sig.length - 6); start++) {
    for (const plen of [2, 1]) {
      const head = sig.slice(start, start + plen);
      if (plen === 1 && !/^(heading|image):/.test(head[0])) continue;
      if (plen === 2 && !/^(image|heading):/.test(head[0])) continue;
      const at = (i) => head.every((h, j) => sig[i + j] === h);
      const starts = [];
      for (let i = start; i < sig.length; i++) if (at(i)) starts.push(i);
      if (starts.length < 3) continue;
      const bodies = new Set();
      for (let k = 0; k + 1 < starts.length; k++) sig.slice(starts[k] + plen, starts[k + 1]).forEach((x) => bodies.add(x));
      // A background-image anchor (a tile opening each item) may carry one title heading per item; others none.
      const headsIn = (k) => sig.slice(starts[k] + plen, starts[k + 1]).filter((x) => /^heading:/.test(x)).length;
      const tile = plen === 1 && head[0] === 'image:';
      // An image + title opening keeps a lower sub-heading (an accordion's head) inside its item.
      const rank = (x) => Number(x.split(':h')[1]) || 0;
      const sub = (x) => plen === 2 && /^heading:h\d/.test(head[1]) && rank(x) > rank(head[1]);
      if ([...bodies].some((x) => x === head[0] || (/^heading:/.test(x) && !tile && !sub(x)))) continue;
      if (tile && (starts.some((i) => !ordered[i].background) || starts.slice(0, -1).some((_, k) => headsIn(k) > 1))) continue;
      const maxLen = Math.max(...starts.slice(1).map((x, k) => x - starts[k]));
      let end = starts[starts.length - 1] + plen;
      while (end < sig.length && bodies.has(sig[end]) && end - starts[starts.length - 1] < maxLen) end++;
      // An image before every later heading but not closing the last item opens the next item (icon, title, text):
      // anchored on the heading it would close the item above and pull an intro heading in as item 1.
      if (/^heading:/.test(head[0]) && starts.slice(1).every((x) => sig[x - 1] === 'image:') && sig[end - 1] !== 'image:') continue;
      const covered = end - starts[0];
      if (!best || covered > best.covered) best = { start: starts[0], count: starts.length, covered, bounds: [...starts, end] };
    }
  }
  return best && { start: best.start, count: best.count, covered: best.covered, bounds: best.bounds };
}

// WCAG contrast of two CSS colours (#rgb, #rrggbb, rgb()/rgba()); null when either is unparseable.
export function contrast(a, b) {
  const rgb = (c) => {
    const s = String(c || '').trim();
    let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) {
      const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    }
    m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    return m ? m.slice(1, 4).map(Number) : null;
  };
  const lum = (c) => {
    const [r, g, bl] = c.map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const x = rgb(a); const y = rgb(b);
  if (!x || !y) return null;
  const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

// Pure: one page's HTML. resolveImg(url) → { src, source? } lets the CLI localize; the default hot-links.
// Visible text leaves of a chrome section (punctuation-only fragments aside) absent from its rendered HTML.
// The content gates measure <main> only, so render() throws on any: a chrome drop never ships silently.
export function chromeTextMissing(section, html) {
  const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const rendered = norm(String(html).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
  const leaves = [];
  const walk = (n) => {
    const kids = (n.children || []).filter((c) => norm(c.text));
    if (kids.length) kids.forEach(walk);
    else if (n.kind !== 'image' && /[\p{L}\p{N}]/u.test(norm(n.text))) leaves.push(norm(n.text));
  };
  (section.ordered || []).forEach(walk);
  return leaves.filter((t) => !rendered.includes(t));
}

export function render({ slug, model, tokens, mapping, chromeModel = null, hints = {}, now = new Date().toISOString(), resolveImg = (u) => ({ src: u }) }) {
  const pageMap = mapping?.pages?.[slug];
  if (!pageMap) throw new SetupError(`mapping.json has no pages.${slug}`);
  const vars = tokenVars(tokens);
  const has = (name) => vars.some(([n]) => n === name);
  const v = (name, fallback) => (has(name) ? `var(${name})` : fallback);
  // The optional contract tokens (render/root-tokens: --card-*, --button-height, --section-padding-mobile, --gutter-mobile)
  // sit in the first :root block, the one canon keeps; absent, the literal fallback renders as before.
  const rootEntries = rootTokens(tokens).entries;
  const rootNames = new Set(rootEntries.map((e) => e.name));
  const r = (name, fallback) => (rootNames.has(name) ? `var(${name})` : fallback);
  // A card's leading image bleeds to the card edges: the card padding negated per side; none when the padding can't be split.
  const cardBleed = (() => {
    const pad = rootEntries.find((e) => e.name === '--card-padding')?.value;
    if (!pad) return '-40px -40px 24px';
    const p = pad.split(/\s+/);
    if (p.length === 1) return 'calc(-1 * var(--card-padding)) calc(-1 * var(--card-padding)) 24px';
    if (p.length > 4 || !p.every((x) => /^\d*\.?\d+(px|r?em)?$/.test(x))) return null;
    const [t, rt = t, , l = rt] = p;
    return `-${t} -${rt} 24px -${l}`;
  })();
  const val = (name) => vars.find(([n]) => n === name)?.[1];
  // An accent that fails 4.5:1 on the light grounds it sits on stays a decoration, never the text colour.
  const accentRatios = ['--palette-page-bg', '--palette-light-band-bg'].map((g) => contrast(val('--palette-accent'), val(g) ?? (g === '--palette-page-bg' ? '#fff' : null))).filter((r) => r != null);
  const accentText = !has('--palette-accent') || !accentRatios.length || Math.min(...accentRatios) >= 4.5;
  const images = [];
  const img = (u) => {
    if (u && !images.includes(u)) images.push(u);
    const r = resolveImg(u || '');
    return `src="${esc(r.src)}"${r.source ? ` data-source-src="${esc(r.source)}"` : ''}`;
  };
  let uid = 0;
  const warnings = [];

  // ---- the ordered stream → HTML -----------------------------------------------------------------------
  // A trailing required marker ("Email *", "Email*") is styled, never edited; the parse must round-trip.
  function labelHtml(text) {
    const m = text.match(/^(.*?)(\s?)\*$/);
    const out = m ? `${esc(m[1])}${m[2]}<span class="req">*</span>` : esc(text);
    if (unesc(out) !== text) throw new Error(`label parse lost text: ${JSON.stringify(text)}`);
    return out;
  }
  function controlHtml(n, id) {
    const name = n.name ? ` name="${esc(n.name)}"` : '';
    if (n.control === 'select') {
      const opts = Array.isArray(n.options) ? n.options : String(n.text || '').split('\n');
      return `<select id="${id}"${name}>${opts.map((o) => `<option>${esc(typeof o === 'string' ? o : o.text)}</option>`).join('')}</select>`;
    }
    if (n.control === 'textarea') return `<textarea id="${id}"${name}${n.placeholder ? ` placeholder="${esc(n.placeholder)}"` : ''}>${esc(n.text)}</textarea>`;
    const type = n.inputType || 'text';
    const val = n.value && /checkbox|radio|submit|button/.test(type) ? ` value="${esc(n.value)}"` : '';
    return `<input id="${id}" type="${esc(type)}"${name}${n.placeholder ? ` placeholder="${esc(n.placeholder)}"` : ''}${val}>`;
  }
  // An icon-font ligature ("east", "search") is drawn as its glyph; its word stays in the DOM at font-size 0.
  const GLYPHS = [[/search/, 'search'], [/close|clear/, 'close'], [/menu/, 'menu'], [/left|back/, 'left'], [/up|less/, 'up'], [/down|expand_more|more/, 'down'], [/./, 'right']];
  const glyphHtml = (t) => `<span class="glyph glyph-${GLYPHS.find(([re]) => re.test(t))[1]}" aria-hidden="true">${esc(t)}</span>`;
  const isGlyphLeaf = (n) => n.glyph || (n.kind === 'text' && /material-(icons|symbols)|\bicons?\b/i.test(n.parentClass || '') && /^[a-z_]+$/.test((n.text || '').trim()));
  const isSrOnlyLeaf = (n) => n.srOnly || (n.kind === 'text' && /\b(sr-only|visually-hidden|screen-reader-text)\b/.test(n.parentClass || ''));
  // A text run keeps the source's inline marks (capture's marks: strong, em, sup, sub).
  const marked = (n, h) => (n.marks || []).filter((m) => ['strong', 'em', 'sup', 'sub'].includes(m)).reduceRight((a, m) => `<${m}>${a}</${m}>`, h);
  // A source in-page link target (capture's anchor) as an id attribute.
  const aid = (n) => (n?.anchor ? ` id="${esc(n.anchor)}"` : '');
  const liHtml = (items, cls = 'list') => `<ul class="${cls}">${items.map((li) => `<li${aid(li)}>${li.children ? inlineHtml(li.children) : marked(li, esc(li.text))}</li>`).join('')}</ul>`;
  // A run of in-page anchor links (each item only a #id link) is the page's section nav.
  let pageNav = false; let backTop = false; let smallPrint = false; let emphasis = false; let ctaRow = false; let mediaRow = false; let splitLink = false; let iconLinks = false; let mediaGrid = false; let reveal = false; let ctaFloor = false;
  const anchorOnly = (li) => li.children?.length === 1 && li.children[0].kind === 'cta' && /^#./.test(li.children[0].href || '');
  // A "#top" link (bare, or the only content of its paragraph) is back to top.
  const topLink = (n) => (n.kind === 'cta' && n.href === '#top' ? n : n.kind === 'paragraph' && n.children?.length === 1 && n.children[0].kind === 'cta' && n.children[0].href === '#top' ? n.children[0] : null);
  // An inline photo (source ≥ iconShrinkPx[0] wide, or one the source hints list) is media, not an icon: in a
  // paragraph (pCls set) it closes the paragraph, stands as a figure, and the paragraph reopens after it.
  let slotMedia = new Set(); let slotDisplay = new Set(); let slotSize = {}; let srcSize = false; let btnText = false; let slotHint = {}; let slotWide = new Set(); let wideUsed = false; let slotMeasure = null;
  // A kept dialog's trigger node → the dialog id: the trigger renders as a button that opens it (dialogsHtml).
  const dialogFor = new Map();
  const opener = (n, cls) => `<button type="button" class="${cls} dialog-open" data-dialog="${esc(dialogFor.get(n))}" aria-haspopup="dialog">`;
  const textOf = (n) => n.text ?? (n.children || []).map(textOf).join(' ');
  // Text the source sets ≥ emphasisLive × body (hints display) renders large, as a capture emphasis does.
  const isDisplay = (n) => { const k = normText(textOf(n)); return !!k && slotDisplay.has(k); };
  // A heading keeps the source's size over body text (hints size), on the kit's body size.
  const headSize = (n) => {
    const s = srcFs(n.text, n.level || 'h2');
    if (!s) return '"';
    return ` src-size" style="${s}"`;
  };
  // A size hint for text (heading or display) → the --src-fs style, or null. A heading looks first under its level.
  const srcFs = (text, level) => {
    const k = normText(text); const at = (w) => (level && slotSize[w]?.[`<${level}>${k}`]) ?? slotSize[w]?.[k];
    const d = at(1440); const m = at(360);
    if (!d) return null;
    srcSize = true;
    return `--src-fs: ${d}${m ? `; --src-fs-sm: ${m}` : ''}`;
  };
  const isPhoto = (n) => n.rw >= RULES.iconShrinkPx[0] || slotMedia.has(assetKey(n.currentSrc || n.src));
  function inlineHtml(nodes, pCls = null) {
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const sep = n.br ? '<br>' : n.sep ?? '';
      // Cells of one source table inside a run (a list item holding a table) are that table; a paragraph closes round it.
      if (n.cell && Number.isInteger(n.cell.table)) {
        const run = [n]; while (nodes[i + 1]?.cell?.table === n.cell.table) run.push(nodes[++i]);
        const t = tableHtml(run, { band: false, split: false, bandImage: null, buttons: 0 });
        out.push(pCls != null ? `${sep}</p>${t}<p class="${pCls}">` : `${sep}${t}`);
      } else if (n.kind === 'cta' && dialogFor.has(n)) out.push(`${sep}${opener(n, 'link')}${n.children ? inlineHtml(n.children) : esc(n.text)}</button>`);
      else if (n.kind === 'cta') out.push(`${sep}<a class="link" href="${url(n)}">${n.children ? inlineHtml(n.children) : esc(n.text)}</a>`);
      // An image inside a link or paragraph (arrow, social badge) is content: it stays, inline.
      else if (n.kind === 'image' && pCls != null && isPhoto(n)) out.push(`${sep}</p><figure class="media"><img ${img(n.currentSrc || n.src)} alt="${esc(n.alt)}"></figure><p class="${pCls}">`);
      // A measured icon keeps the source's width; an unmeasured one takes the text size.
      else if (n.kind === 'image') out.push(`${sep}<img class="icon"${n.rw > 0 ? ` style="--icon-size: ${Math.round(n.rw)}px"` : ''} ${img(n.currentSrc || n.src)} alt="${esc(n.alt)}">`);
      // A nested list stays a list inside its item.
      else if (n.kind === 'listItem') {
        const items = [n]; while (nodes[i + 1]?.kind === 'listItem') items.push(nodes[++i]);
        out.push(`${n.sep ?? ''}${liHtml(items)}`);
      } else if (n.children) out.push(`${sep}${inlineHtml(n.children, pCls)}`);
      else out.push(`${sep}${isGlyphLeaf(n) ? glyphHtml(n.text) : marked(n, esc(n.text))}`);
    }
    return out.join('');
  }
  // Consecutive top-level nodes in one source table (capture's cell) render as that table's rows and cells.
  // A table with no header cells takes its first row as the header, as the Block Collection table does.
  // The first row's cells keep the source column widths (cell.w, percent of the table); under 600px the table lays
  // out by content, as the EDS table block does, so the page and its preview wrap alike.
  let tabled = false; let linkCard = false;
  function tableHtml(nodes, ctx) {
    tabled = true;
    const rows = new Map();
    for (const { cell, ...n } of nodes) {
      if (!rows.has(cell.row)) rows.set(cell.row, new Map());
      const cols = rows.get(cell.row);
      if (!cols.has(cell.col)) cols.set(cell.col, { th: false, w: cell.w, colspan: cell.colspan || 1, rowspan: cell.rowspan || 1, nodes: [] });
      const c = cols.get(cell.col); c.th ||= !!cell.header; c.nodes.push(n);
    }
    const keys = [...rows.keys()]; const list = [...rows.values()];
    if (list.length > 1 && !list.some((cols) => [...cols.values()].some((c) => c.th))) for (const c of list[0].values()) c.th = true;
    // The grid positions a colspan or rowspan already fills (capture's cell.col is the grid column).
    const covered = new Set();
    list.forEach((cols, r) => cols.forEach((c, col) => {
      for (let dr = 0; dr < c.rowspan; dr++) for (let dc = 0; dc < c.colspan; dc++) if (dr || dc) covered.add(`${keys[r] + dr}:${col + dc}`);
    }));
    // A row short of cells (an empty source cell holds no node) is filled to the widest row, so every row keeps its borders.
    const width = Math.max(...list.flatMap((cols) => [...cols].map(([k, c]) => k + c.colspan)));
    list.forEach((cols, r) => {
      const th = [...cols.values()].every((c) => c.th);
      for (let k = 0; k < width; k++) if (!cols.has(k) && !covered.has(`${keys[r]}:${k}`)) cols.set(k, { th, colspan: 1, rowspan: 1, nodes: [] });
    });
    const spans = (c) => `${c.colspan > 1 ? ` colspan="${c.colspan}"` : ''}${c.rowspan > 1 ? ` rowspan="${c.rowspan}"` : ''}`;
    const cellHtml = (c, r) => { const t = c.th ? 'th' : 'td'; return `<${t}${spans(c)}${r === 0 && c.w > 0 ? ` style="width: ${c.w}%"` : ''}>${streamHtml(c.nodes, ctx)}</${t}>`; };
    return `<table class="table">${list.map((cols, r) => `<tr>${[...cols.entries()].sort(([a], [b]) => a - b).map(([, c]) => cellHtml(c, r)).join('')}</tr>`).join('')}</table>`;
  }
  // The first button of a slot is primary; later ones take the donor's secondary spec (when it exists).
  const btnClass = (ctx) => (ctx.buttons++ === 0 ? 'btn' : 'btn btn-secondary');
  // Source-clamped text (capture's lineClamp/clampGroup, content-model.md): the HTML of consecutive top-level
  // nodes of one clamp group goes in one .clamp box with the source's line count; the text stays whole in the DOM.
  let clamped = false;
  function clampJoin(out, tags) {
    if (!tags.some(Boolean)) return out.join('\n        ');
    clamped = true;
    const parts = [];
    for (let k = 0; k < out.length;) {
      const t = tags[k]; let e = k + 1;
      if (t) while (e < out.length && tags[e]?.group === t.group) e++;
      parts.push(t ? `<div class="clamp" style="-webkit-line-clamp: ${t.lines}">${out.slice(k, e).join('')}</div>` : out[k]);
      k = e;
    }
    return parts.join('\n        ');
  }
  // A link whose only content is an image (a teaser's picture) is the image, linked: it keeps its size.
  const linkedImage = (n) => (n.kind === 'cta' && !String(n.text || '').trim() && n.children?.length === 1 && n.children[0].kind === 'image' ? n.children[0] : null);
  function streamHtml(ordered, ctx) {
    const out = []; const tags = []; let cur = null; const anchors = []; const wides = [];
    const tag = () => { while (tags.length < out.length) tags.push(cur); };
    for (let i = 0; i < ordered.length; i++) {
      tag();
      const n = ordered[i]; const next = ordered[i + 1];
      if (n.anchor) anchors.push({ at: out.length, id: n.anchor });
      if (slotWide.has(n)) wides.push(out.length);
      // A run (and a band image) writes each node's anchor itself, on the node's own element or the run's wrapper.
      const own = () => { if (n.anchor) anchors.pop(); if (slotWide.has(n)) wides.pop(); };
      // An image the source sets beside its text (hints beside) shares a row with the nodes that carry that text.
      const bi = !ctx.band && !ctx.split && slotHint.beside && (n.kind === 'image' ? n : linkedImage(n));
      const bs = bi && slotHint.beside[assetKey(bi.currentSrc || bi.src)];
      const mineOf = (b) => (x) => { let s = normText(textOf(x)); if (!s) return false; for (const t of b.texts) s = s.replace(t, ''); return !s.trim(); };
      if (bs) {
        const mine = mineOf(bs);
        let j = i + 1; while (j < ordered.length && mine(ordered[j])) j++;
        // Every text beside the image must follow it; part of it elsewhere is another column, not this row.
        const got = ordered.slice(i + 1, j).map((x) => normText(textOf(x))).join(' ');
        if (j > i + 1 && bs.texts.every((t) => got.includes(t))) {
          own(); cur = null;
          const cls = `media-row${bs.side === 'right' ? ' media-right' : ''}${bs.sm ? ' media-row-keep' : ''}`;
          out.push(`<div class="${cls}" style="--media-share: ${bs.share}%; --media-gap: ${bs.gap}px">${streamHtml([n], ctx)}<div class="media-row-text">${streamHtml(ordered.slice(i + 1, j), ctx)}</div></div>`);
          mediaRow = true; i = j - 1; continue;
        }
      }
      // Text the source sets to the left of the image that follows it (side right): the row opens at the text; buttons
      // between the text and the image sit under the text.
      let lead = null;
      for (const [key, b] of (!ctx.band && !ctx.split && !bi && Object.entries(slotHint.beside || {})) || []) {
        if (b.side !== 'right' || !mineOf(b)(n)) continue;
        let j = i; while (j < ordered.length && mineOf(b)(ordered[j])) j++;
        let k = j; while (ordered[k]?.kind === 'cta' && !linkedImage(ordered[k])) k++;
        const im = ordered[k] && (ordered[k].kind === 'image' ? ordered[k] : linkedImage(ordered[k]));
        const got = ordered.slice(i, j).map((x) => normText(textOf(x))).join(' ');
        if (im && assetKey(im.currentSrc || im.src) === key && b.texts.every((t) => got.includes(t))) { lead = { b, k }; break; }
      }
      if (lead) {
        const { b, k } = lead;
        own(); cur = null;
        out.push(`<div class="media-row media-right${b.sm ? ' media-row-keep' : ''}" style="--media-share: ${b.share}%; --media-gap: ${b.gap}px"><div class="media-row-text">${streamHtml(ordered.slice(i, k), ctx)}</div>${streamHtml([ordered[k]], ctx)}</div>`);
        mediaRow = true; i = k; continue;
      }
      // Images the source sets side by side at one size (hints imgRow): each with the captions under it, one grid, that
      // many across. Every image takes the same number of captions as the first; a link card is its own image and caption.
      const cardPic = (x) => (isLinkCard(x) && !isButtonish(x) ? x.children.find((c) => c.kind === 'image') : null);
      const gi = !ctx.band && !ctx.split && slotHint.imgRow && (n.kind === 'image' ? n : linkedImage(n) || cardPic(n));
      const across = gi && slotHint.imgRow[assetKey(gi.currentSrc || gi.src)];
      if (across?.[1440] >= 2) {
        const pic = (x) => x && (x.kind === 'image' ? x : linkedImage(x) || cardPic(x));
        let tail = 0; while (ordered[i + 1 + tail] && !pic(ordered[i + 1 + tail]) && ordered[i + 1 + tail].kind !== 'heading') tail++;
        tail = Math.min(tail, 3);
        const items = []; let j = i;
        while (pic(ordered[j]) && slotHint.imgRow[assetKey(pic(ordered[j]).currentSrc || pic(ordered[j]).src)]?.[1440] === across[1440]
          && ordered.slice(j + 1, j + 1 + tail).every((x) => !pic(x) && x.kind !== 'heading')) { items.push(ordered.slice(j, j + 1 + tail)); j += 1 + tail; }
        if (items.length >= 2) {
          own(); cur = null; mediaGrid = true;
          out.push(`<div class="media-grid" style="--media-grid: ${across[1440]}; --media-grid-sm: ${across[360] || 1}">${items.map((it) => `<div class="media-grid-item">${streamHtml(it, ctx)}</div>`).join('')}</div>`);
          i = j - 1; continue;
        }
      }
      if (n.cell && Number.isInteger(n.cell.table)) {
        const run = [n]; while (ordered[i + 1]?.cell?.table === n.cell.table) run.push(ordered[++i]);
        own(); cur = null; out.push(tableHtml(run, ctx)); continue;
      }
      cur = Number.isInteger(n.lineClamp) && n.lineClamp > 0 ? { lines: n.lineClamp, group: n.clampGroup ?? `n${i}` } : null;
      const top = topLink(n);
      if (top) {
        backTop = true;
        out.push(`<p class="back-to-top"><a class="link" href="${url(top)}">${top.children ? inlineHtml(top.children) : esc(top.text)}<span class="glyph glyph-up" aria-hidden="true"></span></a></p>`);
        continue;
      }
      // Small in the capture but set at body size or larger by the source here (hints notSmall): body size.
      const small = n.small && !slotHint.notSmall?.includes(normText(textOf(n)));
      if (small) smallPrint = true;
      const large = (n.kind === 'paragraph' || n.kind === 'text') && (n.emphasis === 'large' || isDisplay(n));
      if (large) emphasis = true;
      const big = n.emphasis === 'large' || large ? ' emphasis-large' : '';
      switch (n.kind) {
        case 'heading': out.push(`<${n.level || 'h2'} class="heading${headSize(n)}>${esc(n.text)}</${n.level || 'h2'}>`); break;
        case 'paragraph': {
          const pCls = `${n.children?.some((c) => c.kind === 'cta') ? 'aux' : 'lead'}${small ? ' small' : ''}${big}`;
          const fs = big ? srcFs(textOf(n)) : null;
          const para = `<p class="${pCls}${fs ? ` src-size" style="${fs}` : ''}">${n.children ? inlineHtml(n.children, pCls) : esc(n.text)}</p>`.replace(/<p class="[^"]*"(?: style="[^"]*")?><\/p>/g, '');
          out.push(ctx.reveal?.has(normText(n.text)) && para ? `<div class="reveal">${para}</div>` : para);
          break;
        }
        case 'listItem': {
          const items = [n]; while (ordered[i + 1]?.kind === 'listItem') items.push(ordered[++i]);
          own(); const nav = items.length >= 2 && items.every(anchorOnly);
          pageNav ||= nav;
          out.push(liHtml(items, nav ? 'list page-nav' : items.every((li) => li.small) ? 'list small' : 'list')); break;
        }
        case 'cta': {
          if (dialogFor.has(n)) {
            out.push(isButtonish(n) ? `<div class="actions">${opener(n, btnClass(ctx))}${esc(n.text)}</button></div>` : `<p class="aux">${opener(n, 'link')}${n.children ? inlineHtml(n.children) : esc(n.text)}</button></p>`);
            break;
          }
          if (isLinkCard(n) && !isButtonish(n)) {
            const im = n.children.find((c) => c.kind === 'image');
            const title = inlineHtml(n.children.filter((c) => c !== im)).trim();
            linkCard = true;
            out.push(`<a class="link-card" href="${url(n)}"><figure class="media"><img ${img(im.currentSrc || im.src)} alt="${esc(im.alt)}"></figure><span class="link-card-title">${title}</span></a>`);
            break;
          }
          const li = linkedImage(n);
          // A split's picture may be a linked image: it keeps its link (ctx.bandLink).
          if (li && !isButtonish(n) && ctx.split && !ctx.bandImage) { own(); ctx.bandImage = li; ctx.bandLink = n; splitLink = true; break; }
          if (li && !isButtonish(n)) {
            const icon = li.rw > 0 && li.rw <= ICON_MAX;
            out.push(`<figure class="media${icon ? ' media-icon' : ''}"${icon ? ` style="--icon-size: ${Math.round(li.rw)}px"` : ''}><a href="${url(n)}"><img ${img(li.currentSrc || li.src)} alt="${esc(li.alt)}"></a></figure>`);
            break;
          }
          const btn = (c) => `<a class="${btnClass(ctx)}" href="${url(c)}">${c.children?.some((x) => x.kind === 'image') ? inlineHtml(c.children) : esc(c.text)}</a>`;
          // Icon links the source sets side by side (hints ctaRow) form one grid, a column each.
          if (isIconLink(n) && !isButtonish(n) && slotHint.ctaRow && isIconLink(ordered[i + 1]) && !isButtonish(ordered[i + 1])) {
            const ils = [n]; while (isIconLink(ordered[i + 1]) && !isButtonish(ordered[i + 1]) && !dialogFor.has(ordered[i + 1])) ils.push(ordered[++i]);
            iconLinks = true;
            // A row the source sets well below the text above it keeps that gap.
            const at = (x) => x && (slotHint.rows?.place || slotHint.place || []).find((p) => p.k === normText(x.text));
            const up = at(ordered[i - ils.length]); const gap = up && at(n) ? Math.round(at(n).y - up.b) : 0;
            out.push(`<div class="icon-links" style="--icon-links: ${ils.length}${gap > GAP_ABOVE_MIN ? `; --gap-above: ${gap}px` : ''}">${ils.map((c) => `<a class="link icon-link" href="${url(c)}">${inlineHtml(c.children)}</a>`).join('')}</div>`);
            break;
          }
          // Buttons the source sets side by side (hints ctaRow) share one wrapping row.
          const run = [n];
          if (isButtonish(n) && slotHint.ctaRow) while (isButtonish(ordered[i + 1]) && !dialogFor.has(ordered[i + 1])) run.push(ordered[++i]);
          if (run.length > 1) { ctaRow = true; out.push(`<div class="actions actions-row">${run.map(btn).join('')}</div>`); break; }
          // A tile's link holding its title and the text the source reveals on hover keeps the two apart.
          const hid = !isButtonish(n) && ctx.reveal && n.children?.find((c) => c.kind === 'paragraph' && ctx.reveal.has(normText(c.text)));
          const ttl = hid && n.children.find((c) => c.kind === 'heading');
          const tfs = ttl ? srcFs(ttl.text) : null; if (tfs) emphasis = true;
          if (ttl) { out.push(`<p class="aux"><a class="link" href="${url(n)}"><span class="link-title${tfs ? ` emphasis-large src-size" style="${tfs}` : ''}">${esc(ttl.text)}</span> <span class="reveal">${esc(hid.text)}</span></a></p>`); break; }
          out.push(isButtonish(n) ? `<div class="actions">${btn(n)}</div>`
            : `<p class="aux"><a class="link" href="${url(n)}">${n.children ? inlineHtml(n.children) : esc(n.text)}</a></p>`); break;
        }
        case 'image': {
          if ((ctx.band || ctx.split) && !ctx.bandImage) { own(); ctx.bandImage = n; break; }
          // A mid-slot backdrop (slot inlineCover): a cover panel with the text after it, to the next heading or image.
          if (!ctx.band && ctx.inlineCover && (n === ctx.inlineCover || (n.currentSrc && n.currentSrc === ctx.inlineCover.currentSrc))) {
            let j = i + 1; while (j < ordered.length && !['heading', 'image'].includes(ordered[j].kind)) j += 1;
            own(); out.push(coverCard(ordered.slice(i, j), true, { ...ctx, inlineCover: null }, 'inline-cover')); i = j - 1; break;
          }
          // A run of 3+ bare images (partner logos, badges) is one row, not a column of figures.
          const run = [n]; while (ordered[i + run.length]?.kind === 'image') run.push(ordered[i + run.length]);
          if (run.length >= 3) {
            own(); out.push(`<div class="logos">${run.map((im) => `<img${aid(im)} ${img(im.currentSrc || im.src)} alt="${esc(im.alt)}">`).join('')}</div>`);
            i += run.length - 1;
          } else if (n.rw > 0 && n.rw <= ICON_MAX) out.push(`<figure class="media media-icon" style="--icon-size: ${Math.round(n.rw)}px"><img ${img(n.currentSrc || n.src)} alt="${esc(n.alt)}"></figure>`);
          else {
            // A background image the source sets full width on its own (hints place, col -1) fills the width at the source's height.
            const fp = n.background && slotHint?.place?.find((p) => p.col === -1 && p.k === assetKey(n.currentSrc || n.src) && p.b > p.y);
            if (fp) mediaFill = true;
            // A small image keeps the width the source draws it at, even when its file is smaller; so does one the source
            // draws well short of its content's width (capture measure), which a stack would otherwise stretch to fill.
            const sw = !fp && !ctx.card && n.rw > ICON_MAX && (n.rw <= SMALL_IMG_MAX || (slotMeasure && n.rw <= 0.8 * slotMeasure)) ? `style="width: min(100%, ${Math.round(n.rw)}px); height: auto; max-height: none" ` : '';
            out.push(`<figure class="media${fp ? ` media-fill" style="--media-h: ${Math.round(fp.b - fp.y)}px` : ''}"><img ${sw}${img(n.currentSrc || n.src)} alt="${esc(n.alt)}"></figure>`);
          }
          break;
        }
        case 'formControl': {
          const id = `f${++uid}`;
          if (/checkbox|radio/.test(n.inputType || '') && next && (next.kind === 'text' || next.kind === 'cta')) {
            const txt = next.kind === 'cta' ? `<a class="link" href="${url(next)}">${esc(next.text)}</a>` : esc(next.text);
            own(); out.push(`<div${aid(n)} class="check">${controlHtml(n, id)}<label${aid(next)} for="${id}">${txt}</label></div>`); i++;
          } else if (/submit|button/.test(n.inputType || '')) out.push(`<div class="actions"><button class="${btnClass(ctx)}" type="submit">${esc(n.value || n.text)}</button></div>`);
          else out.push(`<div class="field">${controlHtml(n, id)}</div>`);
          break;
        }
        case 'text':
          if (n.parentTag === 'label' && next?.kind === 'formControl' && !/checkbox|radio/.test(next.inputType || '')) {
            const id = `f${++uid}`; own(); out.push(`<div${aid(next)} class="field"><label${aid(n)} for="${id}">${labelHtml(n.text)}</label>${controlHtml(next, id)}</div>`); i++;
          } else if ((n.parentTag === 'button' || n.inButton) && dialogFor.has(n)) out.push(`<div class="actions">${opener(n, btnClass(ctx))}${esc(n.text)}</button></div>`);
          // A button whose label the source sets large (a numbered tab, a switcher's title) is that text at the source's
          // size (hints size), unpadded: never a kit button at body size.
          else if ((n.parentTag === 'button' || n.inButton) && big && srcFs(n.text)) { btnText = true; out.push(`<div class="actions"><button class="btn-text${big} src-size" style="${srcFs(n.text)}" type="button">${esc(n.text)}</button></div>`); }
          else if (n.parentTag === 'button' || n.inButton) out.push(`<div class="actions"><button class="${btnClass(ctx)}" type="submit">${esc(n.text)}</button></div>`);
          else if (isGlyphLeaf(n)) out.push(glyphHtml(n.text));
          else { const fs = big ? srcFs(n.text) : null; out.push(`<p class="text${big}${fs ? ` src-size" style="${fs}` : ''}">${marked(n, esc(n.text))}</p>`); }
          break;
        default: throw new Error(`unhandled stream node kind "${n.kind}" in ${slug} — extend stream-render, never drop content`);
      }
    }
    tag();
    // A source in-page link target (capture's anchor) keeps its id on the element the node rendered to.
    // A node the source shows only at desktop (hints wide) hides on phones.
    for (const at of wides) if (out[at]) { wideUsed = true; out[at] = out[at].replace(/^(<[a-z0-9]+\b[^>]*?\sclass=")([^"]*)"/, '$1$2 wide-only"'); }
    for (const { at, id } of anchors) if (out[at] && !/^<[a-z0-9]+\b[^>]*\sid=/.test(out[at])) out[at] = out[at].replace(/^<([a-z0-9]+)/, `<$1 id="${esc(id)}"`);
    return clampJoin(out, tags);
  }

  // ---- chrome (donor shell carrying the source's links: a declared delta, outside the content gate) -----
  // Header nav in source order: links, plus link-less list items (menu triggers such as a mega-menu
  // parent) as labelled triggers — dropping them loses visible source text.
  function navItems(s) {
    if (!Array.isArray(s.ordered) || !s.ordered.length) return s.ctas.map((c) => `<a href="${url(c)}">${esc(c.text)}</a>`);
    return s.ordered.flatMap((n) => navItem(s, n));
  }

  function navItem(s, n) {
    const ctasIn = (x) => (x.kind === 'cta' ? [x] : (x.children || []).flatMap(ctasIn));
    const links = ctasIn(n).filter((c) => (c.text || '').trim());
    if (links.length) return links.map((c) => `<a href="${url(c)}">${esc(c.text)}</a>`);
    const text = (n.text || '').trim();
    if (!text || n.kind === 'image') return [];
    // a Figma-only capture lists its links as ctas and their text as plain stream nodes
    const cta = s.ctas.find((c) => (c.text || '').trim() === text);
    if (cta) return [`<a href="${url(cta)}">${esc(text)}</a>`];
    if (n.kind === 'listItem') return [`<button class="nav-menu" type="button" aria-expanded="false">${esc(text)}</button>`];
    return [`<span class="nav-text">${esc(text)}</span>`];
  }

  // A branded row (logo + a menu list) is three zones in source order: brand, the menu (its list items)
  // and the actions (the links outside it, e.g. a Login button). Other rows stay one link run.
  function headerRow(s) {
    const logos = s.images.map((im) => `<img class="logo" ${img(im.currentSrc || im.src)} alt="${esc(im.alt)}">`).join('');
    const ordered = Array.isArray(s.ordered) ? s.ordered : [];
    if (!logos || !ordered.some((n) => n.kind === 'listItem')) {
      return `<div class="chrome-row"><div class="container">
      ${logos}
      <nav${s.rootLabel ? ` aria-label="${esc(s.rootLabel)}"` : ''}>${navItems(s).join('')}</nav>
    </div></div>`;
    }
    // A link whose label is only screen-reader text (a parent-org link whose mark was not captured) is the
    // Figma header's utility bar: a small text link above the row on desktop.
    const isUtil = (n) => n.kind === 'cta' && n.children?.length > 0 && n.children.every((c) => c.kind === 'text' && isSrOnlyLeaf(c));
    // Header tiers (render.md § Header tiers): a source list that sits wholly above another list is the
    // utility bar (the logo may span both rows), so the menu keeps only the lowest row's lists.
    const items = ordered.filter((n) => n.kind === 'listItem');
    const boxed = items.filter((n) => Number.isFinite(n.list) && Number.isFinite(n.listTop) && Number.isFinite(n.listBottom));
    const above = new Set(boxed.filter((n) => boxed.some((m) => m.list !== n.list && n.listBottom <= m.listTop + 1)).map((n) => n.list));
    const utilList = (n) => n.kind === 'listItem' && above.has(n.list);
    // A link styled as a button (isButtonish), in the menu or not, is an action button.
    const soleCta = (n) => {
      const ctasIn = (x) => (x.kind === 'cta' ? [x] : (x.children || []).flatMap(ctasIn));
      const c = ctasIn(n).filter((x) => (x.text || '').trim());
      return c.length === 1 && isButtonish(c[0]) && !(n.children || []).some((k) => k.kind === 'listItem') ? c[0] : null;
    };
    const util = ordered.filter((n) => isUtil(n) || utilList(n)).flatMap((n) => (isUtil(n) ? [`<a href="${url(n)}">${esc((n.text || '').trim())}</a>`] : navItem(s, n)));
    const menu = items.filter((n) => !utilList(n) && !soleCta(n)).flatMap((n) => navItem(s, n));
    const actions = ordered.filter((n) => !isUtil(n) && !utilList(n) && (n.kind !== 'listItem' || soleCta(n))).flatMap((n) => {
      const b = soleCta(n);
      return b ? [`<a class="btn" href="${url(b)}">${esc((b.text || '').trim())}</a>`] : navItem(s, n);
    });
    const navAlign = mapping.chrome?.navAlign ?? tokens.layout?.navAlign;
    const align = ['start', 'center', 'end'].includes(navAlign) ? navAlign : 'end';
    // A search field among the actions is the source's search: its button texts (inButton) before the field
    // label the toggle, after it the submit then the others (a close); a plain text before it labels the field.
    // Closed, the tray is visually hidden, still in the accessibility tree as the source's off-canvas tray is.
    const field = ordered.findIndex((n) => n.kind === 'formControl' && n.control === 'input');
    let search = null;
    if (field > -1) {
      const f = ordered[field];
      const near = (n) => n.kind === 'text' && (n.text || '').trim();
      const before = ordered.slice(0, field).filter(near);
      const after = ordered.slice(field + 1).filter((n) => near(n) && n.inButton);
      const toggleText = before.filter((n) => n.inButton).at(-1)?.text.trim() || '';
      const labelText = before.filter((n) => !n.inButton).at(-1)?.text.trim() || '';
      const sr = (t) => (t ? `<span class="sr-only">${esc(t)}</span>` : '');
      const btns = after.map((n, i) => (i === 0
        ? `<button class="icon-btn" type="submit">${sr(n.text.trim())}<span class="glyph glyph-search" aria-hidden="true"></span></button>`
        : `<button class="icon-btn nav-search-close" type="button">${sr(n.text.trim())}<span class="glyph glyph-close" aria-hidden="true"></span></button>`));
      const attrs = [f.name ? ` name="${esc(f.name)}"` : '', ` type="${esc(f.inputType || 'text')}"`, f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''].join('');
      search = {
        used: new Set([f, ...before.filter((n) => n.inButton).slice(-1), ...before.filter((n) => !n.inButton).slice(-1), ...after]),
        html: `<button class="icon-btn nav-search-toggle" type="button" aria-expanded="false" aria-controls="site-search">${sr(toggleText)}<span class="glyph glyph-search" aria-hidden="true"></span></button>`
          + `<form id="site-search" class="nav-search" role="search">${labelText ? `<label class="sr-only" for="site-search-q">${esc(labelText)}</label>` : ''}<input id="site-search-q"${attrs}>${btns.join('')}</form>`,
      };
    }
    // The row's plain (non-link) texts are the brand's name and tagline: they sit with the logo, as a
    // Figma header's brand zone does, not among the actions. Below 900px the menu folds behind a toggle.
    const kept = search ? ordered.filter((n) => !search.used.has(n) && !isUtil(n) && !utilList(n) && (n.kind !== 'listItem' || soleCta(n))) : null;
    const actionsHtml = kept ? kept.flatMap((n) => { const b = soleCta(n); return b ? [`<a class="btn" href="${url(b)}">${esc((b.text || '').trim())}</a>`] : navItem(s, n); }) : actions;
    const brandTexts = actionsHtml.filter((h) => h.startsWith('<span class="nav-text">'));
    const rest = actionsHtml.filter((h) => !brandTexts.includes(h));
    const brand = `<div class="brand">${logos}${brandTexts.length ? `<div class="brand-text">${brandTexts.join('')}</div>` : ''}</div>`;
    // The toggle opens the folded menu below 900px: the page script flips aria-expanded and .nav-open on the header.
    const toggle = menu.length ? '<button class="icon-btn nav-toggle" type="button" aria-label="Menu" aria-expanded="false" aria-controls="site-nav"><span class="glyph glyph-menu" aria-hidden="true"></span></button>' : '';
    // A labelled source <nav> root wraps the whole row (logo, menu, search): the row is that landmark, so its
    // name stays when the menu folds away below 900px.
    const landmark = s.rootLabel && s.rootTag === 'nav' ? ` role="navigation" aria-label="${esc(s.rootLabel)}"` : '';
    return `${util.length ? `<div class="utility-bar${above.size ? ' tier' : ''}"><div class="container">${util.join('')}</div></div>` : ''}<div class="chrome-row nav-align-${align}"${landmark}><div class="container">
      ${brand}
      <nav${toggle ? ' id="site-nav"' : ''}>${menu.join('')}</nav>
      <div class="nav-actions">${rest.join('')}${search ? search.html : ''}${toggle}</div>
    </div></div>`;
  }

  // Footer prose in source order: every non-link text leaf (headings, text runs, list items), so a
  // contact block or a credit line is never dropped; links go to the link list.
  function footerTexts(s) {
    const ctaTexts = new Set(s.ctas.map((c) => (c.text || '').trim()));
    if (!Array.isArray(s.ordered) || !s.ordered.length) {
      return [...s.paragraphs, ...(s.listItems || [])].map((p) => (typeof p === 'string' ? p : p.text)).filter((t) => !ctaTexts.has(t));
    }
    const out = [];
    const walk = (n) => {
      if (n.kind === 'cta' || n.kind === 'image' || n.kind === 'formControl') return;
      const kids = (n.children || []).filter((c) => (c.text || '').trim());
      if (kids.length) { kids.forEach(walk); return; }
      const t = (n.text || '').trim();
      if (t && /[\p{L}\p{N}]/u.test(t) && !ctaTexts.has(t) && !out.includes(t)) out.push(t);
    };
    s.ordered.forEach(walk);
    return out;
  }

  // A footer whose stream has headings is laid out in zones, as a Figma footer is: the brand (logos, the
  // top-level heading and the prose), one column per titled run of list items (an untitled run is its own
  // column), and a social row (a heading with no list of its own, beside the icon links).
  function footerZones(s) {
    const ordered = Array.isArray(s.ordered) ? s.ordered : [];
    const heads = ordered.filter((n) => n.kind === 'heading');
    if (!heads.length || !ordered.some((n) => n.kind === 'listItem')) return null;
    const lvl = (n) => Number(String(n.level || 'h6').slice(1)) || 6;
    const top = Math.min(...heads.map(lvl));
    const brand = []; const cols = []; let social = null; let col = null;
    const leaf = (n) => (n.children?.length ? inlineHtml(n.children) : esc((n.text || '').trim()));
    for (let i = 0; i < ordered.length; i += 1) {
      const n = ordered[i];
      if (n.kind === 'heading') {
        col = null;
        if (lvl(n) === top && !brand.some((b) => b.startsWith('<p class="footer-name"'))) { brand.push(`<p class="footer-name">${leaf(n)}</p>`); continue; }
        const next = ordered.slice(i + 1).find((m) => m.kind !== 'image');
        if (next?.kind === 'listItem') { col = { title: leaf(n), items: [] }; cols.push(col); continue; }
        social = leaf(n); continue;
      }
      if (n.kind === 'listItem') {
        if (!col) { col = { title: null, items: [] }; cols.push(col); }
        col.items.push(`<li>${leaf(n)}</li>`); continue;
      }
      col = null;
      if (n.kind === 'image' || (n.kind === 'cta' && !(n.text || '').trim())) continue;
      if (n.kind === 'cta') { cols.push({ title: null, items: [`<li><a href="${url(n)}">${leaf(n)}</a></li>`] }); continue; }
      if ((n.text || '').trim()) brand.push(`<p class="footer-prose">${leaf(n)}</p>`);
    }
    const logos = s.images.map((im) => `<img class="logo" ${img(im.currentSrc || im.src)} alt="${esc(im.alt)}">`).join('');
    const icons = (s.iconLinks?.length ? s.iconLinks.map((c) => `<li><a href="${url(c)}" aria-label="${esc(c.label)}">${esc(c.label)}</a></li>`)
      : ordered.filter((n) => n.kind === 'cta' && !(n.text || '').trim() && n.children?.length).map((n) => `<li><a href="${url(n)}">${inlineHtml(n.children)}</a></li>`)).join('');
    return `<div class="container chrome-footer footer-zoned">
      <div class="footer-main"><div class="footer-brand">${logos}${brand.join('')}</div>
      ${cols.map((c) => `<div class="footer-col">${c.title ? `<p class="footer-col-title">${c.title}</p>` : ''}<ul>${c.items.join('')}</ul></div>`).join('\n      ')}</div>
      ${social || icons ? `<div class="footer-social">${social ? `<p class="footer-social-label">${social}</p>` : ''}${icons ? `<ul class="icon-links">${icons}</ul>` : ''}</div>` : ''}
    </div>`;
  }
  // Every visible text leaf of a chrome section must survive the render: the content gates measure
  // <main> only, so a silent drop here would ship unnoticed.
  function assertChromeText(s, html) {
    const missing = chromeTextMissing(s, html);
    if (missing.length) {
      throw new Error(`chrome ${s.slot} dropped visible text ${JSON.stringify(missing)} in ${slug} — extend stream-render, never drop content`);
    }
  }

  function chromeHtml(ids, role) {
    if (!chromeModel) return '';
    const slots = ids.map((id) => chromeModel.sections.find((s) => s.slot === id)).filter(Boolean);
    const checked = (s, html) => { assertChromeText(s, html); return html; };
    if (role === 'header') {
      return slots.map((s) => checked(s, headerRow(s))).join('\n  ');
    }
    return slots.map((s) => checked(s, (() => {
      const zoned = footerZones(s);
      if (zoned) return zoned;
      const texts = footerTexts(s);
      return `<div class="container chrome-footer">
      <div>${s.images.map((im) => `<img class="logo" ${img(im.currentSrc || im.src)} alt="${esc(im.alt)}">`).join('')}${texts.map((t) => `<p>${esc(t)}</p>`).join('')}</div>
      <ul>${s.ctas.map((c) => `<li><a href="${url(c)}">${esc(c.text)}</a></li>`).join('')}</ul>
    </div>`;
    })())).join('\n  ');
  }

  // ---- page -------------------------------------------------------------------------------------------
  // A runtime embed the normalize step removed (dynamics disposition: embed) still occupies space on the live page:
  // hold that space with a neutral placeholder after the section whose heading the ledger names.
  const embedAfter = new Set((model._provenance?.normalize?.ledger || [])
    .filter((e) => /disposition:\s*embed/i.test(e.why || '') && /embed/i.test(e.what || ''))
    .map((e) => (e.what.match(/under\s+["“]([^"”]+)["”]/) || [])[1]?.trim().toLowerCase()).filter(Boolean));
  // Source behaviour the mapping keeps (mapping-json.md `behaviour`, render.md § Behaviour).
  const used = { tray: false, tabs: false, accordion: false, carousel: false, dialog: false, scroll: false };
  let splitHead = false; let tabSplit = false; let bandBelow = false; let stripSm = false;
  // Each item's header run goes in a <summary>; its panel runs to the next header, so no node between items is lost.
  // One item only where the capture marks a one-item accordion (`one`).
  const accordionOk = (acc, n) => acc?.items?.length >= (acc?.one ? 1 : 2) && acc.items.every((it, k) => [it.head, it.panel].every((r) => Array.isArray(r) && r[0] < r[1])
    && it.head[1] <= it.panel[0] && (k ? acc.items[k - 1].panel[1] <= it.head[0] : true)) && acc.items.at(-1).panel[1] <= n;
  // A carousel's slides run from each slide's start to the next one's, so no node between slides is lost.
  const carouselOk = (car, n) => car?.slides?.length >= 2 && car.slides.every((r, k) => Array.isArray(r) && r[0] < r[1] && (k ? car.slides[k - 1][1] <= r[0] : true)) && car.slides.at(-1)[1] <= n;
  function carouselHtml(s, car, ctx) {
    const { slides } = car; const n = slides.length; const end = slides.at(-1)[1];
    const label = s.ordered.slice(0, slides[0][0]).find((x) => x.kind === 'heading')?.text || 'Carousel';
    const arrow = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
    // The source measures only the shown slide: when its image sits in one column and its text in the other, every slide takes that cut.
    const first = srcCols(s.ordered.slice(slides[0][0], slides[1][0]), slotHint);
    const two = first?.segs.length === 1 && first.segs[0].cols?.length === 2 ? first.segs[0].cols : null;
    const img = (x) => x.kind === 'image';
    const side = two && s.ordered.slice(slides[0][0] + two[0][0], slides[0][0] + two[0][1]).every(img) ? 0
      : two && s.ordered.slice(slides[0][0] + two[1][0], slides[0][0] + two[1][1]).every(img) ? 1 : -1;
    // A slide paired with its text group (groups, below) owns its image: never the band's backdrop.
    const slideHtml = (nodes, own = ctx) => {
      if (side < 0) return streamHtml(nodes, own);
      let k = 0;
      if (side === 0) while (k < nodes.length && img(nodes[k])) k += 1;
      else { k = nodes.length; while (k > 0 && img(nodes[k - 1])) k -= 1; }
      return k > 0 && k < nodes.length ? srcColsHtml(nodes, { segs: [{ cols: [[0, k], [k, nodes.length]] }], spans: first.spans, gap: first.gap }, own) : streamHtml(nodes, own);
    };
    // Slides the capture holds as bare images, followed by a run of text groups one per slide (a testimonial carousel whose
    // copy sits outside its image track): slide k takes group k; what follows the run stays after the carousel.
    // The capture's synced text track (car.synced: slide k's text range beside image slide k) wins over that guess.
    const bare = slides.every(([a, b]) => s.ordered.slice(a, b).every(img));
    const sync = bare && car.synced?.[0]?.length === n && car.synced[0].every((r, k, a) => Array.isArray(r) && r[0] < r[1] && r[0] === (k ? a[k - 1][1] : end)) && car.synced[0][n - 1][1] <= s.ordered.length ? car.synced[0] : null;
    const rest = s.ordered.slice(end); const run = bare && !sync ? findRepeat(rest) : null;
    const groups = sync ? [...sync.map((r) => r[0]), sync[n - 1][1]]
      : run && run.start === 0 && run.count === n && !rest.slice(0, run.bounds[n]).some(img) ? run.bounds.map((b) => end + b) : null;
    const tail = groups ? groups[n] : end;
    // Every slide owns its images: a media-band or split slot's band image is never taken from inside a slide.
    const own = { ...ctx, band: false, split: false, bandImage: null };
    // A track of photos the source sets its slide text on (the capture measures only the shown slide's backdrop): every
    // slide is a cover card with that slide's backdrop, place and height, not a figure above its text.
    const shown = bare && groups ? slides.map(([a, b]) => s.ordered.slice(a, b)[0]).find((im) => im?.backdrop && im.background) : null;
    const cover = (nodes) => nodes.map((x) => (img(x) && x.background && !x.backdrop ? { ...x, backdrop: shown.backdrop, place: shown.place, height: shown.height, scrim: shown.scrim, bleed: shown.bleed } : x));
    const slideBody = shown ? (nodes) => coverCard(cover(nodes), true, own, 'slide-cover') : (nodes) => slideHtml(nodes, own);
    if (shown) ctx.coverTrack = true;
    const items = slides.map(([a], k) => `<div class="slide" role="group" aria-roledescription="slide" aria-label="${k + 1} of ${n}">${slideBody([...s.ordered.slice(a, slides[k + 1]?.[0] ?? end), ...(groups ? s.ordered.slice(groups[k], groups[k + 1]) : [])])}</div>`);
    const dots = slides.map((_, k) => `<button type="button" class="carousel-dot" aria-label="Go to slide ${k + 1}"${k ? '' : ' aria-current="true"'}></button>`).join('');
    return `${streamHtml(s.ordered.slice(0, slides[0][0]), ctx)}<div class="carousel" role="region" aria-roledescription="carousel" aria-label="${esc(label)}"><div class="carousel-track" tabindex="0">${items.join('')}</div>`
      + `<div class="carousel-controls"><button type="button" class="carousel-prev" aria-label="Previous slide">${arrow('M15 6l-6 6 6 6')}</button><div class="carousel-dots">${dots}</div><button type="button" class="carousel-next" aria-label="Next slide">${arrow('M9 6l6 6-6 6')}</button></div></div>${streamHtml(s.ordered.slice(tail), ctx)}`;
  }
  function accordionHtml(s, acc, ctx) {
    const end = acc.items.at(-1).panel[1];
    const items = acc.items.map(({ head }, k) => `<details class="accordion-item"><summary>${streamHtml(s.ordered.slice(...head), ctx)}</summary><div class="accordion-panel">${streamHtml(s.ordered.slice(head[1], acc.items[k + 1]?.head[0] ?? end), ctx)}</div></details>`);
    return [
      colsHtml(s.ordered.slice(0, acc.items[0].head[0]), ctx),
      `<div class="accordion">${items.join('')}</div>`,
      colsHtml(s.ordered.slice(end), ctx),
    ].filter(Boolean).join('\n        ');
  }
  function tabsHtml(s, tabs, ctx, sid, cards = null) {
    const at = tabs.panels.map((r) => r[0]);
    const end = tabs.panels.at(-1)[1];
    // A heading outside every panel that repeats a tab's label is the panel's title, which the tab button carries.
    const labels = new Set(tabs.labels.map((l) => normText(l)));
    const title = (n, i) => n.kind === 'heading' && labels.has(normText(n.text)) && !tabs.panels.some(([p, q]) => i >= p && i < q);
    const skip = (a, b) => s.ordered.slice(a, b).filter((n, k) => !(tabs.list && a + k >= tabs.list[0] && a + k < tabs.list[1]) && !title(n, a + k));
    const desk = !tabs.visible; // the source hid its tabs at the capture (desktop) width: so does the target
    // A cards layout puts each panel's repeat in its own grid.
    let grids = 0;
    // A panel's image the source sets beside its text (capture side) stays beside it, in the panel; no panel image is the band's.
    const flow = (slice) => {
      const was = [ctx.band, ctx.split]; ctx.band = false; ctx.split = false;
      try {
        const at = slice.findIndex((n) => n.kind === 'image' && ['left', 'right'].includes(n.side));
        if (at < 0) return streamHtml(slice, ctx);
        const im = slice[at]; tabSplit = true;
        const pic = `<img${aid(im)} class="split-img" ${img(im.currentSrc || im.src)} alt="${esc(im.alt)}">`;
        const text = `<div class="tab-split-text">${streamHtml(slice.filter((_, k) => k !== at), ctx)}</div>`;
        return im.side === 'left' ? `<div class="tab-split media-left">${pic}${text}</div>` : `<div class="tab-split">${text}${pic}</div>`;
      } finally { [ctx.band, ctx.split] = was; }
    };
    // The shown panel's cards keep the source's rows when they change shape (hints rows), as a cards slot does.
    const mixedRows = new Set((slotHint?.rows?.shapes || []).map((x) => x.spans.length)).size >= 2;
    const body = (slice, k) => {
      const rows = cards && !k && mixedRows ? rowCols(slice, slotHint) : null;
      if (rows) { grids += 1; return srcColsHtml(slice, rows, ctx); }
      const rep = cards ? findRepeat(slice) : null; if (rep) grids += 1; return rep ? cardsHtml(slice, rep, cards, ctx) : flow(slice);
    };
    const panels = at.map((a, k) => `<div class="tab-panel" role="tabpanel" id="${sid}-panel-${k + 1}" aria-labelledby="${sid}-tab-${k + 1}"${k ? ' hidden' : ''}>${body(skip(a, at[k + 1] ?? end), k)}</div>`);
    if (cards && !grids) warnings.push(`${sid}: layout "cards" but no tab panel holds a repeating run — panels rendered as a stack`);
    return [
      colsHtml(skip(0, at[0]), ctx),
      `<div class="tabs${desk ? ' tabs-desktop-open' : ''}${tabs.row ? ' tabs-row' : ''}" style="--tab-columns: ${desk ? Math.max(1, tabs.columns || 1) : 1}"><div class="tab-list" role="tablist">${tabs.labels.map((l, k) => `<button type="button" role="tab" id="${sid}-tab-${k + 1}" aria-controls="${sid}-panel-${k + 1}" aria-selected="${!k}"${k ? ' tabindex="-1"' : ''}>${esc(l)}</button>`).join('')}</div><div class="tab-panels">${panels.join('')}</div></div>`,
      colsHtml(skip(end, s.ordered.length), ctx),
    ].filter(Boolean).join('\n        ');
  }
  // Where a band image's text sits (capture place): classes for x and y, and the panel's width when the source boxes it.
  const placeOf = (im) => {
    const p = im?.place;
    if (!p || !['start', 'center', 'end'].includes(p.x) || !['top', 'middle', 'bottom'].includes(p.y)) return { cls: [], vars: [] };
    const w = im.backdrop === 'panel' && p.width > 0 && p.width < 1 ? [`--place-width: ${Math.round(p.width * 100)}%`] : [];
    return { cls: [`place-x-${p.x}`, `place-y-${p.y}`, ...(w.length ? ['place-boxed'] : [])], vars: w };
  };
  // The scrim over text set on an image: the donor's palette.overlay; without one, palette.darkBandBg only where the
  // source darkens the image (capture scrim; an older capture has none and keeps the scrim).
  const noScrim = (im) => !has('--palette-overlay') && im?.scrim === false;
  // A card (or tile): with over, one whose image the source sets its text on (capture backdrop) takes that image as its cover.
  // Text the source boxes in a panel (backdrop panel) sits on a page-coloured panel, as a media-band's panel does: no scrim.
  // The slice of a band-wide image (capture rw ≥ 0.8 × the slot's measure) a cover card in column col of n shows: the
  // source draws one image across the band and each column shows the part under it, so the card's cover is positioned
  // at that part (r: the share of the image's width one column shows). Null for any other image.
  const sliceAt = (im, col, n) => {
    if (!(n >= 2) || !(im?.rw > 0) || !(slotMeasure && im.rw >= 0.8 * slotMeasure)) return null;
    const r = Math.min(0.95, slotMeasure / n / im.rw);
    return Math.round(Math.max(0, Math.min(1, ((col + 0.5) / n - r / 2) / (1 - r))) * 100);
  };
  function coverCard(it, over, ctx, base, extra = [], body0 = streamHtml, slice = null) {
    const im = over ? it.find((n) => n.kind === 'image') : null;
    const style = (vars) => (vars.length ? ` style="${vars.join('; ')}"` : '');
    if (!im?.backdrop) return `<div class="${base}"${style(extra)}>${body0(it, { ...ctx, band: false, split: false, card: true })}</div>`;
    // Text the source reveals on hover at desktop (hints reveal): the tile keeps its height and shows it on hover or focus.
    const rv = new Set(slotHint?.reveal || []); const hidden = (n) => rv.has(normText(n.text));
    const rvl = rv.size > 0 && it.some((n) => (n.kind === 'paragraph' && hidden(n)) || (n.kind === 'cta' && n.children?.some((c) => c.kind === 'paragraph' && hidden(c))));
    if (rvl) reveal = true;
    const body = body0(it, { ...ctx, band: true, split: false, bandImage: null, ...(rvl ? { reveal: rv } : {}) });
    const pl = placeOf(im);
    const vars = [...extra, ...(im.height ? [`--media-height: ${im.height}px`] : []), ...pl.vars];
    // A photo the source sets as a strip above the card's text on phones (hints stripSm) is the card's cover at desktop only.
    const strip = !!slotHint?.stripSm?.includes(assetKey(im.currentSrc || im.src));
    if (strip) stripSm = true;
    return `<div class="${[base, 'card', 'card-overlay', ...pl.cls, ...(strip ? ['strip-sm'] : []), ...(rvl ? ['card-reveal'] : []), ...(im.backdrop === 'panel' ? ['card-panel'] : noScrim(im) ? ['no-scrim'] : [])].filter((c, k, a) => a.indexOf(c) === k).join(' ')}"${style(vars)}><img${aid(im)} class="card-img" ${slice ? `style="object-position: ${sliceAt(im, slice[0], slice[1])}% 50%" ` : ''}${img(im.currentSrc || im.src)} alt="${esc(im.alt)}"><div class="card-body">${body}</div></div>`;
  }
  // The body of one card or tile starting at stream index a whose kept accordion items lie inside it: each item a
  // <details>, its head the <summary>, the rest of the body around them.
  const accordionBody = (acc, a) => (nodes, c) => {
    const out = []; let p = 0;
    for (const it of (acc?.items || []).filter((x) => x.head[0] >= a && x.panel[1] <= a + nodes.length)) {
      const [h0, h1, p1] = [it.head[0] - a, it.head[1] - a, it.panel[1] - a];
      out.push(streamHtml(nodes.slice(p, h0), c), `<details class="accordion-item"><summary>${streamHtml(nodes.slice(h0, h1), c)}</summary><div class="accordion-panel">${streamHtml(nodes.slice(h1, p1), c)}</div></details>`);
      p = p1;
    }
    out.push(streamHtml(nodes.slice(p), c));
    return out.filter(Boolean).join('');
  };
  // tiles: each capture tile at its source width share, in its source row; a backdrop image is the tile's cover.
  function tilesHtml(ordered, tiles, ctx, { spans = tileSpans(tiles), sm = null, acc = null } = {}) {
    if (sm) tilesKeep = true;
    const floor = !!slotHint?.ctaFloor; if (floor) ctaFloor = true;
    // Rows stacked in one slot (capture stackedRows) foot their buttons row by row: in a row, two or more tiles that each
    // close on a link the source sets with one bottom edge (hints place, within 6px) put those links at the tile foot.
    const at = !floor && slotHint?.place?.length && new Set(tiles.map((t) => t.row ?? 0)).size > 1 ? matchPlace(ordered, slotHint.place) : null;
    const footed = new Set();
    if (at) for (const r of new Set(tiles.map((t) => t.row ?? 0))) {
      const ends = tiles.filter((t) => (t.row ?? 0) === r).map((t) => [t, ordered[t.range[1] - 1]?.kind === 'cta' ? at[t.range[1] - 1]?.b : null])
        .filter(([, b]) => Number.isFinite(b)).sort((x, y) => x[1] - y[1]);
      for (let a = 0; a < ends.length;) {
        let e = a + 1; while (e < ends.length && ends[e][1] - ends[e - 1][1] <= 6) e += 1;
        if (e - a >= 2) for (const [t] of ends.slice(a, e)) footed.add(t);
        a = e;
      }
    }
    if (footed.size) ctaFloor = true;
    // A band-wide image a cover tile shows is positioned at the tile's column of its row (sliceAt), as a cover card's is.
    const slice = (t) => {
      const im = ordered.slice(...t.range).find((n) => n.kind === 'image'); const row = tiles.filter((x) => (x.row ?? 0) === (t.row ?? 0));
      return im?.backdrop && sliceAt(im, row.indexOf(t), row.length) !== null ? [row.indexOf(t), row.length] : null;
    };
    // Source rows stay rows whatever grid a page's later CSS sets: with two rows or more, a full-width tile spans the
    // line and each row's first tile starts a new one (inline, so a column count set over the module keeps them).
    const rows = new Set(tiles.map((t) => t.row ?? 0)).size > 1;
    const line = (t, k) => (!rows ? [] : t.width >= 0.9 ? ['grid-column: 1 / -1'] : k && (tiles[k - 1].row ?? 0) !== (t.row ?? 0) ? ['grid-column-start: 1'] : []);
    return [
      streamHtml(ordered.slice(0, tiles[0].range[0]), ctx),
      `<div class="tiles${sm ? ' tiles-keep' : ''}${floor ? ' cta-floor' : ''}"${sm ? ` style="--tile-span-sm: ${sm}"` : ''}>${tiles.map((t, k) => coverCard(ordered.slice(...t.range), true, ctx, footed.has(t) ? 'tile cta-foot' : 'tile', [`--tile-span: ${spans[k]}`, ...line(t, k)], acc ? accordionBody(acc, t.range[0]) : streamHtml, slice(t))).join('')}</div>`,
      streamHtml(ordered.slice(tiles.at(-1).range[1]), ctx),
    ].filter(Boolean).join('\n        ');
  }
  // Columns: the mapping's, else the source's at 1440 (hints), else 3 for one card or a multiple of 3, else 2; the source's gutter when known.
  // A kept accordion whose items each sit inside one card (cardAccOk) stays collapsed in its card.
  function cardsHtml(ordered, rep, m, ctx, hint = {}, acc = null) {
    let end = rep.bounds[rep.count];
    const items = Array.from({ length: rep.count }, (_, k) => ordered.slice(rep.bounds[k], rep.bounds[k + 1]));
    // Links right after the run that the source sets in the last card's own column (hints place: a second link under
    // its first) are that card's, not the slot's: the run's period holds one link per card.
    if (hint.place?.length && rep.count >= 2 && !acc?.items?.length) {
      const at = matchPlace(ordered, hint.place);
      const colOf = (k) => at.slice(rep.bounds[k], rep.bounds[k + 1]).find((p) => p && p.col >= 0)?.col;
      const last = colOf(rep.count - 1);
      let j = end;
      if (last !== undefined && colOf(rep.count - 2) !== last) while (ordered[j]?.kind === 'cta' && at[j]?.col === last) j += 1;
      if (j > end) { items[rep.count - 1] = ordered.slice(rep.bounds[rep.count - 1], j); end = j; }
    }
    // Photos set side by side with no gutter (touching card backdrops) measure as one column; imgRow still counts them.
    const across = Math.max(hint.cols?.[1440] || 0, ...Object.values(hint.imgRow || {}).map((r) => r[1440] || 0));
    const src = across >= 1 ? Math.min(across, rep.count) : null;
    const cols = Number.isInteger(m.columns) && m.columns > 0 ? m.columns : src ?? (rep.count === 1 || rep.count % 3 === 0 ? 3 : 2);
    const over = typeof m.layout === 'string' && m.layout.split(/\s+/).includes('overlay');
    const accBody = (a) => accordionBody(acc, a);
    // An li card that is the whole card (no anchor, no accordion in it) gives the card its parts: title, text, icon, link as blocks.
    const unwrap = (it) => (it.length === 1 && isLiCard(it[0]) && !it[0].anchor && !acc?.items?.length ? it[0].children : it);
    const slice = (it, k) => { const im = over && it.find((n) => n.kind === 'image'); return im?.backdrop && sliceAt(im, k % cols, cols) !== null ? [k % cols, cols] : null; };
    const card = (it, k) => coverCard(unwrap(it), over, ctx, 'card', [], accBody(rep.bounds[k]), slice(it, k));
    // An intro the source sets in the first of equal columns, each card in the next cell after it (wrapping to more rows), leads the grid.
    // Buttons the source lines up at the foot of a row of cards (hints ctaFloor) sit at the foot of each card.
    const floor = hint.ctaFloor ? ' cta-floor' : ''; if (floor) ctaFloor = true;
    const per = hint.spans?.length;
    const at = hint.place?.length && rep.start > 0 && per >= 2 && rep.count + 1 >= per && new Set(hint.spans).size === 1 ? matchPlace(ordered, hint.place) : null;
    const lead = at && ordered.slice(0, rep.start).every((_, j) => !at[j] || at[j].col === 0)
      && items.every((it, k) => at.slice(rep.bounds[k], rep.bounds[k + 1]).some(Boolean)
        && at.slice(rep.bounds[k], rep.bounds[k + 1]).every((p) => !p || p.col === (k + 1) % per));
    if (lead) {
      return [
        `<div class="cards${floor}" style="--cards-columns: ${per}${hint.gap ? `; --src-gap: ${hint.gap}px` : ''}"><div class="cards-lead">${streamHtml(ordered.slice(0, rep.start), ctx)}</div>${items.map(card).join('')}</div>`,
        streamHtml(ordered.slice(end), ctx),
      ].filter(Boolean).join('\n        ');
    }
    return [
      streamHtml(ordered.slice(0, rep.start), ctx),
      `<div class="cards${floor}" style="--cards-columns: ${cols}${hint.gap ? `; --src-gap: ${hint.gap}px` : ''}">${items.map(card).join('')}</div>`,
      streamHtml(ordered.slice(end), ctx),
    ].filter(Boolean).join('\n        ');
  }
  // An unmapped stack the source lays out in columns (hints cols ≥ 2): its repeating run as tiles, the source's
  // 12-column spans when there is one per item, else equal spans for the source's column count; phones keep
  // columns only when the source does at 360. Null when the stream has no repeating run.
  let tilesKeep = false; let srcPadded = false; let minHeight = false; let backdropTop = false; let measured = false;
  function hintTiles(ordered, hint) {
    const rep = findRepeat(ordered);
    if (!rep || rep.count < 2) return null;
    const tiles = Array.from({ length: rep.count }, (_, k) => ({ range: [rep.bounds[k], rep.bounds[k + 1]] }));
    const spans = hint.spans?.length === rep.count ? hint.spans : tiles.map(() => Math.max(1, Math.floor(12 / hint.cols[1440])));
    return { tiles, spans, sm: smSpan(hint) };
  }
  // The 12-column span a tile takes on phones when the source keeps its columns at 360 (hints cols[360] ≥ 2), else
  // null: the tiles stack. Capture tiles and hint tiles alike follow the source's own phone layout.
  function smSpan(hint) { return hint?.cols?.[360] >= 2 ? Math.max(1, Math.floor(12 / hint.cols[360])) : null; }
  // Source columns (hints place, spans): each top-level node takes the column its source node sits in (matched by
  // text, an image by asset; an unmatched node takes its neighbour's). Full-width nodes form full runs; between them
  // nodes form column rows, a new row wherever the column steps back (else where the source starts one lower, columns in
  // any order), and every row fills each column.
  // { segs: [{ full: [a, b] } | { cols: [[a, b]…] }], spans, gap } or null.
  let srcColsUsed = false; let srcStack = false; let linkBlock = false; let partLines = false; let srcAt = false; let mediaFill = false; wideUsed = false;
  // Each node's source place: a heading takes a source heading and anything else a non-heading of its text (h), in order
  // where it can; a heading never takes a link (c). null where none matches.
  function matchPlace(ordered, place) {
    let from = 0; const used = new Set(); const boxes = [];
    // A place inside the box of a node already matched in its column, with that node holding text of its key, is that
    // node's inline text (a link in its paragraph).
    const holds = (n, k) => (n.children || []).some((c) => normText(textOf(c)) === k || holds(c, k));
    const inner = (p) => Number.isFinite(p.y) && boxes.some(([u, n]) => u !== p && u.col === p.col && Number.isFinite(u.b) && u.y <= p.y && p.b <= u.b && holds(n, p.k));
    // A node the source places by its heading (an li card's title), not its whole text.
    const headOf = (n) => { for (const c of n.children || []) { const h = c.kind === 'heading' ? c : headOf(c); if (h) return h; } return null; };
    return ordered.map((node) => {
      const own = node.kind === 'image' ? assetKey(node.currentSrc || node.src) : normText(textOf(node));
      if (!own) return null;
      const find = (key, isH) => {
        // The capture cuts a long image address short with "…": that key matches by its prefix.
        const same = (p, q) => !used.has(q) && (p.k === key || (p.k.endsWith('…') && key.startsWith(p.k.slice(0, -1)))) && !!p.h === isH && !inner(p);
        let j = place.findIndex((p, q) => q >= from && same(p, q));
        if (j < 0) j = place.findIndex(same);
        if (j < 0) j = place.findIndex((p, q) => q >= from && !used.has(q) && p.k === key && !(isH && p.c) && !inner(p));
        return j;
      };
      let j = find(own, node.kind === 'heading');
      const head = j < 0 && node.kind !== 'heading' && headOf(node);
      if (head) j = find(normText(textOf(head)), true);
      // A list item the source lays out by its parts (a bold name, then a note) takes its first text part's place.
      const lead = j < 0 && node.kind === 'listItem' && (function first(n) { for (const c of n.children || []) { const t = c.children?.length ? first(c) : normText(c.text || ''); if (t) return t; } return ''; }(node));
      if (lead) j = find(lead, false);
      if (j < 0) return null;
      used.add(j); boxes.push([place[j], node]); from = Math.max(from, j + 1); return place[j];
    });
  }
  function srcCols(ordered, hint, opts = {}) {
    const place = hint.place; const n = hint.spans?.length;
    if (!place?.length || !(n >= 2)) return null;
    const at = matchPlace(ordered, place);
    const yb = at.map((p) => (p && Number.isFinite(p.y) ? p : undefined));
    const col = at.map((p) => (p ? p.col : null));
    for (let k = 1; k < col.length; k++) if (col[k] === null) col[k] = col[k - 1];
    for (let k = col.length - 2; k >= 0; k--) if (col[k] === null) col[k] = col[k + 1];
    if (col.some((c) => c === null)) return null;
    const full = (segs, k) => { const last = segs.at(-1); if (last?.full) last.full[1] = k + 1; else segs.push({ full: [k, k + 1] }); };
    // In stream order: a new row wherever the column steps back to the first.
    const byOrder = () => {
      const segs = [];
      for (let k = 0; k < col.length; k++) {
        if (col[k] === -1) { full(segs, k); continue; }
        const cols = segs.at(-1)?.cols;
        if (cols && col[k] === cols.length - 1) { cols.at(-1)[1] = k + 1; continue; }
        if (cols && col[k] === cols.length) { cols.push([k, k + 1]); continue; }
        if (col[k] !== 0) return null;
        segs.push({ cols: [[k, k + 1]] });
      }
      return segs;
    };
    // By the source's tops: a full row ends where a node starts below all of it, and a row takes its columns in any order.
    const byTop = () => {
      if (!yb.some(Boolean)) return null;
      const segs = []; let row = null;
      for (let k = 0; k < col.length; k++) {
        if (col[k] === -1) { row = null; full(segs, k); continue; }
        const c = col[k]; const done = row && row.cols.filter(Boolean).length === n;
        if (done && yb[k] && yb[k].y >= row.bottom) row = null;
        if (row && row.last === c) row.cols[c][1] = k + 1;
        else if (row && !row.cols[c]) { row.cols[c] = [k, k + 1]; row.last = c; }
        else if (!row || done) { row = { cols: [], bottom: -Infinity, last: c }; row.cols[c] = [k, k + 1]; segs.push(row); }
        else return null;
        if (yb[k]) row.bottom = Math.max(row.bottom, yb[k].b);
      }
      return segs.map((g) => (g.full ? g : { cols: Array.from(g.cols) }));
    };
    const fit = (segs) => {
      if (!segs) return null;
      // A first-column row of links only, after a full row (a lone link under the columns), runs full width.
      for (let k = 1; k < segs.length; k++) {
        const c = segs[k].cols;
        if (c?.length === 1 && ordered.slice(...c[0]).every((x) => x.kind === 'cta') && segs.slice(0, k).some((g) => g.cols?.length === n)) segs[k] = { full: c[0] };
      }
      const rows = segs.filter((g) => g.cols);
      const opens = (c) => c && ordered[c[0]].kind;
      // A grid's last line may hold fewer columns (from the first), each opening as the full line above it does.
      const short = (g, k) => {
        const prev = segs.slice(0, k).findLast((x) => x.cols);
        return k === segs.findLastIndex((x) => x.cols) && prev?.cols.length === n && g.cols.length >= 1 && g.cols.length < n
          && g.cols.every((c, j) => c && opens(c) === opens(prev.cols[j]));
      };
      return rows.length && segs.every((g, k) => !g.cols || (g.cols.length === n && g.cols.every(Boolean)) || short(g, k)) ? { segs, spans: hint.spans, gap: hint.gap } : null;
    };
    // Lines of a grid in the first columns, then one run in the rest the source starts beside its first line (a widget
    // beside image tiles): the lines nest in one column, the run beside them (opts.nest).
    const lines = (segs) => {
      if (!segs || segs.length < 2 || segs.some((g) => !g.cols)) return null;
      const m = segs[0].cols.length; const last = segs.at(-1).cols;
      if (!(m >= 2 && m < n) || last.length !== n || segs.slice(0, -1).some((g) => g.cols.length !== m)) return null;
      const grid = [...segs.slice(0, -1).map((g) => g.cols), last.slice(0, m)];
      if (grid.some((l) => l.some((c) => ordered[c[0]].kind !== ordered[grid[0][0][0]].kind))) return null;
      const ys = (cs, f) => cs.flatMap(([a, b]) => yb.slice(a, b).filter(Boolean).map(f));
      const side = last.slice(m);
      if (!(Math.min(...ys(side, (p) => p.y)) < Math.max(...ys(grid[0], (p) => p.b)))) return null;
      const sum = (xs) => xs.reduce((x, y) => x + y, 0);
      return { segs: [{ nest: { lines: grid, side, spans: hint.spans.slice(0, m) }, spans: [sum(hint.spans.slice(0, m)), ...hint.spans.slice(m)] }], spans: hint.spans, gap: hint.gap };
    };
    // Headed halves side by side (a heading over its own columns, the next half's heading at the same top): one row of
    // the halves in stream order, each over its columns, set in its source column on wide screens.
    const halves = () => {
      const segs = []; let row = null;
      for (let k = 0; k < col.length;) {
        if (col[k] !== -1) return null;
        let e = k + 1; while (e < col.length && col[e] !== -1) e += 1;
        if (e === k + 1 || ordered[k].kind !== 'heading' || !yb[k]) { row = null; full(segs, k); k += 1; continue; }
        const lo = col[k + 1]; const cols = [];
        for (let j = k + 1; j < e; j++) {
          const c = col[j] - lo;
          if (c === cols.length - 1) cols.at(-1)[1] = j + 1; else if (c === cols.length) cols.push([j, j + 1]); else return null;
        }
        const half = { head: [k, k + 1], lo, cols, spans: hint.spans.slice(lo, lo + cols.length), y: yb[k].y };
        if (row && Math.abs(row.halves[0].y - half.y) <= 4) row.halves.push(half); else { row = { halves: [half] }; segs.push(row); }
        k = e;
      }
      for (const g of segs.filter((x) => x.halves)) {
        const by = [...g.halves].sort((x, y) => x.lo - y.lo); let end = 0;
        if (by.length < 2 || by.some((h) => h.lo !== end || !(end += h.cols.length)) || end !== n) return null;
        by.forEach((h, j) => { h.at = j + 1; });
        g.spans = by.map((h) => h.spans.reduce((x, y) => x + y, 0));
      }
      return segs.some((x) => x.halves) ? { segs, spans: hint.spans, gap: hint.gap } : null;
    };
    return fit(byOrder()) || fit(byTop()) || (opts.nest ? lines(byOrder()) : halves());
  }
  // A source row of one line (at most one image per column) its DOM lists neither column by column nor top to bottom
  // (every image of the row before its text):
  // the row's nodes in column order (stable), so each column's run is contiguous. Else the stream as is.
  // No node moves across a tab, accordion, carousel or capture tile range: those ranges index the stream (a tile is a
  // source column of its own, its DOM order already its reading order).
  function colOrder(ordered, hint, behaviour = {}, tiles = null) {
    const place = hint.rows?.place; if (!place?.length) return ordered;
    const { tabs, accordion, carousel } = behaviour || {};
    const cuts = [tabs?.list, ...(tabs?.panels || []), ...(accordion?.items || []).flatMap((it) => [it.head, it.panel]), ...(carousel?.slides || []), ...(Array.isArray(tiles) ? tiles.map((t) => t?.range) : [])].flat().filter(Number.isInteger);
    const crosses = (a, e) => cuts.some((c) => c > a && c <= e);
    let ps = matchPlace(ordered, place); let out = null;
    const inRow = (p, r) => p && p.r === r && p.col >= 0 && Number.isFinite(p.y);
    // Full-width nodes the source sets below a row (a quote's byline) but the DOM lists inside it follow the row.
    for (let a = 0; a < ordered.length; a++) {
      const r = ps[a]?.r; if (!inRow(ps[a], r)) continue;
      const e = ps.findLastIndex((p) => inRow(p, r)); const mid = [];
      for (let k = a; k <= e; k++) if (!inRow(ps[k], r)) mid.push(k);
      const bottom = Math.max(...ps.slice(a, e + 1).filter((p) => inRow(p, r)).map((p) => p.b));
      // A row whose DOM is column by column (each column's run contiguous) reads in DOM order: a link between two
      // columns' runs ends the column before it (a card's link), not a full-width line below the row.
      const cols = ps.slice(a, e + 1).filter((p) => inRow(p, r)).map((p) => p.col);
      const byCol = new Set(cols).size >= 2 && cols.every((c, j) => !j || c === cols[j - 1] || !cols.slice(0, j).includes(c));
      const cardLink = byCol && mid.every((k) => ordered[k].kind === 'cta') && mid.every((k) => k < e && ps[k - 1]?.col !== ps[e]?.col);
      if (mid.length && !cardLink && mid.every((k) => ps[k]?.col === -1 && ps[k].y >= bottom) && !crosses(a, e)) {
        const idx = [...Array(e - a + 1).keys()].map((j) => a + j); const order = [...idx.filter((k) => !mid.includes(k)), ...mid];
        out ||= [...ordered]; const o0 = order.map((k) => out[k]); const p0 = order.map((k) => ps[k]);
        ps = [...ps]; o0.forEach((n, j) => { out[a + j] = n; ps[a + j] = p0[j]; });
      }
      a = e;
    }
    ordered = out || ordered;
    for (let a = 0; a < ordered.length;) {
      const r = ps[a]?.r; let b = a + 1;
      if (!(r >= 0) || !inRow(ps[a], r)) { a = b; continue; }
      while (b < ordered.length && inRow(ps[b], r)) b += 1;
      const run = ps.slice(a, b).map((p, j) => [ordered[a + j], p]);
      const colMajor = run.every(([, p], j) => !j || p.col >= run[j - 1][1].col);
      const rowMajor = run.every(([, p], j) => !j || p.y >= run[j - 1][1].y);
      // A column holding two images is a grid of several lines, its DOM already row by row.
      const imgs = run.filter(([n]) => n.kind === 'image').map(([, p]) => p.col);
      // So is a run over two lines of its region (rows of the same columns: a zig-zag, text | image then image | text).
      const lns = new Set(run.map(([, p]) => p.ln).filter(Number.isInteger));
      const oneLine = imgs.length === new Set(imgs).size && lns.size <= 1;
      // Two or more text columns whose runs are already contiguous (a row the source reorders with CSS, its DOM column by
      // column): the DOM is the reading order and stays (the content gate reads it).
      const contiguous = run.every(([, p], j) => !j || p.col === run[j - 1][1].col || !run.slice(0, j).some(([, q]) => q.col === p.col));
      const texts = new Set(run.filter(([n]) => n.kind !== 'image').map(([, p]) => p.col)).size >= 2;
      if (!colMajor && !rowMajor && oneLine && !(contiguous && texts) && !crosses(a, b - 1)) { out ||= [...ordered]; [...run].sort((x, y) => x[1].col - y[1].col).forEach(([n], j) => { out[a + j] = n; }); }
      a = b;
    }
    return out || ordered;
  }
  // Rows of different shapes (hints rows): the stream cut where its source region changes, each region's run in that
  // region's columns (srcCols) when they hold, else full width. null when no run holds columns.
  // Where a contained photo band's rows start wholly below its photo (hints rows): the index of the first node of the
  // first such row, or -1 when none does or what follows it is not all in rows.
  function bandUnder(ordered, hint) {
    const photo = ordered.findIndex((n) => n.kind === 'image');
    if (photo < 0 || ordered[photo].bleed !== false || !hint.rows?.place?.length) return -1;
    const at = matchPlace(ordered, hint.rows.place);
    const bottom = at[photo]?.b;
    if (!Number.isFinite(bottom)) return -1;
    const k = at.findIndex((p, i) => i > photo && p && p.r >= 0 && p.y >= bottom);
    return k > photo + 1 && at.slice(k).every((p) => !p || (p.r >= 0 && p.y >= bottom)) ? k : -1;
  }
  function rowCols(ordered, hint) {
    const rows = hint.rows;
    if (!rows?.place?.length || !rows.shapes?.length) return null;
    const r = matchPlace(ordered, rows.place).map((p) => (p ? p.r : null));
    for (let k = 1; k < r.length; k++) if (r[k] === null) r[k] = r[k - 1];
    for (let k = r.length - 2; k >= 0; k--) if (r[k] === null) r[k] = r[k + 1];
    if (r.some((x) => x === null)) return null;
    const segs = []; let any = false;
    const full = (a, b) => { const last = segs.at(-1); if (last?.full && last.full[1] === a) last.full[1] = b; else segs.push({ full: [a, b] }); };
    for (let a = 0; a < r.length;) {
      let b = a + 1; while (b < r.length && r[b] === r[a]) b += 1;
      const sh = rows.shapes[r[a]];
      const sc = r[a] >= 0 && sh ? srcCols(ordered.slice(a, b), { place: rows.place.filter((p) => p.r === r[a]), spans: sh.spans, gap: sh.gap }, { nest: true }) : null;
      if (!sc) full(a, b);
      else {
        any = true;
        for (const g of sc.segs) {
          const sh2 = ([x, y]) => [x + a, y + a];
          if (g.full) full(g.full[0] + a, g.full[1] + a);
          else if (g.nest) segs.push({ nest: { lines: g.nest.lines.map((l) => l.map(sh2)), side: g.nest.side.map(sh2), spans: g.nest.spans }, spans: g.spans, gap: sc.gap });
          else segs.push({ cols: g.cols.map(([x, y]) => [x + a, y + a]), spans: sc.spans, gap: sc.gap });
        }
      }
      a = b;
    }
    return any ? { segs, spans: null, gap: null } : null;
  }
  // A stream in the source's columns (srcCols) when they hold, else as a stream: the rows around kept tabs or an accordion.
  const colsHtml = (nodes, ctx) => {
    const sc = srcCols(nodes, slotHint);
    return sc ? srcColsHtml(nodes, sc, ctx) : streamHtml(nodes, ctx);
  };
  function srcColsHtml(nodes, sc, ctx) {
    srcColsUsed = true;
    const style = (g) => { const sp = g.spans || sc.spans; const gap = g.gap ?? sc.gap; return `--src-cols: ${sp.map((n) => `${n}fr`).join(' ')}${gap ? `; --src-gap: ${gap}px` : ''}`; };
    // An overlay column that stacks several tiles (each opening on the image the source sets its text on) is one card per tile.
    const stack = (ns) => { const at = ns.flatMap((n, j) => (n.kind === 'image' && n.backdrop ? [j] : [])); return at.length >= 2 && at[0] === 0 ? at.map((j, k) => ns.slice(j, at[k + 1] ?? ns.length)) : null; };
    // An li card that is one link around a title and text keeps them blocks inside the link; a dialog trigger covers the card.
    const liCol = (li) => {
      const lk = li.children.length === 1 && li.children[0].kind === 'cta' && li.children[0].children?.some((c) => c.kind === 'heading') ? li.children[0] : null;
      if (!lk) return coverCard(li.children, sc.over, ctx, 'src-col card');
      linkBlock = true;
      const body = streamHtml(lk.children, { ...ctx, card: true });
      if (!dialogFor.has(lk)) return `<a class="src-col card link-block" href="${url(lk)}">${body}</a>`;
      const label = esc(textOf(lk.children.find((c) => c.kind === 'heading')));
      return `<div class="src-col card link-block">${body}${opener(lk, 'link-block-hit').replace(/>$/, ` aria-label="${label}">`)}</button></div>`;
    };
    // A list item that is one link whose text parts the source sets on their own lines (a bold name over its note).
    const lines = (n) => {
      const parts = n?.kind === 'listItem' && n.children?.length === 1 && n.children[0].kind === 'cta' ? n.children[0].children || [] : [];
      if (parts.length < 2 || parts.some((c) => c.kind !== 'text')) return false;
      const ys = parts.map((c) => slotHint?.place?.find((p) => p.k === normText(c.text))?.y);
      return ys.every(Number.isFinite) && new Set(ys).size === ys.length;
    };
    const col = ([a, b]) => {
      // A column that is one li card (title, text, icon, link) is that card, its parts as the card body.
      if (b - a === 1 && isLiCard(nodes[a]) && !nodes[a].anchor) return liCol(nodes[a]);
      if (b - a === 1 && lines(nodes[a])) { partLines = true; return `<div class="src-col lines">${streamHtml(nodes.slice(a, b), ctx)}</div>`; }
      if (!sc.over) return `<div class="src-col">${streamHtml(nodes.slice(a, b), ctx)}</div>`;
      const tiles = stack(nodes.slice(a, b));
      if (!tiles) return coverCard(nodes.slice(a, b), true, ctx, 'src-col');
      srcStack = true;
      return `<div class="src-col src-stack">${tiles.map((t) => coverCard(t, true, ctx, 'card')).join('')}</div>`;
    };
    const nest = (g) => `<div class="src-col">${g.nest.lines.map((l) => `<div class="src-cols" style="${style({ spans: g.nest.spans, gap: g.gap })}">${l.map(col).join('')}</div>`).join('\n        ')}</div>`
      + g.nest.side.map(([a, b]) => `<div class="src-col">${streamHtml(nodes.slice(a, b), ctx)}</div>`).join('');
    const half = (h) => { srcAt = true; return `<div class="src-col at" style="--src-at: ${h.at}">${streamHtml(nodes.slice(...h.head), ctx)}<div class="src-cols" style="${style({ spans: h.spans })}">${h.cols.map(col).join('')}</div></div>`; };
    // Columns the source's DOM lists in another order than it shows them (CSS order, row-reverse) stay in DOM order (the
    // reading order the content gate compares), each placed at its column with order.
    const ordered = (cols) => {
      const dom = cols.map((r, k) => [r, k]).sort((x, y) => x[0][0] - y[0][0]);
      const texts = cols.filter(([a, b]) => nodes.slice(a, b).some((n) => n.kind !== 'image')).length >= 2;
      if (!texts || dom.every(([, k], j) => k === j)) return cols.map(col).join('');
      return dom.map(([r, k]) => col(r).replace(/^<(div|a)\b([^>]*?)( style="([^"]*)")?>/, (all, t, attrs, st, v) => `<${t}${attrs} style="order: ${k + 1}${v ? `; ${v}` : ''}">`)).join('');
    };
    return sc.segs.map((g) => (g.full ? streamHtml(nodes.slice(...g.full), ctx)
      : `<div class="src-cols" style="${style(g)}">${g.nest ? nest(g) : g.halves ? g.halves.map(half).join('') : ordered(g.cols)}</div>`))
      .filter(Boolean).join('\n        ');
  }
  const tabsOk = (tabs) => tabs?.panels?.length === tabs?.labels?.length && tabs.panels.every(Array.isArray);
  // A cards layout with no repeating run: the last li card, or last image with text after it, is one card (it and what follows);
  // the nodes before it stay the slot's intro — a section's copy, then its one teaser card.
  const lastCard = (ordered) => {
    const k = ordered.findLastIndex((n) => n.kind === 'image' || isLiCard(n));
    if (k < 0) return null;
    // An li card carries its own heading and text; an image needs text after it.
    if (!isLiCard(ordered[k]) && !ordered.slice(k + 1).some((n) => ['heading', 'paragraph', 'text'].includes(n.kind))) return null;
    return { start: k, period: ordered.length - k, count: 1, bounds: [k, ordered.length] };
  };
  // A kept dialog's trigger: the captured top-level node when it is a link or button text, else the first one in it.
  const triggerOf = (n) => {
    if (!n) return null;
    if (n.kind === 'cta' || (n.kind === 'text' && (n.parentTag === 'button' || n.inButton))) return n;
    for (const c of n.children || []) { const t = triggerOf(c); if (t) return t; }
    return null;
  };
  // Each kept dialog renders after the slot's content as a native <dialog> of its captured content, labelled by its
  // first heading (or the captured title), with a close button; Esc closes it natively.
  function dialogsHtml(s, sid) {
    dialogFor.clear();
    const items = [];
    (s.behaviour.dialog.items || []).forEach((d, k) => {
      // The captured trigger index can land on a sibling (an image); the link whose href names the dialog is the trigger then.
      const linkTo = (n) => (n.kind === 'cta' && d.id && n.href === `#${d.id}` ? n : (n.children || []).map(linkTo).find(Boolean) || null);
      const t = triggerOf(s.ordered[d.trigger]) || s.ordered.map(linkTo).find(Boolean);
      if (!t || !Array.isArray(d.parts) || !d.parts.length) { warnings.push(`${sid}: dialog ${d.id || k} kept but the capture has no trigger or content for it — its link stays a link`); return; }
      const id = String(d.id || '').replace(/[^A-Za-z0-9_-]/g, '') || `${sid}-dialog-${k}`;
      dialogFor.set(t, id); items.push({ id, d });
    });
    return () => items.map(({ id, d }) => {
      let body = streamHtml(unclaimedControls(d.parts), { band: false, split: false, bandImage: null, buttons: 0 });
      const titled = /<(h[1-6]) class="heading[ "]/.test(body);
      body = body.replace(/<(h[1-6]) class="heading([^"]*)"/, `<$1 class="heading$2" id="${id}-title"`);
      return `<dialog id="${id}" ${titled ? `aria-labelledby="${id}-title"` : `aria-label="${esc(d.title || 'Dialog')}"`}><button type="button" class="dialog-close" aria-label="Close"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2"/></svg></button><div class="dialog-body">${body}</div></dialog>`;
    }).join('');
  }
  const sections = model.sections.map((s, i) => {
    const m = pageMap.slots?.[s.slot] || {};
    const hint = hints?.[s.slot] || {};
    slotMedia = new Set(hint.media || []); slotDisplay = new Set(hint.display || []); slotSize = hint.size || {}; slotHint = hint; slotMeasure = s.measure > 0 ? s.measure : null;
    slotWide = new Set();
    const srcOrdered = s.ordered;
    { const o = colOrder(s.ordered, hint, s.behaviour, s.tiles); if (o !== s.ordered) s = { ...s, ordered: o }; }
    const sid = s.slot || `s${String(i + 1).padStart(2, '0')}`;
    const keep = new Set((typeof m.behaviour === 'string' ? m.behaviour.trim().split(/\s+/) : []).filter((b) => {
      if (s.behaviour?.[b]) return true;
      if (b) warnings.push(`${sid}: behaviour "${b}" but the content model records none — ignored`);
      return false;
    }));
    // A captured dialog is kept without the mapping naming it: it can never be dropped (--check), so a hands-off run
    // never loses one to a mapping that forgot it.
    if (s.behaviour?.dialog?.items?.length) keep.add('dialog');
    // The last occurrences of text the source shows only at desktop (hints wide) hide on phones, when they are one run the
    // source follows with a link to the rest (articles past the first, then "Read more"); a kept behaviour shows its own.
    if (hint.wide && !keep.size) {
      const left = { ...hint.wide }; const at = [];
      for (let k = s.ordered.length - 1; k >= 0; k--) { const t = normText(textOf(s.ordered[k])); if (left[t] > 0) { left[t] -= 1; at.unshift(k); } }
      const linkAfter = at.length && s.ordered.slice(at[at.length - 1] + 1).some((n) => n.kind === 'cta' || n.children?.some((c) => c.kind === 'cta'));
      if (linkAfter && at.every((k, j) => !j || k === at[j - 1] + 1)) slotWide = new Set(at.map((k) => s.ordered[k]));
    }
    // Detail lines the source shows under each linked title at desktop and folds on phones (a "Details" toggle) hide
    // there too, outside any kept behaviour's own items.
    if (hint.wide && !slotWide.size) {
      const inBehaviour = new Set();
      const spans = (o) => { if (Array.isArray(o) && o.length === 2 && o.every(Number.isInteger)) { for (let k = o[0]; k < o[1]; k++) inBehaviour.add(srcOrdered[k]); } else if (o && typeof o === 'object') Object.values(o).forEach(spans); };
      for (const b of keep) spans(s.behaviour[b]);
      const left = { ...hint.wide }; const at = [];
      s.ordered.forEach((n, k) => { const t = normText(textOf(n)); if (left[t] > 0 && !inBehaviour.has(n)) { left[t] -= 1; at.push(k); } });
      const linkedTitle = (n) => n?.kind === 'heading' && n.children?.some((c) => c.kind === 'cta');
      const runs = at.filter((k, j) => !j || k !== at[j - 1] + 1);
      if (runs.length > 1 && runs.every((k) => linkedTitle(s.ordered[k - 1]))) slotWide = new Set(at.map((k) => s.ordered[k]));
    }
    // A kept accordion or tabs leaves the source's image-and-text pair no room beside the text: an unmapped split
    // stacks, its pair in the source's columns around the behaviour, and no tile guess takes the behaviour's items.
    const pairStack = !m.layout && defaultLayout(s) === 'split' && ['accordion', 'tabs'].some((b) => keep.has(b));
    const auto = m.layout ? null : pairStack ? 'stack' : defaultLayout(s);
    // A stack, split or grid-2 the source lays out in column rows renders in those columns (layout-columns); the
    // measured columns win over a repeat guess (hint tiles) unless the source keeps columns on phones, which only tiles do.
    const tileFirst = auto === 'stack' && !pairStack && hint.cols?.[1440] >= 2 && hint.cols?.[360] >= 2;
    let hTiles = tileFirst ? hintTiles(s.ordered, hint) : null;
    const flat = (m.layout || (hTiles ? 'tiles' : auto)).split(/\s+/).every((l) => ['stack', 'split', 'grid-2'].includes(l)) && !['tabs', 'accordion', 'carousel'].some((b) => keep.has(b));
    // A cards slot the source lays out as images beside their text (each row an image-only column and a column with no image) renders in those rows.
    const besides = (c) => c?.segs.some((g) => g.cols) && c.segs.filter((g) => g.cols).every((g) => g.cols.some((r) => s.ordered.slice(...r).every((x) => x.kind === 'image'))
      && g.cols.some((r) => !s.ordered.slice(...r).some((x) => x.kind === 'image'))) ? c : null;
    // Cards of unequal length repeat nowhere: the source's columns are the cards when every column opens the same way.
    const open = (r) => `${s.ordered[r[0]].kind}:${s.ordered[r[0]].level || ''}`;
    const alike = (c) => (c?.segs.filter((g) => g.cols).every((g) => g.cols.every((r) => open(r) === open(g.cols[0]) && /^(image|heading):/.test(open(r)))) ? c : null);
    // A cards slot whose source rows differ in column count (hints rows) renders each row in its own columns; with overlay,
    // a column whose image the source sets its text on is an overlay card.
    const cardLayout = (m.layout || '').split(/\s+/);
    const mixed = new Set((hint.rows?.shapes || []).map((x) => x.spans.length)).size >= 2;
    const cardRows = cardLayout.includes('cards') && mixed && !['tabs', 'accordion', 'carousel'].some((b) => keep.has(b)) ? rowCols(s.ordered, hint) : null;
    if (cardRows) cardRows.over = cardLayout.includes('overlay');
    // A cards slot falls back to its rows (hints rows), which place a note under the columns full width.
    const sc = flat ? srcCols(s.ordered, hint) || rowCols(s.ordered, hint)
      : m.layout === 'cards' && !['tabs', 'accordion', 'carousel'].some((b) => keep.has(b))
        ? besides(srcCols(s.ordered, hint)) || cardRows || besides(rowCols(s.ordered, hint)) || alike(findRepeat(s.ordered) ? null : srcCols(s.ordered, hint)) : cardRows;
    if (!sc && !tileFirst && auto === 'stack' && !pairStack && !keep.has('tabs') && hint.cols?.[1440] >= 2) hTiles = hintTiles(s.ordered, hint);
    // Mapped tiles the capture records none for (no capture tiles): the source's measured columns (hints cols) place the
    // repeating run, as an unmapped stack's would; without them the slot stacks, with a warning.
    const mappedTiles = String(m.layout || '').split(/\s+/).includes('tiles') && !tilesOk(s.tiles, s.ordered.length);
    if (mappedTiles && !hTiles && hint.cols?.[1440] >= 2) hTiles = hintTiles(s.ordered, hint);
    const base = (m.layout || (hTiles ? 'tiles' : auto)).split(/\s+/);
    let layout = sc ? ['columns'] : base;
    // A media-band paints the slot's first image behind the whole band only when the image is the band's: nothing but
    // headings before it, or a backdrop at least 0.6 × the source band's height. An image the source sets mid-slot (a
    // photo or quote panel inside a wrapper band kept whole) leaves the slot a stack, where a backdrop image is a cover
    // panel holding only the text after it (inlineCover); a band-wide cover would stretch it behind every node.
    let inlineCover = null;
    if (layout.includes('media-band')) {
      const k = s.ordered.findIndex((n) => n.kind === 'image'); const im = s.ordered[k];
      const paints = im?.backdrop && im.height > 0 && hint.minH?.[1440] > 0 && im.height >= 0.6 * hint.minH[1440];
      if (k > 0 && !s.ordered.slice(0, k).every((n) => n.kind === 'heading') && !paints) {
        warnings.push(`${sid}: media-band, but the slot's first image sits mid-slot (node ${k}) — rendered as a stack`);
        layout = layout.filter((l) => l !== 'media-band' && l !== 'overlay'); if (!layout.length) layout = ['stack'];
        if (im.backdrop) inlineCover = im;
      }
    }
    const ctx = { band: layout.includes('media-band'), split: layout.includes('split'), bandImage: null, buttons: 0, inlineCover };
    // A slot with no image of its own whose source band is painted by a photo (hints bgSrc) keeps it as a scrimmed backdrop.
    const hasImg = (ns) => ns.some((n) => n.kind === 'image' || hasImg(n.children || []));
    const backdrop = hint.bgSrc && !ctx.band && !ctx.split && !hasImg(s.ordered) ? hint.bgSrc : null;
    // A split's data table and what follows it go full width below the image and its text (.split-below).
    const imgAt = s.ordered.findIndex((n) => n.kind === 'image');
    const cut = ctx.split && imgAt >= 0 ? s.ordered.findIndex((n, k) => k > imgAt && Number.isInteger(n.cell?.table)) : -1;
    let inner; let below = ''; let headHtml = ''; let cardAcc = null; let tileAcc = null; let bandBelowHere = false;
    // Kept dialogs mark their triggers before the slot renders, and render after it.
    const dialogs = keep.has('dialog') ? dialogsHtml(s, sid) : null;
    if (!dialogs) dialogFor.clear();
    // A control (href="#" / role=button anchor, content-model.md § ctas) no kept dialog opens is its text: never a link
    // to "#". Indices and the claimed triggers keep their identity.
    s = { ...s, ordered: unclaimedControls(s.ordered, dialogFor) };
    // Kept tabs with a cards layout stay tabs; each panel's repeat becomes its grid (tabsHtml).
    const cardTabs = layout.includes('cards') && keep.has('tabs') && tabsOk(s.behaviour.tabs);
    const tiled = layout.includes('tiles') && (!!hTiles || tilesOk(s.tiles, s.ordered.length));
    if (layout.includes('tiles') && !tiled) warnings.push(`${sid}: layout "tiles" but the capture records no tiles — rendered as a stack`);
    // The nodes the source sets full width before the cards (hints place, col -1) are the slot's intro, never card 1.
    const cardRep = (r) => {
      if (!r || !hint.place?.length) return r;
      const at = matchPlace(s.ordered, hint.place);
      let lead = 0; while (at[lead]?.col === -1) lead += 1;
      const after = r.start < lead ? findRepeat(s.ordered.slice(lead)) : null;
      return after?.start === 0 && after.count >= 2 ? { ...after, start: lead, bounds: after.bounds.map((b) => b + lead) } : r;
    };
    let rep = layout.includes('cards') && !cardTabs && !tiled ? cardRep(findRepeat(s.ordered) ?? lastCard(s.ordered)) : null;
    // A stack whose kept accordion items each head their own source column (hints place) renders as cards, each item in its card.
    const inCards = (acc, r) => acc.items.every((it) => r.bounds.some((a, k) => k < r.count && it.head[0] >= a && it.panel[1] <= r.bounds[k + 1]));
    if (!rep && !sc && !tiled && keep.has('accordion') && base.every((l) => l === 'stack') && hint.cols?.[1440] >= 2 && hint.place?.length) {
      const acc = s.behaviour.accordion; const at = matchPlace(s.ordered, hint.place);
      const cols = acc && accordionOk(acc, s.ordered.length) ? acc.items.map((it) => at[it.head[0]]?.col) : [];
      const r = cols.length >= 2 && cols.every((c) => c >= 0) && new Set(cols).size === cols.length ? cardRep(findRepeat(s.ordered)) : null;
      if (r && inCards(acc, r)) { rep = r; layout = ['cards']; }
    }
    // A kept carousel stays a carousel over any layout: its slides are the source's own (spec: carousels always kept).
    const car = keep.has('carousel') ? s.behaviour.carousel : null;
    if (car && !carouselOk(car, s.ordered.length)) {
      warnings.push(`${sid}: carousel kept but the capture has fewer than 2 slides — rendered as a stack`);
      keep.delete('carousel');
    }
    if (keep.has('carousel')) {
      inner = carouselHtml(s, car, ctx);
    } else if (sc) {
      inner = srcColsHtml(s.ordered, sc, ctx);
    } else if (tiled) {
      // Capture tiles the source turns into tabs on a phone (hints tabsSm): columns at desktop, tabs below 900px.
      const phoneTabs = !hTiles && hint.tabsSm?.length === s.tiles.length && tilesOk(s.tiles, s.ordered.length);
      if (phoneTabs) used.tabs = true;
      // A kept accordion whose items each sit inside one tile stays collapsed in its tile.
      const acc = keep.has('accordion') ? s.behaviour.accordion : null; const tl = hTiles ? hTiles.tiles : s.tiles;
      tileAcc = acc && accordionOk(acc, s.ordered.length) && acc.items.every((it) => tl.some((t) => it.head[0] >= t.range[0] && it.panel[1] <= t.range[1])) ? acc : null;
      if (acc && !tileAcc && !phoneTabs && keep.delete('accordion')) warnings.push(`${sid}: accordion kept but an item spans tiles — rendered as tiles`);
      inner = hTiles ? tilesHtml(s.ordered, hTiles.tiles, ctx, { ...hTiles, acc: tileAcc })
        : phoneTabs ? tabsHtml(s, { labels: hint.tabsSm, panels: s.tiles.map((t) => t.range), visible: false, columns: s.tiles.length, row: true }, ctx, sid)
          : tilesHtml(s.ordered, s.tiles, ctx, { sm: smSpan(hint), acc: tileAcc });
    } else if (rep) {
      const acc = keep.has('accordion') ? s.behaviour.accordion : null;
      cardAcc = acc && accordionOk(acc, s.ordered.length) && inCards(acc, rep) ? acc : null;
      inner = cardsHtml(s.ordered, rep, m, ctx, hint, cardAcc);
    } else {
      if (layout.includes('cards') && !cardTabs) warnings.push(`${s.slot}: layout "cards" but no repeating run in the stream — rendered as a stack`);
      const tabs = keep.has('tabs') ? s.behaviour.tabs : null;
      if (tabs && !tabsOk(tabs)) {
        warnings.push(`${sid}: tabs kept but the capture has no stream range for every panel — rendered as a stack`);
        keep.delete('tabs');
      }
      if (keep.has('tabs') && keep.delete('accordion')) warnings.push(`${sid}: tabs and accordion both kept — rendered as tabs`);
      const acc = keep.has('accordion') ? s.behaviour.accordion : null;
      if (acc && !accordionOk(acc, s.ordered.length)) {
        warnings.push(`${sid}: accordion kept but the capture has no header and panel range for every item — rendered as a stack`);
        keep.delete('accordion');
      }
      if (keep.has('tabs')) inner = tabsHtml(s, tabs, ctx, sid, cardTabs ? m : null);
      else if (keep.has('accordion')) inner = accordionHtml(s, acc, ctx);
      else {
        // A split whose image follows only headings: the headings head the whole split, above the image and its text.
        // A slot whose capture records parts: only its first media part goes beside the image; the flow before it heads
        // the split and the flow after it goes below, both full width — the source keeps them out of the pair.
        const pair = ctx.split ? (s.parts || []).filter((p) => p.kind === 'media') : [];
        if (pair.length > 1) warnings.push(`${sid}: split, but the source has ${pair.length} image-and-text pairs in this slot — only the first is beside its text; split the slot in the mapping`);
        const [pa, pb] = pair[0]?.range || [0, s.ordered.length];
        const headN = pa || (ctx.split && imgAt > 0 && s.ordered.slice(0, imgAt).every((n) => n.kind === 'heading') ? imgAt : 0);
        const full = (nodes) => { const was = [ctx.split, ctx.band]; ctx.split = false; ctx.band = false; try { return streamHtml(nodes, ctx); } finally { [ctx.split, ctx.band] = was; } };
        if (headN) { splitHead = true; headHtml = `<div class="split-head">${full(s.ordered.slice(0, headN))}</div>`; }
        const end = cut > headN && cut < pb ? cut : pb;
        // A contained photo band whose row columns the source sets wholly below the photo: those rows go after the band (.band-below).
        const under = ctx.band && !ctx.split && !headN && end === s.ordered.length ? bandUnder(s.ordered, hint) : -1;
        inner = streamHtml(s.ordered.slice(headN, under > 0 ? under : end), ctx);
        if (under > 0) { bandBelow = true; bandBelowHere = true; const rest = s.ordered.slice(under); const rc = rowCols(rest, hint); const was = ctx.band; ctx.band = false; try { below = rc ? srcColsHtml(rest, rc, ctx) : streamHtml(rest, ctx); } finally { ctx.band = was; } }
        else if (end < s.ordered.length) below = full(s.ordered.slice(end));
      }
    }
    if (rep && keep.delete('tabs')) warnings.push(`${sid}: tabs kept but the layout is cards — rendered as cards`);
    if (rep && !cardAcc && keep.delete('accordion')) warnings.push(`${sid}: accordion kept but the layout is cards — rendered as cards`);
    if (dialogs) { const html = dialogs(); dialogFor.clear(); if (html) inner += `\n        ${html}`; else keep.delete('dialog'); }
    for (const b of keep) used[b] = true;
    const tray = keep.has('tray');
    // The tray's toggle is named by the slot's first heading: its own id when it has one (an in-page link target),
    // else <sid>-title.
    let trayTitle = null;
    if (tray) {
      inner = inner.replace(/<(h[1-6])((?:\s+id="[^"]*")?) class="heading([^"]*)"/, (all, lv, idAttr, more) => {
        trayTitle = idAttr ? idAttr.match(/id="([^"]*)"/)[1] : `${sid}-title`;
        return idAttr ? all : `<${lv} class="heading${more}" id="${trayTitle}"`;
      });
    }
    const head = s.ordered.find((n) => n.kind === 'heading');
    if (head && embedAfter.has(String(head.text || '').trim().toLowerCase())) inner += '\n        <div class="embed-placeholder" aria-hidden="true"></div>';
    if (layout.includes('overlay') && !has('--palette-overlay')) warnings.push(`${s.slot}: overlay but the donor has no palette.overlay — the scrim takes palette.darkBandBg`);
    const TONES = ['dark', 'light', 'accent'];
    const tone = TONES.includes(m.tone) ? m.tone : m.tone !== undefined ? null : TONES.includes(s.tone) ? s.tone : TONES.includes(hint.tone) ? hint.tone : null;
    if (m.tone && !tone) warnings.push(`${s.slot}: unknown tone "${m.tone}" (dark | light | accent) — ignored`);
    const role = ['display', 'h2', 'h3', 'h4'].includes(m.heading) ? m.heading : null;
    if (m.heading && !role) warnings.push(`${s.slot}: unknown heading "${m.heading}" (display | h2 | h3 | h4) — ignored`);
    if (role && role !== 'display' && !has(`--type-${role}-font-size`)) warnings.push(`${s.slot}: heading "${role}" but the donor has no type.${role} — rendered as display`);
    const inset = typeof m.inset === 'string' && /^\d+(\.\d+)?(px|rem|%)$/.test(m.inset) ? m.inset : null;
    if (m.inset && !inset) warnings.push(`${s.slot}: inset "${m.inset}" is not a length (px | rem | %) — ignored`);
    const split = typeof m.split === 'string' && /^(\d+(\.\d+)?(px|fr|%) ?){2}$/.test(m.split.trim()) ? m.split.trim() : null;
    if (m.split && !split) warnings.push(`${s.slot}: split "${m.split}" is not two column tracks (px | fr | %) — ignored`);
    const contained = ctx.band && ctx.bandImage?.bleed === false;
    const pl = ctx.band ? placeOf(ctx.bandImage) : { cls: [], vars: [] };
    const vars = [...(inset ? [`--band-inset: ${inset}`] : []), ...(split ? [`--split-columns: ${split}`] : []),
      ...(tray ? [`--tray-height: ${s.behaviour.tray.height}px`] : []), ...(keep.has('scroll') ? [`--scroll-max: ${s.behaviour.scroll.maxHeight}px`] : []),
      ...((contained || pl.cls.length) && ctx.bandImage.height ? [`--media-height: ${ctx.bandImage.height}px`] : []), ...pl.vars];
    // A band the source fills with a background image or gradient keeps the source's height at each width.
    const minH = hint.bgMedia && hint.minH?.[1440] > 0 ? hint.minH : null;
    // A phone strip photo sits above the text: a backdrop, or an overlay band's own full-bleed image.
    const ownTop = ctx.band && layout.includes('overlay') && ctx.bandImage && !contained;
    const bgTop = (backdrop || ownTop) && hint.bgTop?.w > 0 && hint.bgTop?.h > 0 ? hint.bgTop : null;
    if (bgTop) { backdropTop = true; vars.push(`--backdrop-ratio: ${bgTop.w} / ${bgTop.h}`); }
    // A single text column the source centres narrow keeps its share of the width (hint measure) at desktop; so do cards it sets one across.
    const oneAcross = layout.includes('cards') && hint.cols?.[1440] === 1 && !(m.columns > 1);
    // A carousel of cover slides spans the band: the source's text measure is the slide panel's (place width), not the band's.
    const measure = /^\d+%$/.test(hint.measure || '') && !ctx.split && !ctx.coverTrack && (oneAcross || !layout.some((l) => /cards|tiles|split|columns/.test(l))) ? hint.measure : null;
    if (measure) { measured = true; vars.push(`--src-measure: ${measure}`); }
    // A plain band takes the source's space above and below its content (hint inset) on the 8px grid; the CSS keeps it
    // within twice the kit's. A band painted with an image keeps the kit's: it keeps the source's height already.
    const srcPad = hint.inset?.[1440] && !minH && !backdrop && !(ctx.band && layout.includes('overlay')) ? hint.inset : null;
    const grid = (n) => `${Math.round(n / 8) * 8}px`;
    if (srcPad) { srcPadded = true; vars.push(`--src-pt: ${grid(srcPad[1440][0])}`, `--src-pb: ${grid(srcPad[1440][1])}`, ...(srcPad[360] ? [`--src-pt-sm: ${grid(srcPad[360][0])}`, `--src-pb-sm: ${grid(srcPad[360][1])}`] : [])); }
    if (minH) { minHeight = true; vars.push(`--band-min-h: ${Math.round(minH[1440])}px`, ...(minH[360] > 0 ? [`--band-min-h-sm: ${Math.round(minH[360])}px`] : [])); }
    const cls = ['band', ...layout.map((l) => `layout-${l}`), ...(backdrop ? ['layout-media-band', 'layout-overlay'] : []), ...(bgTop ? ['backdrop-top'] : []), `width-${m.width || 'narrow'}`, ...(tone ? [`tone-${tone}`] : []), ...(role ? [`heading-${role}`] : []), ...(inset ? ['inset'] : []),
      ...(tray ? ['tray'] : []), ...(keep.has('scroll') ? ['scroll'] : []), ...(minH ? ['min-h'] : []), ...(srcPad ? ['src-pad'] : []), ...(measure ? ['measure'] : []), ...(s.align === 'center' ? ['align-center'] : []), ...pl.cls,
      ...(ctx.band && layout.includes('overlay') && noScrim(ctx.bandImage) ? ['no-scrim'] : [])].join(' ');
    const toggle = tray ? `<button type="button" class="tray-toggle" aria-expanded="false" aria-controls="${sid}-body"${trayTitle ? ` aria-labelledby="${trayTitle}"` : ''}><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>` : '';
    const media = ctx.bandLink ? `<a${aid(ctx.bandLink)} class="split-img" href="${url(ctx.bandLink)}"><img ${img(ctx.bandImage.currentSrc || ctx.bandImage.src)} alt="${esc(ctx.bandImage.alt)}"></a>`
      : ctx.bandImage ? `<img${aid(ctx.bandImage)} class="${ctx.split ? 'split-img' : 'band-img'}" ${img(ctx.bandImage.currentSrc || ctx.bandImage.src)} alt="${esc(ctx.bandImage.alt)}">`
      : backdrop ? `<img class="band-img" ${img(backdrop)} alt="">` : '';
    // A split keeps the side the source gives its image (capture's side); a contained band image (capture
    // bleed false) sits in the panel, the band around it.
    const left = ctx.split && ctx.bandImage?.side === 'left';
    return `${tray ? '<div class="tray-sentinel" aria-hidden="true"></div>\n  ' : ''}<section class="${cls}"${vars.length ? ` style="${vars.join('; ')}"` : ''} data-slot="${esc(sid)}"${m.module ? ` data-module="${esc(m.module)}"` : ''}${keep.size ? ` data-behaviour="${[...keep].join(' ')}"` : ''}>
      ${ctx.split || contained ? '' : media}${toggle}
      <div class="container"><div class="panel${left ? ' media-left' : ''}${contained ? ' media-contained' : ''}">${headHtml}${left || contained ? media : ''}<div class="flow" data-slot-body${tray ? ` id="${sid}-body"` : ''}>
          ${inner}
      </div>${below && !bandBelowHere ? `<div class="split-below">\n          ${below}\n      </div>` : ''}${ctx.split && !left ? media : ''}</div>${bandBelowHere ? `<div class="band-below">\n          ${below}\n      </div>` : ''}</div>
    </section>`;
  });
  const md = model.metadata || {};
  const metaTags = [
    md.description != null ? `<meta name="description" content="${esc(md.description)}">` : '',
    md.canonical ? `<link rel="canonical" href="${esc(md.canonical)}">` : '',
    ...Object.entries(md.ogTags || {}).map(([k, val]) => `<meta property="${esc(k)}" content="${esc(val)}">`),
    ...Object.entries(md.twitterTags || {}).map(([k, val]) => `<meta name="${esc(k)}" content="${esc(val)}">`),
    ...(md.jsonLd || []).map((j) => `<script type="application/ld+json">${typeof j === 'string' ? j : JSON.stringify(j)}</script>`),
    md.favicon ? `<link rel="icon" href="${esc(md.favicon)}">` : '',
  ].filter(Boolean).join('\n');

  // The kit's mobile heading sizes (type.mobile.*), on the selectors that set the desktop ones.
  const MOBILE_HEADS = { display: '.site-main .heading, .site-main .heading-display .heading', h2: '.site-main .heading-h2 .heading, .site-main h2.heading', h3: '.site-main .heading-h3 .heading, .site-main h3.heading, .site-main .card .heading', h4: '.site-main .heading-h4 .heading, .site-main h4.heading' };
  const mobileHeadings = Object.entries(MOBILE_HEADS).filter(([h]) => has(`--type-mobile-${h}-font-size`))
    .map(([h, sel]) => `\n    ${sel} { font-size: var(--type-mobile-${h}-font-size);${has(`--type-mobile-${h}-line-height`) ? ` line-height: var(--type-mobile-${h}-line-height);` : ''} }`).join('');
  const css = `${rootTokens(tokens).css.trimEnd()}
  :root {
  ${vars.map(([n, val]) => `  ${n}: ${val};`).join('\n')}
  }
  :where(.site-header, .site-main, .site-footer), :where(.site-header, .site-main, .site-footer) *, :where(.site-header, .site-main, .site-footer) *::before, :where(.site-header, .site-main, .site-footer) *::after { box-sizing: border-box; }
  body:has(> .site-header, > .site-main, > .site-footer) { margin: 0; background: ${v('--palette-page-bg', '#fff')}; color: ${v('--palette-body-fg', 'inherit')}; font-family: ${v('--type-family', 'sans-serif')}; font-size: ${v('--type-body-font-size', '16px')}; line-height: ${v('--type-body-line-height', '1.5')}; }${clamped ? `
  .site-main .clamp { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; }` : ''}${used.tray ? `
  .site-main .tray-toggle { display: none; }
  .site-main .tray.is-pinned { position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; max-height: var(--tray-height); overflow: hidden; padding-top: 0; background: ${v('--palette-page-bg', '#fff')}; box-shadow: 0 -2px 8px rgb(0 0 0 / 15%); }
  .site-main .tray.is-pinned.is-open { max-height: 80vh; overflow-y: auto; }
  .site-main .tray.is-pinned .tray-toggle { display: inline-flex; position: absolute; top: 8px; right: 16px; z-index: 1; padding: 4px; border: 0; background: none; color: inherit; cursor: pointer; }
  .site-main .tray.is-open .tray-toggle svg { transform: rotate(180deg); }
  html[data-stardust-measure] .site-main .tray.is-pinned { position: relative; max-height: none; overflow: visible; box-shadow: none; }
  html[data-stardust-measure] .site-main .tray .tray-toggle { display: none; }` : ''}${used.tabs ? `
  .site-main .tab-list { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
  .site-main .tab-list [role="tab"] { padding: 8px 12px; border: 0; border-bottom: 2px solid transparent; background: none; color: inherit; font: inherit; cursor: pointer; }
  .site-main .tab-list [role="tab"][aria-selected="true"] { border-bottom-color: ${v('--palette-accent', 'currentColor')}; }
  .site-main .tabs-row .tab-list { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
  .site-main .tabs-row .tab-list [role="tab"] { overflow-wrap: anywhere; }
  @media (min-width: 900px) {
    .site-main .tabs-desktop-open .tab-list { display: none; }
    .site-main .tabs-desktop-open .tab-panels { display: grid; grid-template-columns: repeat(var(--tab-columns), minmax(0, 1fr)); gap: ${v('--layout-column-gap', '40px')}; }
    .site-main .tabs-desktop-open .tab-panel[hidden] { display: block; }
  }
  html[data-stardust-measure] .site-main .tab-panel[hidden] { display: block; }` : ''}${used.accordion ? `
  .site-main .accordion-item { border-bottom: 1px solid ${v('--palette-light-band-bg', '#eee')}; }
  .site-main .accordion-item > summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 0; list-style: none; cursor: pointer; }
  .site-main .accordion-item > summary::-webkit-details-marker { display: none; }
  .site-main .accordion-item > summary > * { margin: 0; }
  .site-main .accordion-item > summary::after { content: ""; flex: none; width: 8px; height: 8px; border: solid currentcolor; border-width: 0 2px 2px 0; transform: translateY(-2px) rotate(45deg); }
  .site-main .accordion-item[open] > summary::after { transform: translateY(2px) rotate(-135deg); }
  .site-main .accordion-panel { padding-bottom: 16px; }
  .site-main .accordion-item:not([open]) > .accordion-panel { display: none; }` : ''}${used.carousel ? `
  .site-main .carousel-track { display: grid; grid-auto-flow: column; grid-auto-columns: 100%; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
  .site-main .carousel-track::-webkit-scrollbar { display: none; }
  .site-main .slide { min-width: 0; scroll-snap-align: start; }
  .site-main .carousel-controls { display: flex; align-items: center; justify-content: center; gap: 16px; margin-top: 24px; }
  .site-main .carousel-prev, .site-main .carousel-next { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 1px solid currentcolor; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; }
  .site-main .carousel-dots { display: flex; gap: 8px; }
  .site-main .carousel-dot { width: 10px; height: 10px; padding: 0; border: 1px solid currentcolor; border-radius: 50%; background: transparent; cursor: pointer; }
  .site-main .carousel-dot[aria-current="true"] { background: ${v('--palette-accent', 'currentColor')}; border-color: ${v('--palette-accent', 'currentColor')}; }
  @media (prefers-reduced-motion: no-preference) { .site-main .carousel-track { scroll-behavior: smooth; } }` : ''}${used.dialog ? `
  .site-main dialog { width: min(720px, calc(100% - 32px)); max-height: calc(100% - 64px); padding: 0; border: 0; border-radius: ${v('--radii-card', '0')}; background: ${v('--palette-page-bg', '#fff')}; color: ${v('--palette-body-fg', 'inherit')}; box-shadow: ${v('--shadows-card', 'none')}; }
  .site-main dialog::backdrop { background: ${v('--palette-overlay', 'rgb(0 0 0 / 50%)')}; }
  .site-main .dialog-body { padding: ${v('--card-padding', '32px')}; }
  .site-main .dialog-close { position: sticky; top: 0; float: right; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; color: inherit; cursor: pointer; }
  .site-main .link.dialog-open { padding: 0; border: 0; background: none; font: inherit; color: ${v('--palette-link-fg', 'inherit')}; text-decoration: underline; cursor: pointer; }` : ''}${used.scroll ? `
  .site-main .scroll .flow { max-height: var(--scroll-max); overflow-y: auto; }
  html[data-stardust-measure] .site-main .scroll .flow { max-height: none; overflow: visible; }` : ''}
  .container { box-sizing: content-box; max-width: ${v('--layout-container-max-width', '1200px')}; margin: 0 auto; padding: ${v('--layout-container-padding', '0 24px')}; }
  :where(.site-header, .site-main, .site-footer) a { color: inherit; }
  .link { ${has('--palette-link-fg') ? 'color: var(--palette-link-fg); text-decoration: underline;' : accentText ? `color: ${v('--palette-accent', 'inherit')}; text-decoration: underline;` : `color: inherit; text-decoration: underline; text-decoration-color: var(--palette-accent); text-decoration-thickness: 2px; text-underline-offset: 3px;`} }${has('--palette-link-hover-fg') ? `
  .link:hover { color: var(--palette-link-hover-fg); }` : ''}${has('--palette-focus-ring') ? `
  .link:focus-visible { outline: 2px solid var(--palette-focus-ring); outline-offset: 2px; border-radius: 4px; }` : ''}${has('--palette-link-fg') ? `
  .site-main :is(.tone-dark, .layout-overlay) .link { color: inherit; }` : ''}
  :where(.site-header, .site-main, .site-footer) img { max-width: 100%; height: auto; }
  .site-header .chrome-row { border-bottom: 1px solid ${v('--palette-light-band-bg', '#eee')}; }
  .site-header .chrome-row .container { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: 56px; flex-wrap: wrap; }
  .site-header nav { display: flex; gap: 16px; flex-wrap: wrap; margin-left: auto; }
  .site-header nav a { text-decoration: none; }
  .site-header nav { align-items: center; }
  .site-header .nav-menu { display: inline-flex; align-items: center; gap: 8px; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
  .site-header .nav-menu::after { content: ""; width: 6px; height: 6px; border: solid currentcolor; border-width: 0 1.5px 1.5px 0; transform: translateY(-2px) rotate(45deg); }
  .site-header .nav-actions { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
  .site-header .nav-align-start nav { margin-left: 0; }
  .site-header .nav-align-start .nav-actions { margin-left: auto; }
  @media (min-width: 900px) {
    .site-header .nav-align-center .container { display: grid; grid-template-columns: 1fr auto 1fr; }
    .site-header .nav-align-center .logo { grid-column: 1; justify-self: start; }
    .site-header .nav-align-center nav { grid-column: 2; margin-left: 0; justify-content: center; }
    .site-header .nav-align-center .nav-actions { grid-column: 3; justify-self: end; }
  }
  .logo { height: 32px; width: auto; }
  .site-header .brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .site-header .brand .logo { height: ${v('--header-logo-height', '56px')}; width: auto; }
  .site-header .brand-text { display: flex; flex-direction: column; white-space: nowrap; }
  .site-header .brand-text .nav-text:first-child { font-family: ${v('--type-display-font-family', 'inherit')}; color: ${v('--palette-heading-fg', 'inherit')}; font-size: 1.25em; line-height: 1.2; }
  .site-header .brand-text .nav-text + .nav-text { font-size: 0.875em; font-style: italic; line-height: 1.3; }
  .site-header .nav-actions { flex-wrap: nowrap; }
  .site-header .nav-toggle { display: none; align-items: center; justify-content: center; width: 40px; height: 40px; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; }
  .glyph { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; font-size: 0; vertical-align: middle; }
  .glyph::before { content: ""; width: 7px; height: 7px; border: solid currentcolor; border-width: 0 2px 2px 0; }
  .glyph-right::before { transform: rotate(-45deg); } .glyph-left::before { transform: rotate(135deg); }
  .glyph-down::before { transform: translateY(-2px) rotate(45deg); } .glyph-up::before { transform: translateY(2px) rotate(-135deg); }
  .glyph-search::before { width: 9px; height: 9px; border: 2px solid currentcolor; border-radius: 50%; }
  .glyph-close::before { content: "×"; width: auto; height: auto; border: 0; font-size: 20px; line-height: 1; }
  .glyph-menu::before { width: 16px; height: 2px; border: 0; background: currentcolor; box-shadow: 0 -5px 0 currentcolor, 0 5px 0 currentcolor; }
  .site-header .icon-btn .glyph { width: 20px; height: 20px; }
  .site-header .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .site-header .nav-search-toggle, .site-header .nav-search .icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; }
  .site-header .chrome-row .container { position: relative; }
  .site-header .nav-search { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .site-header.search-open .nav-search { inset: 0 0 auto auto; width: min(100%, 480px); height: 100%; overflow: visible; clip-path: none; display: flex; align-items: center; gap: 8px; padding: 0 16px; background: ${v('--palette-page-bg', '#fff')}; z-index: 2; }
  .site-header .nav-search input { flex: 1; min-width: 0; padding: 8px 12px; border: 1px solid currentcolor; border-radius: 4px; font: inherit; color: inherit; background: transparent; }
  .site-header .utility-bar { border-bottom: 1px solid ${v('--palette-light-band-bg', '#eee')}; font-size: 12px; line-height: 1; }
  .site-header .utility-bar .container { display: flex; justify-content: flex-end; gap: 16px; padding-top: 10px; padding-bottom: 10px; }
  .site-header .utility-bar a { text-decoration: underline; }
  .site-header .utility-bar.tier { background: ${v('--palette-dark-band-bg', v('--palette-accent', '#111'))}; color: ${v('--palette-dark-band-fg', '#fff')}; border-bottom: 0; }
  .site-header .utility-bar.tier .container { flex-wrap: wrap; }
  @media (min-width: 901px) {
    .site-header .chrome-row .container { min-height: ${v('--header-row-height', '80px')}; flex-wrap: nowrap; }
    .site-header .chrome-row nav { flex: 0 1 auto; min-width: 0; }
    .site-header nav { gap: 24px; font-family: ${v('--type-nav-font-family', 'inherit')}; font-size: ${v('--type-nav-font-size', 'inherit')}; }
  }
  .site-main section { position: relative; padding-top: ${v('--layout-section-padding-y', '64px')}; padding-bottom: ${v('--layout-section-padding-y', '64px')}; }
${srcPadded ? `  .site-main section.src-pad { padding-top: min(var(--src-pt), 2 * ${v('--layout-section-padding-y', '64px')}); padding-bottom: min(var(--src-pb), 2 * ${v('--layout-section-padding-y', '64px')}); }
  .site-main section.src-pad[class*="tone-"] { padding-top: clamp(${v('--layout-section-padding-y', '64px')}, var(--src-pt), 2 * ${v('--layout-section-padding-y', '64px')}); padding-bottom: clamp(${v('--layout-section-padding-y', '64px')}, var(--src-pb), 2 * ${v('--layout-section-padding-y', '64px')}); }
` : ''}  .site-main .layout-media-band { background: ${v('--palette-light-band-bg', 'transparent')}; overflow: hidden; }
  .site-main .band-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .site-main .panel { position: relative; }
  .site-main .layout-media-band .panel { background: ${v('--palette-page-bg', '#fff')}; border-radius: ${v('--radii-card', '0')}; padding: 40px; }
  .site-main .width-narrow .panel { max-width: 550px; }
  .site-main .align-center :is(.flow, .heading) { text-align: center; }
  .site-main .align-center.width-narrow .panel { margin-inline: auto; }
  .site-main section.layout-media-band .panel.media-contained { max-width: none; overflow: hidden; border-radius: ${v('--radii-card', '0')}; background: transparent; padding: 40px; display: flex; flex-direction: column; justify-content: center; }
  @media (min-width: 900px) { .site-main section.layout-media-band .panel.media-contained { min-height: var(--media-height); } }
  .site-main .media-contained > .flow { position: relative; z-index: 1; }
  .site-main section.layout-media-band:not(.layout-overlay) .media-contained > .flow { background: ${v('--palette-page-bg', '#fff')}; border-radius: ${v('--radii-card', '0')}; padding: 40px; }
  .site-main .layout-grid-2 .flow { display: grid; grid-template-columns: 1fr 1fr; column-gap: ${v('--layout-column-gap', '40px')}; }
  .site-main .layout-grid-2 .flow > :not(.field) { grid-column: 1 / -1; }
  .site-main h1, .site-main h2, .site-main h3, .site-main h4 { font-family: ${v('--type-display-font-family', 'inherit')}; font-weight: ${v('--type-display-font-weight', '700')}; color: ${v('--palette-heading-fg', 'inherit')}; margin: 0 0 24px; }
  .site-main .heading { font-size: ${v('--type-display-font-size', '2em')}; line-height: ${v('--type-display-line-height', '1.2')}; text-align: ${v('--type-display-text-align', 'left')}; }
  ${['h2', 'h3', 'h4'].filter((h) => has(`--type-${h}-font-size`)).map((h) => `.site-main .heading-${h} .heading { font-size: var(--type-${h}-font-size); line-height: ${v(`--type-${h}-line-height`, '1.2')}; }`).join('\n  ')}
  .site-main .heading-display .heading { font-size: ${v('--type-display-font-size', '2em')}; line-height: ${v('--type-display-line-height', '1.2')}; }
  .site-main .inset > .container { max-width: none; padding: 0 var(--band-inset); }
  ${['h2', 'h3', 'h4'].filter((h) => has(`--type-${h}-font-size`)).map((h) => `.site-main ${h}.heading { font-size: var(--type-${h}-font-size); line-height: ${v(`--type-${h}-line-height`, '1.2')}; font-weight: ${v(`--type-${h}-font-weight`, 'inherit')}; }`).join('\n  ')}
  ${has('--type-h3-font-size') ? `.site-main .card .heading { font-size: var(--type-h3-font-size); line-height: ${v('--type-h3-line-height', '1.2')}; font-weight: ${v('--type-h3-font-weight', 'inherit')}; }` : ''}
  ${has('--radii-label') ? `.site-main .band:not([class*="heading-"]) .flow > h2.heading:first-child, .site-main .heading-h2 .flow > .heading:first-child { display: inline-block; justify-self: start; background: ${v('--palette-accent', 'transparent')}; border-radius: var(--radii-label); padding: 0 7px; }` : ''}
  .site-main p { margin: 0 0 16px; }${srcColsUsed ? `
  .site-main .src-cols { display: grid; grid-template-columns: 1fr; column-gap: var(--src-gap, ${v('--layout-column-gap', '40px')}); align-items: start; }
  .site-main .src-col > :last-child { margin-bottom: 0; }${srcStack ? `
  .site-main .src-stack { display: grid; gap: 20px; }` : ''}${linkBlock ? `
  .site-main .link-block { display: block; position: relative; color: inherit; text-decoration: none; }
  .site-main .link-block-hit { position: absolute; inset: 0; padding: 0; border: 0; background: none; cursor: pointer; }` : ''}${partLines ? `
  .site-main .src-col.lines a > * { display: block; }` : ''}
  @media (min-width: 900px) { .site-main .src-cols { grid-template-columns: var(--src-cols); }${srcAt ? `
    .site-main .src-col.at { grid-column: var(--src-at); grid-row: 1; }` : ''} }` : ''}${linkCard ? `
  .site-main .link-card { display: block; color: inherit; text-decoration: none; }
  .site-main .link-card .media { margin: 0 0 12px; }
  .site-main .link-card .media img { display: block; width: 100%; height: auto; }
  .site-main .link-card-title { display: block; color: ${v('--palette-link-fg', 'inherit')}; }` : ''}${tabled ? `
  .site-main .table { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 0 0 16px; }
  .site-main .table :is(th, td) { border: 1px solid ${v('--palette-border', '#ccc')}; padding: ${v('--layout-table-cell-padding', '8px 12px')}; text-align: left; vertical-align: top; overflow-wrap: anywhere; }${has('--type-table-font-size') ? `
  .site-main .table :is(th, td) { font-size: var(--type-table-font-size); line-height: ${v('--type-table-line-height', 'inherit')}; }` : ''}
  .site-main .table th { background: ${v('--palette-table-header-bg', v('--palette-light-band-bg', '#f3f3f3'))}; }${has('--palette-table-stripe-bg') ? `
  .site-main .table tr:nth-child(even of :has(> td)) td { background: var(--palette-table-stripe-bg); }` : ''}
  .site-main .table :is(th, td) > :last-child { margin-bottom: 0; }
  @media (max-width: 600px) { .site-main .table { table-layout: auto; } .site-main .table :is(th, td) { width: auto !important; } }` : ''}
  .site-main .field { display: flex; flex-direction: column; gap: 8px; margin-bottom: 24px; }
  .site-main .field label { font-weight: ${v('--type-label-font-weight', '600')}; }
  .site-main .req { color: ${accentText ? v('--palette-accent', 'inherit') : 'inherit'}; font-weight: ${v('--type-required-font-weight', 'inherit')}; }
  .site-main input:not([type=checkbox]):not([type=radio]), .site-main select, .site-main textarea { font: inherit; min-height: 48px; padding: 0 16px; width: 100%; border: 1px solid ${v('--palette-light-band-bg', '#ccc')}; border-radius: ${v('--radii-control', '4px')}; color: inherit; background: ${v('--palette-page-bg', '#fff')}; }
  .site-main .check { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; }
  .site-main .check input { flex: none; width: 20px; height: 20px; accent-color: ${v('--palette-accent', 'auto')}; }
  .site-main .actions { margin: 24px 0 0; }${ctaRow ? `
  .site-main .actions-row { display: flex; flex-wrap: wrap; gap: 16px; }` : ''}${mediaRow ? `
  .site-main .media-row { display: grid; grid-template-columns: var(--media-share) 1fr; gap: var(--media-gap); align-items: start; }
  .site-main .media-row.media-right { grid-template-columns: 1fr var(--media-share); }
  .site-main .media-row.media-right > .media { order: 2; }
  .site-main .media-row > .media { margin: 0; }
  .site-main .media-row-text > :first-child { margin-top: 0; }` : ''}${iconLinks ? `
  .site-main .icon-links { display: grid; grid-template-columns: repeat(var(--icon-links), minmax(0, 1fr)); gap: 16px; margin: var(--gap-above, 24px) 0 0; }
  .site-main .icon-link { display: flex; flex-direction: column; align-items: center; gap: 16px; text-align: center; }
  .site-main .icon-link > p { margin: 0; }` : ''}${mediaGrid ? `
  .site-main .media-grid { display: grid; grid-template-columns: repeat(var(--media-grid), minmax(0, 1fr)); gap: 24px 16px; margin: 24px 0 0; }
  .site-main .media-grid-item > :first-child { margin-top: 0; }` : ''}${reveal ? `
  .site-main .card-reveal .link-title, .site-main .card-reveal .link .reveal { display: block; }
  @media (min-width: 900px) and (hover: hover) {
    .site-main .card-reveal .reveal { max-height: 0; overflow: hidden; opacity: 0; margin: 0; transition: opacity .2s; }
    .site-main .card-reveal:is(:hover, :focus-within) .reveal { max-height: none; opacity: 1; }
    .site-main .card.card-reveal { height: var(--media-height, auto); }
    .site-main .card-reveal.place-boxed > .card-body { width: auto; }
  }` : ''}
  .site-main .btn, .site-header .btn { display: inline-flex; align-items: center; justify-content: center; min-height: ${r('--button-height', '40px')}; background: ${v('--buttons-primary-background', 'currentColor')}; color: ${v('--buttons-primary-color', '#fff')}; border: ${v('--buttons-primary-border', '0')}; border-radius: ${v('--buttons-primary-border-radius', '4px')}; padding: ${v('--buttons-primary-padding', '8px 16px')}; font-family: inherit; font-size: ${v('--buttons-primary-font-size', 'inherit')}; font-weight: ${v('--buttons-primary-font-weight', '700')}; line-height: ${v('--buttons-primary-line-height', v('--type-body-line-height', 'inherit'))}; text-decoration: none; cursor: pointer; }
  .site-main .btn-secondary, .site-header .btn-secondary { background: ${v('--buttons-secondary-background', 'transparent')}; color: ${v('--buttons-secondary-color', 'inherit')}; border: ${v('--buttons-secondary-border', '1px solid currentColor')}; }
  .site-main .width-narrow .btn { width: 100%; }

  .site-main .list { padding-left: 1.2em; }${pageNav ? `
  .site-main .page-nav { display: flex; flex-wrap: wrap; gap: 8px 32px; padding: 0; list-style: none; }
  .site-main .page-nav .link { font-weight: 700; }` : ''}${backTop ? `
  .site-main .back-to-top { text-align: right; }
  .site-main .back-to-top .link { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; color: ${v('--palette-link-hover-fg', accentText ? v('--palette-accent', 'inherit') : 'inherit')}; }
  .site-main .back-to-top .glyph { width: 20px; height: 20px; }` : ''}${smallPrint ? `
  .site-main .small { font-size: ${v('--type-small-font-size', '0.75em')}; line-height: ${v('--type-small-line-height', '1.5')}; }` : ''}${emphasis ? `
  .site-main .emphasis-large { font-size: ${v('--type-display-font-size', '2.5em')}; line-height: 1.1; }` : ''}
  .site-main .media { margin: 0 0 16px; }
  .site-main .media img { max-height: 360px; width: auto; }
  .site-main .icon { display: inline-block; height: 1.6em; width: auto; vertical-align: middle; margin-right: 0.5em; }
  .site-main img.icon[style] { width: var(--icon-size); height: auto; }
  .site-main .logos { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 24px 40px; margin: 0 0 16px; }
  .site-main .logos img { height: 48px; width: auto; }${mediaFill ? `
  .site-main .media-fill img { display: block; width: 100%; height: var(--media-h); max-height: none; object-fit: cover; }
  @media (max-width: 640px) { .site-main .media-fill img { width: auto; max-width: 100%; height: auto; max-height: 360px; } }` : ''}${wideUsed ? `
  @media (max-width: 640px) { .site-main .wide-only { display: none; } }` : ''}${stripSm ? `
  @media (max-width: 899px) { .site-main .card.card-overlay.strip-sm { min-height: 0; } .site-main .card-overlay.strip-sm > .card-img { position: static; height: auto; } .site-main .card-overlay.strip-sm::after { content: none; } .site-main .card.card-overlay.strip-sm { color: inherit; } .site-main .card-overlay.strip-sm.place-boxed > .card-body { width: auto; } }` : ''}
  .site-main .layout-split .panel { display: grid; grid-template-columns: var(--split-columns, 1fr 1fr); gap: ${v('--layout-column-gap', '40px')}; align-items: start; }
  .site-main .layout-split .flow:has(> .actions:last-child) { align-self: stretch; display: flex; flex-direction: column; }
  .site-main .layout-split .flow > .actions:last-child { margin-top: auto; padding-top: 24px; }
  .site-main .split-img { max-width: 100%; max-height: 520px; justify-self: end; }
  .site-main .media-left .split-img { justify-self: start; }${splitLink ? `
  .site-main a.split-img { display: block; }
  .site-main a.split-img > img { display: block; max-width: 100%; max-height: 520px; }` : ''}${tabSplit ? `
  .site-main .tab-split { display: grid; grid-template-columns: 1fr 1fr; gap: ${v('--layout-column-gap', '40px')}; align-items: start; }` : ''}
  .site-main .layout-split .panel:has(> .flow:only-child) { grid-template-columns: minmax(0, 1fr); }
  .site-main .layout-split .split-below { grid-column: 1 / -1; grid-row: 2; }${bandBelow ? `
  .site-main .band-below { margin-top: 40px; }` : ''}${splitHead ? `
  .site-main .layout-split .split-head { grid-column: 1 / -1; }
  .site-main .layout-split .split-head > :last-child { margin-bottom: 0; }
  .site-main .layout-split .split-head ~ .split-below { grid-row: 3; }` : ''}
  .site-main .cards { display: grid; grid-template-columns: repeat(var(--cards-columns, 3), minmax(0, 1fr)); gap: ${v('--layout-column-gap', '40px')}; column-gap: var(--src-gap, ${v('--layout-column-gap', '40px')}); margin: 16px 0; }
  .site-main .cards[style*="--src-gap"] { column-gap: var(--src-gap); }
  .site-main .tiles { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: ${v('--layout-column-gap', '40px')}; margin: 16px 0; }
  .site-main .tiles > * { grid-column: span var(--tile-span, 12); min-width: 0; margin: 0; }${minHeight ? `
  .site-main .band.min-h { min-height: var(--band-min-h); }` : ''}${measured ? `
  .site-main .band.measure [data-slot-body] { max-width: var(--src-measure); margin-inline: auto; }` : ''}${btnText ? `
  .site-main .btn-text { padding: 0; border: 0; background: none; color: inherit; font: inherit; line-height: 1.2; text-align: start; cursor: pointer; }` : ''}${srcSize ? `
  .site-main :is(h1, h2, h3, h4, h5, h6).heading.src-size { font-size: calc(${v('--type-body-font-size', '16px')} * var(--src-fs)); }
  .site-main .emphasis-large.src-size { font-size: calc(${v('--type-body-font-size', '16px')} * var(--src-fs)); }` : ''}
  .site-main .card { background: ${r('--card-bg', v('--palette-light-band-bg', 'transparent'))}; border-radius: ${r('--card-radius', v('--radii-card', '0'))}; box-shadow: ${v('--shadows-card', 'none')}; padding: ${r('--card-padding', '40px')}; }${rootNames.has('--card-title-color') ? '\n  .site-main .card :is(h2, h3, h4, .heading) { color: var(--card-title-color); }' : ''}
  .site-main .card > :last-child { margin-bottom: 0; }${ctaFloor ? `
  .site-main .cta-floor > :is(.card, .tile) { display: flex; flex-direction: column; }
  .site-main .cta-floor > :is(.card, .tile) > .actions:last-child { margin-top: auto; padding-top: 24px; }
  .site-main .tile.cta-foot { display: flex; flex-direction: column; }
  .site-main .tile.cta-foot > .actions:last-child { margin-top: auto; padding-top: 24px; }` : ''}
  .site-main .card .media { margin: 0 0 16px; }
  .site-main .card .media img { display: block; width: 100%; max-height: none; }
  .site-main .card:has(> .media:first-child) { overflow: hidden; }${cardBleed ? `
  .site-main .card > .media:first-child { margin: ${cardBleed}; }` : ''}
  .site-main .card > .media-icon:first-child { margin: 0 0 16px; }
  .site-main .card .media.media-icon img { width: var(--icon-size); }
  .site-main .card > p.aux:first-child:has(> .link:only-child) .link { font-family: ${v('--type-heading-family', 'inherit')}; font-size: ${v('--type-h4-font-size', '1.5em')}; line-height: 1.25; color: ${v('--palette-accent', 'inherit')}; text-decoration: none; }
  .site-main .card > .glyph:last-child { display: flex; width: 28px; height: 28px; margin-top: 12px; color: ${v('--palette-accent', 'currentColor')}; position: relative; }
  .site-main .card > .glyph-right:last-child::before { position: absolute; right: 6px; width: 9px; height: 9px; transform: rotate(-45deg); }
  .site-main .card > .glyph-right:last-child::after { content: ""; position: absolute; left: 4px; right: 5px; top: 13px; height: 2px; background: currentcolor; }
  .site-main .embed-placeholder { position: relative; height: 440px; margin-top: 48px; background: ${v('--palette-light-band-bg', '#eee')}; }
  .site-main .embed-placeholder::after { content: ""; position: absolute; left: 50%; top: 50%; width: 36px; height: 36px; margin: -18px 0 0 -18px; border-radius: 50%; background: ${v('--palette-accent', '#888')}; }
  @media (max-width: 640px) { .site-main .embed-placeholder { height: 280px; margin-top: 32px; } }
  .site-main .tone-dark .panel, .site-main .tone-light .panel, .site-main .tone-accent .panel { border-radius: ${v('--radii-card', '0')}; padding: 50px 60px; }
  .site-main .tone-dark .panel { background: ${v('--palette-dark-band-bg', '#111')}; color: ${v('--palette-dark-band-fg', '#fff')}; }
  .site-main .tone-dark :is(h1, h2, h3, h4) { color: inherit; }
  .site-main .tone-dark .card { background: transparent; box-shadow: none; }
  .site-main .tone-light .panel { background: ${v('--palette-light-band-bg', '#f3f3f3')}; }
  .site-main .tone-light .card { background: ${v('--palette-page-bg', '#fff')}; }
  .site-main .tone-accent .panel { background: ${v('--palette-accent', 'transparent')}; }
  .site-main .tone-accent .link { color: inherit; }
  .site-main .layout-media-band.layout-overlay::after { content: ''; position: absolute; inset: 0; background: ${v('--palette-overlay', v('--palette-dark-band-bg', 'rgb(0 0 0 / 50%)'))}; }
  .site-main .layout-media-band.layout-overlay > .container { position: relative; z-index: 1; }
  .site-main section.layout-media-band.layout-overlay .panel { background: transparent; border-radius: 0; padding: 0; color: ${v('--palette-dark-band-fg', '#fff')}; }
  .site-main .layout-media-band.layout-overlay :is(h1, h2, h3, h4) { color: inherit; }
  .site-main .layout-media-band.layout-overlay:has(.media-contained)::after { content: none; }
  .site-main .layout-media-band.layout-overlay .media-contained::after { content: ''; position: absolute; inset: 0; background: ${v('--palette-overlay', v('--palette-dark-band-bg', 'rgb(0 0 0 / 50%)'))}; }
  .site-main .layout-media-band.no-scrim::after, .site-main .layout-media-band.no-scrim .media-contained::after { content: none; }
  .site-main .layout-media-band[class*="place-y-"]:not(:has(.media-contained)) > .container { display: flex; flex-direction: column; justify-content: center; min-height: calc(var(--media-height, 0px) - 2 * ${v('--layout-section-padding-y', '64px')}); }
  .site-main .layout-media-band.place-x-end > .container > .panel:not(.media-contained) { margin-left: auto; }
  .site-main .layout-media-band.place-x-center > .container > .panel:not(.media-contained) { margin-inline: auto; }
  .site-main .layout-media-band.place-x-start .media-contained > .flow { align-self: flex-start; }
  .site-main .layout-media-band.place-x-center .media-contained > .flow { align-self: center; }
  .site-main .layout-media-band.place-x-end .media-contained > .flow { align-self: flex-end; }
  .site-main .place-y-top > .container, .site-main .place-y-top .media-contained, .site-main .card-overlay.place-y-top { justify-content: flex-start; }
  .site-main .place-y-bottom > .container, .site-main .place-y-bottom .media-contained, .site-main .card-overlay.place-y-bottom { justify-content: flex-end; }
  .site-main .place-boxed > .container > .panel:not(.media-contained) { max-width: none; width: var(--place-width); }
  .site-main .place-boxed .media-contained > .flow { width: var(--place-width); }
  .site-main .card-overlay.place-boxed > .card-body { width: var(--place-width); }
  .site-main .card-overlay.place-x-end > .card-body { margin-left: auto; }
  .site-main .card-overlay.place-x-center > .card-body { margin-inline: auto; }
  .site-main .card.card-overlay { position: relative; overflow: hidden; background: transparent; box-shadow: none; min-height: var(--media-height, 0px); display: flex; flex-direction: column; justify-content: center; color: ${v('--palette-dark-band-fg', '#fff')}; }
  .site-main .card-overlay > .card-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .site-main .card-overlay::after { content: ''; position: absolute; inset: 0; background: ${v('--palette-overlay', v('--palette-dark-band-bg', 'rgb(0 0 0 / 50%)'))}; }
  .site-main .card-overlay.no-scrim::after { content: none; }
  .site-main .card-overlay.card-panel::after { content: none; }
  .site-main .card.card-overlay.card-panel > .card-body { background: ${v('--palette-page-bg', '#fff')}; color: ${v('--palette-body-fg', '#111')}; padding: 24px 32px; }
  .site-main .card-overlay > .card-body { position: relative; z-index: 1; }
  .site-main .card-overlay > .card-body > :last-child { margin-bottom: 0; }
  .site-main .card.card-overlay > .card-body :is(h1, h2, h3, h4, .heading, .link) { color: inherit; }
  .site-footer { padding: 48px 0; }
  .site-footer .chrome-footer { display: grid; grid-template-columns: 1fr 2fr; gap: 40px; }
  .site-footer ul { list-style: none; margin: 0; padding: 0; columns: 2; }
  .site-footer li { margin-bottom: 16px; }
  .site-footer a { text-decoration: none; }
  .site-footer.tone-dark { background: ${v('--palette-dark-band-bg', '#111')}; color: ${v('--palette-dark-band-fg', '#fff')}; border-radius: ${v('--radii-card', '0')} ${v('--radii-card', '0')} 0 0; }
  .site-footer.tone-light { background: ${v('--palette-light-band-bg', '#f3f3f3')}; }
  .site-footer.tone-accent { background: ${v('--palette-accent', 'transparent')}; }
  .site-footer .footer-zoned { display: block; font-size: 0.889em; }
  .site-footer .footer-main { display: flex; gap: 40px; }
  .site-footer .footer-main > * { flex: 1 1 0; min-width: 0; }
  .site-footer .footer-zoned a { color: inherit; }
  .site-footer .footer-zoned ul { columns: 1; }
  .site-footer .footer-zoned p { margin: 0 0 16px; }
  .site-footer .footer-brand > p { max-width: 300px; }
  .site-footer .footer-brand .logo { display: block; height: ${v('--header-logo-height', '40px')}; width: auto; margin-bottom: 24px; }
  .site-footer .footer-name { font-family: ${v('--type-heading-family', 'inherit')}; color: ${v('--palette-heading-fg', 'inherit')}; font-size: 1.25em; }
  .site-footer .footer-col-title { font-weight: 700; }
  .site-footer .footer-social { margin-top: 40px; display: flex; align-items: center; gap: 16px; font-size: 0.875em; }
  .site-footer .footer-social p { margin: 0; }
  .site-footer .footer-social ul { display: flex; gap: 16px; }
  .site-footer .footer-social li { margin: 0; }
  @media (max-width: 900px) {
    .site-main .layout-grid-2 .flow { grid-template-columns: 1fr; }${mediaRow ? `
    .site-main .media-row:not(.media-row-keep) { grid-template-columns: 1fr; }
    .site-main .media-row:not(.media-row-keep) > .media { order: 0; }` : ''}${iconLinks ? `
    .site-main .icon-links { grid-template-columns: 1fr; }
    .site-main .icon-link { flex-direction: row; text-align: start; }` : ''}${mediaGrid ? `
    .site-main .media-grid { grid-template-columns: repeat(var(--media-grid-sm), minmax(0, 1fr)); }` : ''}
    .site-main .layout-split .panel { grid-template-columns: minmax(0, 1fr); }${tabSplit ? `
    .site-main .tab-split { grid-template-columns: 1fr; }` : ''}
    .site-main .split-img { justify-self: stretch; width: 100%; order: -1; }${splitLink ? `
    .site-main a.split-img > img { width: 100%; }` : ''}
    .site-main .layout-split .split-below { grid-row: auto; order: 1; }${splitHead ? `
    .site-main .layout-split .split-head { order: -2; }
    .site-main .layout-split .split-head ~ .split-below { grid-row: auto; }` : ''}
    .site-main .cards { grid-template-columns: minmax(0, 1fr); }
    .site-main .tiles${tilesKeep ? ':not(.tiles-keep)' : ''} { grid-template-columns: minmax(0, 1fr); }
    .site-main .tiles > * { grid-column: 1 / -1; }${tilesKeep ? `
    .site-main .tiles-keep { column-gap: min(${v('--layout-column-gap', '40px')}, calc(100% / 22)); }
    .site-main .tiles-keep > * { grid-column: span var(--tile-span-sm); }` : ''}
    .site-main :is(p, li, td) { overflow-wrap: anywhere; }
    .site-main :is(h1, h2, h3, h4, h5, h6) { overflow-wrap: break-word; }${minHeight ? `
    .site-main .band.min-h { min-height: var(--band-min-h-sm, auto); }` : ''}${measured ? `
    .site-main .band.measure [data-slot-body] { max-width: none; }` : ''}${backdropTop ? `
    .site-main .band.backdrop-top > .band-img { position: static; height: auto; aspect-ratio: var(--backdrop-ratio); }
    .site-main .band.layout-overlay.backdrop-top::after { content: none; }
    .site-main section.band.layout-overlay.backdrop-top .panel { color: ${v('--palette-dark-band-fg', '#fff')}; background: ${v('--palette-dark-band-bg', '#111')}; padding: 24px ${r('--gutter-mobile', '20px')}; }
    .site-main .band.backdrop-top[class*="place-y-"] > .container { min-height: 0; }
    .site-main .band.backdrop-top > .container { padding-left: ${r('--gutter-mobile', '20px')}; padding-right: ${r('--gutter-mobile', '20px')}; }` : ''}${srcSize ? `
    .site-main :is(h1, h2, h3, h4, h5, h6).heading.src-size { font-size: calc(${v('--type-mobile-body-font-size', v('--type-body-font-size', '16px'))} * var(--src-fs-sm, var(--src-fs))); }
    .site-main .emphasis-large.src-size { font-size: calc(${v('--type-mobile-body-font-size', v('--type-body-font-size', '16px'))} * var(--src-fs-sm, var(--src-fs))); }` : ''}
    .site-main .card-overlay.place-boxed > .card-body { width: auto; }
    .site-footer .chrome-footer { grid-template-columns: 1fr; }
    .site-footer .footer-main { flex-direction: column; gap: 24px; }
    .site-footer .footer-zoned { text-align: center; line-height: 1.4; }
    .site-footer .footer-brand > p { max-width: none; }
    .site-footer .footer-brand .logo { margin: 0 auto 24px; }
    .site-footer .footer-social { justify-content: center; margin-top: 24px; white-space: nowrap; }
    .site-footer .footer-zoned li { margin-bottom: 12px; }
    .site-header nav { display: none; }
    .site-header .utility-bar { display: none; }
    .site-header .utility-bar.tier { display: block; }
    .site-header .utility-bar.tier .container { justify-content: center; }
    .site-header .nav-toggle { display: inline-flex; }
    .site-header.nav-open .chrome-row .container { flex-wrap: wrap; }
    .site-header.nav-open nav { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; flex-basis: 100%; order: 3; margin: 0; padding: 8px 0 16px; }
    .site-header .chrome-row .container { flex-wrap: nowrap; min-height: 64px; }
    .site-header .brand .logo { height: ${v('--header-logo-height-mobile', '40px')}; }
    .site-header .brand-text { font-size: 14px; }
  }
  @media (max-width: 640px) {
    .site-main .place-boxed > .container > .panel:not(.media-contained), .site-main .place-boxed .media-contained > .flow, .site-main .card-overlay.place-boxed > .card-body { width: auto; }
    .site-main section { padding-top: ${r('--section-padding-mobile', '24px')}; padding-bottom: ${r('--section-padding-mobile', '24px')}; }${srcPadded ? `
    .site-main section.src-pad { padding-top: min(var(--src-pt-sm, ${r('--section-padding-mobile', '24px')}), 2 * ${r('--section-padding-mobile', '24px')}); padding-bottom: min(var(--src-pb-sm, ${r('--section-padding-mobile', '24px')}), 2 * ${r('--section-padding-mobile', '24px')}); }
    .site-main section.src-pad[class*="tone-"] { padding-top: clamp(${r('--section-padding-mobile', '24px')}, var(--src-pt-sm, ${r('--section-padding-mobile', '24px')}), 2 * ${r('--section-padding-mobile', '24px')}); padding-bottom: clamp(${r('--section-padding-mobile', '24px')}, var(--src-pb-sm, ${r('--section-padding-mobile', '24px')}), 2 * ${r('--section-padding-mobile', '24px')}); }` : ''}
    .site-main .layout-media-band .panel { padding: 24px; }
    .site-main .inset > .container { padding: 0 ${r('--gutter-mobile', '20px')}; }${rootNames.has('--gutter-mobile') ? '\n    .container { padding-left: var(--gutter-mobile); padding-right: var(--gutter-mobile); }' : ''}
    .site-main .tone-dark .panel, .site-main .tone-light .panel, .site-main .tone-accent .panel { padding: 32px ${r('--gutter-mobile', '20px')}; }${rootNames.has('--card-padding') ? '' : `
    .site-main .card { padding: 24px; }
    .site-main .card > .media:first-child { margin: -24px -24px 24px; }`}
    .site-footer ul { columns: 1; }${pageNav ? `
    .site-main .page-nav { flex-direction: column; }` : ''}${mobileHeadings}
  }`;

  // The current section's own navigation (content-model.md § sectionNav): a row of the page's header under its nav row,
  // one line that scrolls sideways on a phone; not a <nav>, so the folded main menu's rules leave it alone.
  const sectionRow = sectionNavHtml(model.sectionNav);
  const headerHtml = chromeHtml(mapping.chrome?.header || [], 'header') + (sectionRow ? `\n  ${sectionRow}` : '');
  const sectionNavCss = sectionRow ? `
  .site-header .section-nav-row { border-bottom: 1px solid ${v('--palette-light-band-bg', '#eee')}; }
  .site-header .section-nav { display: flex; gap: 24px; overflow-x: auto; padding: 12px 0; font-size: ${v('--type-small-font-size', '14px')}; white-space: nowrap; }
  .site-header .section-nav a { text-decoration: none; }
  .site-header .section-nav a[aria-current="page"] { font-weight: 700; text-decoration: underline; text-underline-offset: 4px; }` : '';
  const html = `<!doctype html>
<html lang="${esc(md.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(md.title)}</title>
${metaTags}
<style>
${css}${sectionNavCss}
</style>
<!-- stardust:prototype
  writtenBy:        stardust:reskin/stream-render
  writtenAt:        ${now}
  page:             ${slug}
  pageUrl:          ${md.canonical || ''}
  template:         ${pageMap.template || slug}
  readArtifacts:
    - reskin/content-model/${slug}/content-model.json
    - reskin/donor-tokens.json
    - reskin/mapping.json${mapping.chrome?.model ? `\n    - ${mapping.chrome.model}/content-model.json` : ''}
  unsourcedContent: []
-->
</head>
<body>
<header class="site-header" data-canon="header">
  ${headerHtml}
</header>
<main class="site-main" data-template="${esc(pageMap.template || slug)}">
  ${edsAnchors(sections.join('\n  '))}
</main>
<footer class="site-footer${['dark', 'light', 'accent'].includes(mapping.chrome?.footerTone) ? ` tone-${mapping.chrome.footerTone}` : ''}" data-canon="footer">
  ${chromeHtml(mapping.chrome?.footer || [], 'footer')}
</footer>${headerHtml.includes('class="icon-btn nav-toggle"') ? `
<script>document.addEventListener('click', (e) => { const b = e.target.closest('.nav-toggle'); if (!b) return; const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(open)); b.closest('.site-header').classList.toggle('nav-open', open); });</script>` : ''}${headerHtml.includes('class="icon-btn nav-search-toggle"') ? `
<script>document.addEventListener('click', (e) => { const b = e.target.closest('.nav-search-toggle, .nav-search-close'); if (!b) return; const h = b.closest('.site-header'); const t = h.querySelector('.nav-search-toggle'); const open = b === t && t.getAttribute('aria-expanded') !== 'true'; t.setAttribute('aria-expanded', String(open)); h.classList.toggle('search-open', open); if (open) h.querySelector('.nav-search input').focus(); else t.focus(); });</script>` : ''}${used.tray ? `
<script>document.querySelectorAll('.site-main .tray').forEach((t) => { const b = t.querySelector('.tray-toggle'); b.addEventListener('click', () => { const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(open)); t.classList.toggle('is-open', open); }); if (!('IntersectionObserver' in window)) return; new IntersectionObserver(([e]) => { t.classList.toggle('is-pinned', !e.isIntersecting && e.boundingClientRect.top > 0); }).observe(t.previousElementSibling); });</script>` : ''}${used.tabs ? `
<script>document.addEventListener('click', (e) => { const b = e.target.closest('.site-main .tab-list [role="tab"]'); if (!b) return; b.parentElement.querySelectorAll('[role="tab"]').forEach((x) => { const on = x === b; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute('aria-controls')).hidden = !on; }); });</script>` : ''}${used.carousel ? `
<script>document.querySelectorAll('.site-main .carousel').forEach((c) => { const t = c.querySelector('.carousel-track'); const dots = [...c.querySelectorAll('.carousel-dot')]; const by = (d) => t.scrollBy({ left: d * t.clientWidth }); c.querySelector('.carousel-prev').addEventListener('click', () => by(-1)); c.querySelector('.carousel-next').addEventListener('click', () => by(1)); dots.forEach((d, i) => d.addEventListener('click', () => t.scrollTo({ left: i * t.clientWidth }))); t.addEventListener('scroll', () => { const k = Math.round(t.scrollLeft / t.clientWidth); dots.forEach((d, i) => d.setAttribute('aria-current', String(i === k))); }, { passive: true }); c.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') by(-1); else if (e.key === 'ArrowRight') by(1); }); });</script>` : ''}${used.dialog ? `
<script>document.addEventListener('click', (e) => { const o = e.target.closest('.site-main .dialog-open'); if (o) { document.getElementById(o.dataset.dialog)?.showModal(); return; } const c = e.target.closest('.dialog-close'); if (c) { c.closest('dialog').close(); return; } if (e.target.tagName === 'DIALOG') e.target.close(); });</script>` : ''}
</body>
</html>
`;
  return { html, images, slots: model.sections.length, vars: vars.length, warnings };
}

// ---- mapping.json schema (reference/mapping-json.md) ----------------------------------------------------
// Every key render() reads, with its allowed values. Keys starting with `_` or `$` are annotations
// ($schema, _note, _provenance) and are never read. Pure; exported for tests.
export const MAPPING_SCHEMA = {
  top: ['chrome', 'pages', 'blocks'],
  chrome: ['model', 'header', 'footer', 'footerTone', 'navAlign'],
  page: ['template', 'slots'],
  slot: ['module', 'layout', 'width', 'tone', 'columns', 'heading', 'inset', 'split', 'behaviour', 'dropped'],
  // Keys an older mapping may still carry: accepted, ignored, and named in mappingWarnings.
  deprecated: { slot: ['templateSection'] },
  behaviour: ['tray', 'tabs', 'accordion', 'carousel', 'dialog', 'scroll'],
  layout: ['stack', 'grid-2', 'media-band', 'overlay', 'split', 'cards', 'tiles'],
  width: ['narrow', 'wide'],
  tone: ['dark', 'light', 'accent'],
  heading: ['display', 'h2', 'h3', 'h4'],
  navAlign: ['start', 'center', 'end'],
};
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const annotation = (k) => k.startsWith('_') || k.startsWith('$');

// Validates a parsed mapping.json. models: { <slug>: content model | null } (null/absent: slot ids not
// checked); chromeModel: the chrome content model or null; slugs: pages that must be present; eds: the donor
// modules' EDS blocks (donorModulesEds) or null — with it, a slot holding a source table must take a table module.
// Returns ["<path>: <problem>", …]; empty when valid.
export function checkMapping(mapping, { models = {}, chromeModel = null, slugs = [], eds = null } = {}) {
  const S = MAPPING_SCHEMA; const out = [];
  const tableModules = eds ? [...new Set([...eds.keys(), ...Object.keys(isObj(mapping?.blocks) ? mapping.blocks : {})])].filter((id) => blockName(mapping, id, eds) === 'table') : [];
  const one = (v, allowed) => allowed.includes(v);
  const unknown = (o, allowed, at) => { for (const k of Object.keys(o)) if (!annotation(k) && !allowed.includes(k)) out.push(`${at}${k}: unknown key (allowed: ${allowed.join(', ')})`); };
  if (!isObj(mapping)) return ['(root): mapping.json must be a JSON object'];
  unknown(mapping, S.top, '');
  const ch = mapping.chrome;
  if (ch !== undefined) {
    if (!isObj(ch)) out.push('chrome: must be an object');
    else {
      unknown(ch, S.chrome, 'chrome.');
      if (ch.model !== undefined && (typeof ch.model !== 'string' || !ch.model)) out.push('chrome.model: must be a directory path holding a content-model.json');
      for (const zone of ['header', 'footer']) {
        const ids = ch[zone];
        if (ids === undefined) continue;
        if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) { out.push(`chrome.${zone}: must be an array of chrome-model slot ids`); continue; }
        if (ids.length && !ch.model) out.push(`chrome.${zone}: set but chrome.model is missing — the ${zone} renders empty`);
        if (chromeModel) for (const id of ids) if (!(chromeModel.sections || []).some((s) => s.slot === id)) out.push(`chrome.${zone}: no slot ${id} in the chrome model ${ch.model}`);
      }
      if (ch.footerTone !== undefined && !one(ch.footerTone, S.tone)) out.push(`chrome.footerTone: "${ch.footerTone}" is not ${S.tone.join(' | ')}`);
      if (ch.navAlign !== undefined && !one(ch.navAlign, S.navAlign)) out.push(`chrome.navAlign: "${ch.navAlign}" is not ${S.navAlign.join(' | ')}`);
    }
  }
  if (mapping.blocks !== undefined) {
    if (!isObj(mapping.blocks)) out.push('blocks: must be an object { "<module id>": "<eds block name>" }');
    else for (const [id, b] of Object.entries(mapping.blocks)) if (!annotation(id) && !(typeof b === 'string' && BLOCK_NAME.test(b))) out.push(`blocks.${id}: ${JSON.stringify(b)} is not an EDS block name (lower-case letters, digits, hyphens)`);
  }
  const pages = mapping.pages;
  if (!isObj(pages)) { out.push('pages: must be an object { "<slug>": { template, slots } }'); return out; }
  for (const slug of slugs) if (!isObj(pages[slug])) out.push(`pages.${slug}: missing — the page was requested but mapping.json has no entry`);
  for (const [slug, pm] of Object.entries(pages)) {
    if (annotation(slug)) continue;
    const at = `pages.${slug}`;
    if (!isObj(pm)) { out.push(`${at}: must be an object { template, slots }`); continue; }
    unknown(pm, S.page, `${at}.`);
    if (pm.template !== undefined && (typeof pm.template !== 'string' || !pm.template)) out.push(`${at}.template: must be the archetype slug (a string)`);
    if (pm.slots === undefined) continue;
    if (!isObj(pm.slots)) { out.push(`${at}.slots: must be an object { "<slot id>": { module, layout, … } }`); continue; }
    const model = models[slug];
    const have = model ? new Set((model.sections || []).map((s) => s.slot)) : null;
    // A source behaviour (content-model.md § Behaviour) is kept or dropped with a why, never silently.
    for (const sec of model?.sections || []) {
      const m = isObj(pm.slots[sec.slot]) ? pm.slots[sec.slot] : {};
      const kept = typeof m.behaviour === 'string' ? m.behaviour.trim().split(/\s+/) : [];
      for (const b of Object.keys(sec.behaviour || {})) {
        // a dialog is kept by default (render), never dropped
        if (b === 'dialog') continue;
        if (!kept.includes(b) && !(isObj(m.dropped) && m.dropped[b])) out.push(`${at}.slots.${sec.slot}: the source's ${b} behaviour is neither kept (behaviour: "${b}") nor dropped with a why (dropped.${b})`);
      }
      for (const b of kept) if (S.behaviour.includes(b) && !sec.behaviour?.[b]) out.push(`${at}.slots.${sec.slot}.behaviour: "${b}" — the content model records no ${b} for this slot`);
    }
    for (const [id, m] of Object.entries(pm.slots)) {
      if (annotation(id)) continue;
      const sat = `${at}.slots.${id}`;
      if (have && !have.has(id)) out.push(`${sat}: no slot ${id} in the content model (slots: ${[...have].join(', ') || 'none'})`);
      if (!isObj(m)) { out.push(`${sat}: must be an object`); continue; }
      unknown(Object.fromEntries(Object.entries(m).filter(([k]) => !S.deprecated.slot.includes(k))), S.slot, `${sat}.`);
      if (m.module !== undefined && (typeof m.module !== 'string' || !m.module.trim())) out.push(`${sat}.module: must be a donor module id (e.g. "M2")`);
      if (m.layout !== undefined) {
        const parts = typeof m.layout === 'string' ? m.layout.trim().split(/\s+/) : [];
        const bad = parts.filter((l) => !S.layout.includes(l));
        if (!parts.length || parts[0] === '' || bad.length) out.push(`${sat}.layout: "${m.layout}" is not space-separated ${S.layout.join(' | ')}`);
        if (parts.includes('overlay') && !parts.includes('media-band') && !parts.includes('cards')) out.push(`${sat}.layout: overlay needs media-band or cards (the image it darkens)`);
        if (parts.includes('tiles') && parts.some((l) => ['cards', 'split', 'media-band', 'overlay'].includes(l))) out.push(`${sat}.layout: tiles stands alone (each tile takes its own backdrop image as its cover)`);
      }
      for (const k of ['width', 'tone', 'heading']) if (m[k] !== undefined && !one(m[k], S[k])) out.push(`${sat}.${k}: "${m[k]}" is not ${S[k].join(' | ')}`);
      // A split puts its image beside the text: only where the source does (capture's side; an older capture has none).
      const sec = model?.sections?.find((x) => x.slot === id);
      const parts = typeof m.layout === 'string' ? m.layout.split(/\s+/) : sec ? defaultLayout(sec).split(/\s+/) : [];
      const im = sec?.ordered?.find((n) => n.kind === 'image');
      const pair = sec?.parts?.find((p) => p.kind === 'media')?.range;
      const splitIm = pair ? sec.ordered.slice(...pair).find((n) => n.kind === 'image') : im;
      if (parts.includes('split') && splitIm && 'side' in splitIm && !splitIm.side) out.push(`${sat}: layout split, but the source's image is not beside its text (capture side) — keep its place: stack, or cards for a card`);
      // Text the source sets straight on its image (capture backdrop bare) keeps no panel box: overlay.
      if (parts.includes('media-band') && !parts.includes('overlay') && im?.backdrop === 'bare') out.push(`${sat}: layout media-band, but the source's text sits bare on its image (capture backdrop) — add overlay: media-band overlay`);
      // Text the source sets on its image (capture backdrop) stays on it: any other layout stacks the image above the text.
      const backed = sec?.ordered?.filter((n) => n.kind === 'image' && n.backdrop) || [];
      const tiles = tilesOk(sec?.tiles, sec?.ordered?.length || 0) ? sec.tiles : null;
      if (backed.length && !parts.includes('media-band') && !(parts.includes('cards') && parts.includes('overlay')) && !(parts.includes('tiles') && tiles)) {
        const want = backed.length > 1 ? (tiles ? 'tiles' : 'cards overlay') : backed[0].backdrop === 'bare' ? 'media-band overlay' : 'media-band';
        out.push(`${sat}: the source sets its text on ${backed.length > 1 ? `${backed.length} images` : 'its image'} (capture backdrop), but layout ${m.layout ? `"${m.layout}"` : '(none)'} stacks the image above the text — use ${want}`);
      }
      // The source's measure and card row (capture measure, row): a narrow panel (550px) or fewer columns squeeze it.
      if (sec?.measure > 600 && m.width !== 'wide') out.push(`${sat}: the source's content spans ${sec.measure}px (capture measure), but width ${m.width ? `"${m.width}"` : '(default narrow)'} holds it to 550px — use width: wide`);
      // Components the source sets side by side (capture tiles): a stack piles them up; a card grid keeps them only when
      // its cards are those components.
      if (tiles && !parts.includes('tiles') && (parts.every((l) => ['stack', 'grid-2'].includes(l)) || (parts.includes('cards') && findRepeat(sec.ordered)?.count !== tiles.length))) {
        out.push(`${sat}: the source sets ${tiles.length} parts side by side in ${new Set(tiles.map((t) => t.row)).size} row(s) (capture tiles), but layout ${m.layout ? `"${m.layout}"` : '(none)'} ${parts.includes('cards') ? 'regroups them as other cards' : 'stacks them'} — use tiles`);
      }
      if (sec?.row > 1 && parts.includes('cards')) {
        const rep = findRepeat(sec.ordered);
        const cols = Number.isInteger(m.columns) && m.columns > 0 ? m.columns : rep && (rep.count === 1 || rep.count % 3 === 0) ? 3 : 2;
        if (cols < sec.row) out.push(`${sat}: the source sets ${sec.row} cards in a row (capture row), but the grid is ${cols} wide — use columns: ${sec.row}`);
      }
      // A kit table wins for a source table (mapping-brief.md § Content fit): any other module puts it in a block that is not a table.
      // Not a split whose image comes before the table: an image-and-text teaser with its table below (.split-below).
      const cellAt = sec?.ordered?.findIndex((n) => n.cell) ?? -1;
      const teaser = parts.includes('split') && cellAt > 0 && sec.ordered.slice(0, cellAt).some((n) => n.kind === 'image');
      if (tableModules.length && typeof m.module === 'string' && cellAt >= 0 && !teaser && !tableModules.includes(m.module)) {
        const b = blockName(mapping, m.module, eds);
        out.push(`${sat}.module: ${m.module} is ${b === null ? 'default content' : `the ${b} block`}, but the source authors a table here — map it to the kit's table module (${tableModules.join(', ')}; mapping-brief.md § Content fit)`);
      }
      if (m.columns !== undefined && !(Number.isInteger(m.columns) && m.columns > 0)) out.push(`${sat}.columns: ${JSON.stringify(m.columns)} is not a positive integer`);
      if (m.inset !== undefined && !(typeof m.inset === 'string' && /^\d+(\.\d+)?(px|rem|%)$/.test(m.inset))) out.push(`${sat}.inset: ${JSON.stringify(m.inset)} is not a length (px | rem | %)`);
      if (m.split !== undefined && !(typeof m.split === 'string' && /^(\d+(\.\d+)?(px|fr|%) ?){2}$/.test(m.split.trim()))) out.push(`${sat}.split: ${JSON.stringify(m.split)} is not two column tracks (px | fr | %)`);
      if (m.behaviour !== undefined) {
        const parts = typeof m.behaviour === 'string' ? m.behaviour.trim().split(/\s+/).filter(Boolean) : [];
        if (!parts.length || parts.some((b) => !S.behaviour.includes(b))) out.push(`${sat}.behaviour: ${JSON.stringify(m.behaviour)} is not space-separated ${S.behaviour.join(' | ')}`);
      }
      if (m.dropped !== undefined) {
        if (!isObj(m.dropped)) out.push(`${sat}.dropped: must be an object { "<behaviour>": "<why>" }`);
        else for (const [b, why] of Object.entries(m.dropped)) {
          if (annotation(b)) continue;
          if (!S.behaviour.includes(b)) out.push(`${sat}.dropped.${b}: not a behaviour (${S.behaviour.join(' | ')})`);
          else if (typeof why !== 'string' || !why.trim()) out.push(`${sat}.dropped.${b}: needs the why, a non-empty string`);
          // Tabs lay over any module's stream, a cards layout's grids included; an accordion over any but cards
          // (render.md § Behaviour). A cards layout may still drop either: its items are the cards.
          else if (b === 'carousel' || b === 'dialog') out.push(`${sat}.dropped.${b}: a ${b} renders over any module and layout — keep it (behaviour: "${b}")`);
          else if (['tabs', 'accordion'].includes(b) && !(typeof m.layout === 'string' && m.layout.split(/\s+/).includes('cards'))) out.push(`${sat}.dropped.${b}: ${b === 'tabs' ? 'tabs render over any module — keep them' : 'an accordion renders over any module but cards — keep it'} (behaviour: "${b}")`);
        }
      }
    }
  }
  return out;
}

// A card: the source sets the slot's last image above its text (capture side null, not beside it), then a
// heading below the section's own and copy — a teaser after the section copy, alone or the last of a set.
// Captures without side are not judged.
const headingLevel = (n) => (n.kind === 'heading' ? Number(String(n.level).replace(/\D/g, '')) || 0 : 0);
function cardBelowCopy(ordered = []) {
  const k = ordered.findLastIndex((n) => n.kind === 'image');
  if (k < 0 || !('side' in ordered[k]) || ordered[k].side) return false;
  const lead = ordered.slice(0, k).map(headingLevel).find(Boolean);
  const subs = ordered.slice(k + 1).map(headingLevel).filter(Boolean);
  return Boolean(lead && subs.length && subs.every((l) => l > lead) && ordered.slice(k + 1).some((n) => ['paragraph', 'text'].includes(n.kind)));
}
// Advisory, never a --check problem (a sub-section can look the same): printed on stderr by --check,
// render and --deploy-map, which exit as they would without it.
export function mappingWarnings(mapping, { models = {} } = {}) {
  const out = [];
  if (!isObj(mapping?.pages)) return out;
  for (const [slug, pm] of Object.entries(mapping.pages)) {
    if (annotation(slug) || !isObj(pm?.slots)) continue;
    for (const [id, m] of Object.entries(pm.slots)) {
      for (const k of MAPPING_SCHEMA.deprecated.slot) if (isObj(m) && k in m) out.push(`pages.${slug}.slots.${id}.${k}: deprecated, ignored — remove it`);
    }
    for (const sec of models[slug]?.sections || []) {
      const m = pm.slots[sec.slot];
      const opposite = { dark: 'light', light: 'dark' };
      if (isObj(m) && sec.tone && m.tone === opposite[sec.tone]) out.push(`pages.${slug}.slots.${sec.slot}: tone "${m.tone}", but the source's band is ${sec.tone} (capture tone) — the mapping wins; drop tone to follow the source`);
      // A row the source sets across (capture row) that a mapped stack or grid-2 piles up 1-across, the source columns aside.
      if (isObj(m) && sec.row > 1 && !tilesOk(sec.tiles, sec.ordered?.length || 0) && typeof m.layout === 'string' && m.layout.split(/\s+/).every((l) => ['stack', 'grid-2'].includes(l))) out.push(`pages.${slug}.slots.${sec.slot}: the source sets ${sec.row} items in a row (capture row), but layout "${m.layout}" stacks them — map tiles (laid out from the source measurements, --spec-dir) or cards with columns: ${sec.row}`);
      if (!isObj(m) || (typeof m.layout === 'string' && m.layout.split(/\s+/).includes('cards'))) continue;
      if (cardBelowCopy(sec.ordered)) out.push(`pages.${slug}.slots.${sec.slot}: a card? the source sets its last image above, not beside, a sub-heading and its text — a card, alone or in a set, is layout cards with the card set's module (the deployed block follows the module, not the layout)`);
    }
  }
  return out;
}

// ---- --deploy-map: block-roundtrip's --map arguments (reference/deployed-leg.md § Recipe) ----------------
const BLOCK_NAME = /^[a-z][a-z0-9-]*$/;
// The EDS block a module becomes: mapping.json blocks.<module id>, else the module's EDS block in
// donor-modules.md (eds: Map(id → { block, variant }), donorModulesEds — deploy Step 2, null = default content),
// else the module id lower-cased (M4 → m4).
export const blockName = (mapping, module, eds = null) => {
  if (isObj(mapping?.blocks) && typeof mapping.blocks[module] === 'string') return mapping.blocks[module];
  const e = eds?.get?.(module);
  return e ? e.block : String(module).toLowerCase();
};
// One block per EDS block of a page's mapped modules (several modules → one block, each its variant), its
// instances (section[data-slot]) in page order — the content model's slot order when given, else the
// mapping's. Slots with no module (new-module, carried-invisible) are listed apart: they are not a donor
// block; so are slots whose module deploy Step 2 makes default content (defaultContent). Pure; exported.
export function deployMap(mapping, slug, model = null, eds = null) {
  const pm = mapping?.pages?.[slug];
  if (!isObj(pm)) throw new SetupError(`mapping.json has no pages.${slug}`);
  const slots = isObj(pm.slots) ? pm.slots : {};
  const order = model ? (model.sections || []).map((x) => x.slot) : Object.keys(slots).filter((k) => !annotation(k));
  const byBlock = new Map(); const unmapped = []; const defaultContent = [];
  for (const id of order) {
    const m = slots[id];
    if (!m?.module) { unmapped.push(id); continue; }
    const b = blockName(mapping, m.module, eds);
    if (b === null) { defaultContent.push(id); continue; }
    if (!byBlock.has(b)) byBlock.set(b, { block: b, modules: [], slots: [], variants: {} });
    const e = byBlock.get(b); e.slots.push(id); if (!e.modules.includes(m.module)) e.modules.push(m.module);
    const v = typeof mapping?.blocks?.[m.module] === 'string' ? null : eds?.get?.(m.module)?.variant;
    if (v) e.variants[m.module] = v;
  }
  const blocks = [...byBlock.values()].map((e) => ({ ...e, selector: e.slots.map((id) => `section[data-slot="${id}"]`).join(',') }));
  const sectionNav = sectionNavDoc(model?.sectionNav);
  return { blocks, unmapped, defaultContent, ...(sectionNav ? { sectionNav } : {}), args: blocks.map((e) => `--map '${e.block}=${e.selector}'`).join(' ') };
}

// ---- capture smells (used by capture-content) -----------------------------------------------------------
// The scope warnings capture-content prints, minus the known false positives: an all-whole ("!") scope
// (chrome, a single-form page) is one slot per element by design and may not hold the h1; a slot that
// carries most of the text but is a repeating run (findRepeat covers ≥60% of its stream) is a card grid,
// not a page-wide wrapper. Returns { warnings[], notes[] }. Pure; exported.
export function captureSmells(model) {
  const warnings = []; const notes = [];
  const sections = model?.sections || [];
  const scope = Array.isArray(model?.scope) ? model.scope : [];
  const wholeOnly = scope.length > 0 && scope.every((d) => d.whole);
  if (model?.coverage?.h1InScope === false) {
    if (wholeOnly) notes.push('the page h1 is outside the scope — expected for a whole-element ("!") capture such as chrome');
    else warnings.push('the page h1 is OUTSIDE the declared scope — the top failure mode (hero living in <header>). Widen --scope.');
  }
  const total = (model?.visibleTextNormalized || '').length;
  const largest = sections.reduce((m, s) => ((s.visibleText || '').length > (m?.visibleText || '').length ? s : m), null);
  const share = total && largest ? largest.visibleText.length / total : 0;
  const smell = 'wrapper-scope smell — fewer slots than visible sections, or one mega-slot. Scope DEEPER so the real sections become the scope\'s children (content-model.md § Scope discovery step 3b).';
  if (wholeOnly) {
    if (sections.length < 3 || share > 0.5) notes.push(`granularity not checked: every scope part is whole ("!"), one slot per element by design`);
  } else if (sections.length < 3) warnings.push(smell);
  else if (share > 0.5) {
    const ord = largest.ordered || []; const rep = findRepeat(ord);
    const cover = rep && ord.length ? (rep.bounds[rep.count] - rep.start) / ord.length : 0;
    if (cover >= 0.6) notes.push(`${largest.slot} carries ${Math.round(share * 100)}% of the scope text but is a repeating run (${rep.count} items) — a card grid, not a wrapper`);
    else warnings.push(smell);
  }
  return { warnings, notes };
}

// ---- image localization (CLI) -------------------------------------------------------------------------
// <host>/<path> under img/, unsafe characters folded; an extensionless URL takes an extension from its
// content type. A query becomes a short hash on the file name — image proxies (/_image?href=…,
// /_next/image?url=…) serve every image from one path, so dropping it would collapse them. Pure; exported.
export function localSubpath(u, contentType = '') {
  const x = new URL(u);
  const clean = (s) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
  const parts = decodeURIComponent(x.pathname).split('/').filter(Boolean).map(clean);
  let file = parts.pop() || 'index';
  const q = x.search.length > 1 ? `-${createHash('sha1').update(x.search).digest('hex').slice(0, 8)}` : '';
  const m = file.match(/^(.*?)(\.[a-z0-9]{2,5})$/i);
  if (m) file = `${m[1]}${q}${m[2]}`;
  else {
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif' }[contentType.split(';')[0].trim()];
    file = `${file}${q}${ext ? `.${ext}` : ''}`;
  }
  return posix.join('img', clean(x.hostname), ...parts, file);
}

// Bot-managed CDNs 403 a bare fetch: send the shared live-session real-Chrome UA + headers and the page as
// Referer. live-session.mjs is the diff skill's (plugin tree or project-copy layout), loaded only here.
async function browserHeaders(referer) {
  const here = dirname(fileURLToPath(import.meta.url));
  const file = ['../../diff/scripts/live-session.mjs', '../diff/live-session.mjs'].map((p) => resolve(here, p)).find((p) => existsSync(p));
  const h = { Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8', ...(referer ? { Referer: referer } : {}) };
  if (!file) return h;
  const { REAL_CHROME_UA, standardHeaders } = await import(pathToFileURL(file).href);
  const { Accept, 'Upgrade-Insecure-Requests': _u, ...rest } = standardHeaders();
  return { 'User-Agent': REAL_CHROME_UA, ...rest, ...h };
}

async function localize(urls, assetsDir, referer) {
  const map = new Map(); const failed = [];
  const headers = await browserHeaders(referer);
  for (const u of urls) {
    if (!/^https?:/i.test(u)) continue;
    try {
      const res = await fetch(u, { redirect: 'follow', headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const file = join(assetsDir, ...localSubpath(u, res.headers.get('content-type') || '').split('/'));
      const clash = [...map].find(([k, f]) => f === file && k !== u);
      if (clash) throw new Error(`local path collides with ${clash[0]}`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      map.set(u, file);
    } catch (e) { failed.push({ url: u, why: e.message }); }
  }
  return { map, failed };
}

// argv → { pos[], flags }; a value flag needs a value, an unknown flag is a usage error.
const VALUE_FLAGS = ['--dir', '--mapping', '--out', '--model-dir', '--type', '--spec-dir'];
const BOOL_FLAGS = ['--localize-images', '--check', '--register', '--deploy-map', '--help', '-h'];
function parseArgs(argv) {
  const o = { pos: [], dir: 'stardust' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_FLAGS.includes(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new SetupError(`${a} needs a value`);
      o[a.slice(2)] = v;
    } else if (BOOL_FLAGS.includes(a)) o[a.replace(/^-+/, '')] = true;
    else if (a.startsWith('-')) throw new SetupError(`unknown option ${a}`);
    else o.pos.push(a);
  }
  return o;
}

function readJsonFile(p, what) {
  if (!existsSync(p)) throw new SetupError(`missing ${what}: ${p}`);
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { throw new SetupError(`${what} is not valid JSON: ${p} (${e.message})`); }
}
// The donor modules' EDS blocks (deploy Step 2), or null when donor-modules.md is not written yet.
const edsOf = (dir) => { const md = join(dir, 'reskin', 'donor-modules.md'); return existsSync(md) ? donorModulesEds(readFileSync(md, 'utf8')) : null; };
const optionalJson = (p) => { try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; } catch { return null; } };

// --check: validate mapping.json against the schema and the content models on disk. No render, no writes.
function checkCli(o, mappingFile, modelDir) {
  let mapping;
  try { mapping = JSON.parse(readFileSync(mappingFile, 'utf8')); } catch (e) {
    if (!existsSync(mappingFile)) throw new SetupError(`missing mapping.json: ${mappingFile}`);
    console.log(`${mappingFile}: not valid JSON (${e.message})`); return 1;
  }
  const slugs = o.pos;
  const pageSlugs = isObj(mapping?.pages) ? Object.keys(mapping.pages).filter((k) => !annotation(k)) : [];
  const models = {}; const unmodelled = [];
  for (const slug of new Set([...slugs, ...pageSlugs])) {
    models[slug] = optionalJson(join(modelDir, slug, 'content-model.json'));
    if (!models[slug] && pageSlugs.includes(slug)) unmodelled.push(slug);
  }
  const chromeDir = isObj(mapping?.chrome) && typeof mapping.chrome.model === 'string' ? mapping.chrome.model : null;
  const chromeModel = chromeDir ? optionalJson(join(chromeDir, 'content-model.json')) : null;
  const problems = checkMapping(mapping, { models, chromeModel, slugs, eds: edsOf(o.dir) });
  if (chromeDir && !chromeModel) problems.push(`chrome.model: no content-model.json under ${chromeDir}`);
  if (unmodelled.length) console.error(`note: no content model under ${modelDir} for ${unmodelled.join(', ')} — their slot ids are not checked`);
  for (const p of problems) console.log(p);
  for (const w of mappingWarnings(mapping, { models })) console.error(`warning: ${w}`);
  const slots = pageSlugs.reduce((n, s) => n + (isObj(mapping.pages[s]?.slots) ? Object.keys(mapping.pages[s].slots).length : 0), 0);
  console.error(problems.length ? `${mappingFile}: ${problems.length} problem(s)` : `${mappingFile}: ok — ${pageSlugs.length} page(s), ${slots} slot(s)`);
  return problems.length ? 1 : 0;
}

// ---- --register: the rendered page into state.json (flow reskin only) ----------------------------------
const LIFECYCLE = ['extracted', 'directed', 'prototyped', 'approved', 'migrated'];
// Which lifecycle move a rendered page gets; applies it to `state` through state.mjs's advance().
// A page of a type that already has an approved/migrated archetype is a sibling: it goes no further than
// `directed`, the status migrate renders at the sibling tier (Path A′; `prototyped` is skipped by
// `migrate render --all`). Any other page behind `prototyped` advances to it (its history entry, stale
// cleared). A page at `prototyped` or later only gets its path (a re-render is gated and recorded again;
// preflight compares the recorded prototype sha). `type`, when given, is written to the page first (it decides
// the sibling role). Returns { slug, from, to, role, changed, typed? } or null.
export function registerRendered(state, slug, prototypePath, { advance, at, type = null }) {
  const page = (state.pages || []).find((p) => p.slug === slug);
  if (!page) return null;
  let typed = null;
  if (type && page.type !== type) { typed = { from: page.type || null, to: type }; page.type = type; }
  const from = page.status; const i = LIFECYCLE.indexOf(from);
  const sibling = !!page.type && state.pages.some((p) => p.slug !== slug && p.type === page.type && ['approved', 'migrated'].includes(p.status));
  const role = sibling ? 'sibling' : 'page';
  const to = i < 0 || i >= 2 ? from : sibling ? 'directed' : 'prototyped';
  const t = typed ? { typed } : {};
  if (to !== from) { advance(state, [slug], { to, prototype: prototypePath, at }); return { slug, from, to, role, changed: true, ...t }; }
  const changed = page.prototypePath !== prototypePath || !!typed;
  page.prototypePath = prototypePath;
  return { slug, from, to, role, changed, ...t };
}

export const PAGE_TYPE = /^[a-z0-9][a-z0-9_-]*$/i;

async function stateLib() {
  const here = dirname(fileURLToPath(import.meta.url));
  const file = [['..', '..', 'stardust', 'scripts', 'state.mjs'], ['..', 'stardust', 'state.mjs']].map((p) => join(here, ...p)).find((p) => existsSync(p));
  if (!file) throw new SetupError('--register needs state.mjs (skills/stardust/scripts/state.mjs, or its project copy stardust/scripts/stardust/state.mjs)');
  return import(pathToFileURL(file).href);
}

// Loads <dir>/state.json for --register and refuses outside flow reskin, before anything is rendered.
async function registerSetup(dir, slug, type = null) {
  const lib = await stateLib();
  let r; try { r = lib.readState(dir); } catch (e) { throw new SetupError(`--register: ${e.message}`); }
  if (r.state.flow !== 'reskin') throw new SetupError(`--register: ${r.file} flow is ${r.state.flow ? `"${r.state.flow}"` : 'unset'} — only a flow "reskin" project registers reskin pages (render without --register)`);
  const page = r.state.pages.find((p) => p.slug === slug);
  if (type && page?.type && page.type !== type && ['approved', 'migrated'].includes(page.status)) {
    throw new SetupError(`--type: ${slug} is ${page.status} as type "${page.type}" — re-typing it would move its archetype/sibling role; change it deliberately with state.json, then re-gate and re-approve`);
  }
  return { lib, ...r, type };
}

function registerCli({ lib, state, file, type }, slug, out, dir) {
  const root = dirname(resolve(dir));
  const prototypePath = relative(root, out).split(sep).join('/');
  const at = lib.nowIso();
  const r = registerRendered(state, slug, prototypePath, { advance: lib.advance, at, type });
  if (!r) { console.log(`note: ${slug} is not a page in ${file} — not registered`); return; }
  if (r.changed) { state._provenance = lib.stampProvenance(state._provenance, 'stardust:reskin', at); lib.writeState(file, state); }
  const move = r.to === r.from ? `stays ${r.from}` : `${r.from} → ${r.to}`;
  console.log(`registered ${slug}: prototypePath ${prototypePath}${r.typed ? `, type ${r.typed.from ? `${r.typed.from} → ` : ''}${r.typed.to}` : ''}, ${move}${r.role === 'sibling' ? ' (sibling of an approved archetype: migrate renders it at the sibling tier)' : ''}${r.changed ? '' : ' (unchanged)'}`);
  if (['approved', 'migrated'].includes(r.from)) console.log(`note: ${slug} is ${r.from}; re-run its gates and reskin-ledger.mjs record ${slug} (preflight fails a prototype changed since it was recorded)`);
}

// Render and --deploy-map refuse what --check refuses for <slug> (Phase 3: --check exits 0 first), so a
// later mapping edit — a gate fix — cannot skip it. Other pages' problems do not block this one.
function refusePage(mapping, slug, model, chromeModel, what, eds = null) {
  const models = model ? { [slug]: model } : {};
  const mine = (p) => !p.startsWith('pages.') || p.startsWith(`pages.${slug}.`) || p.startsWith(`pages.${slug}:`);
  const problems = checkMapping(mapping, { models, chromeModel, eds }).filter(mine);
  for (const w of mappingWarnings(mapping, { models })) console.error(`warning: ${w}`);
  for (const p of problems) console.error(p);
  if (problems.length) console.error(`stream-render: ${problems.length} mapping.json problem(s) for ${slug} (as --check) — nothing ${what}`);
  return problems.length > 0;
}

async function main(argv) {
  const o = parseArgs(argv);
  if (o.help || o.h) { console.log(HELP); return 0; }
  const { dir } = o;
  const mappingFile = o.mapping || join(dir, 'reskin', 'mapping.json');
  const modelDir = o['model-dir'] || join(dir, 'reskin', 'content-model');
  if (o.type !== undefined && !o.register) throw new SetupError('--type needs --register (it writes the page type in state.json)');
  if (o.type !== undefined && !PAGE_TYPE.test(o.type)) throw new SetupError(`--type "${o.type}" is not a page type name (letters, digits, - and _)`);
  if (o.check) return checkCli(o, mappingFile, modelDir);
  const slug = o.pos[0];
  if (!slug) { console.error(HELP); return 2; }
  if (o.pos.length > 1) throw new SetupError(`one <slug> per ${o['deploy-map'] ? '--deploy-map' : 'render'} (got ${o.pos.join(', ')})`);
  if (o['deploy-map']) {
    const eds = edsOf(dir);
    const mapping = readJsonFile(mappingFile, 'mapping.json');
    const model = optionalJson(join(modelDir, slug, 'content-model.json'));
    if (refusePage(mapping, slug, model, null, 'printed', eds)) return 1;
    const dm = deployMap(mapping, slug, model, eds);
    console.log(dm.args);
    for (const b of dm.blocks) console.error(`${b.block} (${b.modules.map((m) => (b.variants[m] ? `${m}: ${b.variants[m]}` : m)).join(', ')}): ${b.slots.join(', ')}`);
    if (dm.defaultContent.length) console.error(`default content (deploy Step 2 D1), no block: ${dm.defaultContent.join(', ')}`);
    if (dm.unmapped.length) console.error(`no module, not a donor block: ${dm.unmapped.join(', ')} — default content, or give the slot a module in mapping.json`);
    if (dm.sectionNav) console.error(`section nav: page metadata nav=${dm.sectionNav.metadata.nav}; author ${dm.sectionNav.path} as the site /nav plus a section row of ${dm.sectionNav.links.length} link(s): ${dm.sectionNav.links.map((l) => `${l.text}${l.current ? ' (current)' : ''}`).join(', ')} (render.md § Section navigation)`);
    return 0;
  }
  const reg = o.register ? await registerSetup(dir, slug, o.type || null) : null;
  const readJson = readJsonFile;
  const mapping = readJson(mappingFile, 'mapping.json');
  const model = readJson(join(modelDir, slug, 'content-model.json'), `content model for ${slug}`);
  const tokens = readJson(join(dir, 'reskin', 'donor-tokens.json'), 'donor-tokens.json');
  const chromeModel = mapping.chrome?.model ? readJson(join(mapping.chrome.model, 'content-model.json'), 'chrome content model') : null;
  const out = resolve(o.out || join(dir, 'reskin', 'pages', `${slug}.html`));
  // The source measurements parity-gate caches (<slug>-1440.json, <slug>-360.json) lay out what the mapping leaves open.
  const specDir = o['spec-dir'] || join(dir, 'reskin', 'spec');
  const specs = Object.fromEntries([1440, 360].map((w) => { const p = join(specDir, `${slug}-${w}.json`); return [w, existsSync(p) ? readJson(p, `source measurements ${w}`) : null]; }));
  if (!specs[1440] && !specs[360]) console.log(`[stream-render] no source measurements for ${slug} — run parity-gate --capture-only first`);
  const input = { slug, model, tokens, mapping, chromeModel, hints: slotHints(model, specs) };
  if (mapping?.pages?.[slug] && refusePage(mapping, slug, model, chromeModel, 'rendered or written', edsOf(dir))) return 1;

  let result = render(input);
  if (o['localize-images']) {
    const assetsDir = resolve(dir, 'prototypes', 'assets');
    const loc = await localize(result.images, assetsDir, model.metadata?.canonical || model.url || undefined);
    // The page's own assets/ mirror: src="assets/img/…" resolves from the page in a browser and, through
    // migrate's `assets/` prefix, against its default --proto-dir (<dir>/prototypes).
    const pageAssets = join(dirname(out), 'assets');
    const local = new Map([...loc.map].map(([u, file]) => {
      const mirror = join(pageAssets, relative(assetsDir, file));
      if (resolve(mirror) !== resolve(file)) { mkdirSync(dirname(mirror), { recursive: true }); copyFileSync(file, mirror); }
      return [u, mirror];
    }));
    const rel = (file) => relative(dirname(out), file).split(sep).join('/');
    result = render({ ...input, resolveImg: (u) => (local.has(u) ? { src: rel(local.get(u)), source: u } : { src: u }) });
    console.log(`localized ${loc.map.size}/${result.images.length} image(s) → ${relative(process.cwd(), assetsDir)}/img/`);
    for (const f of loc.failed) console.error(`WARN image kept remote: ${f.url} (${f.why})`);
  }
  const typeFile = typeCssPath(dir, slug);
  const figmaType = existsSync(typeFile);
  if (figmaType) result = { ...result, html: injectTypeCss(result.html, readFileSync(typeFile, 'utf8')) };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, result.html);
  if (figmaType) console.log(`figma type: ${relative(process.cwd(), typeFile)} → <style data-figma-type>`);
  console.log(`rendered ${slug} → ${relative(process.cwd(), out)} (${result.slots} slot(s), ${result.vars} token vars)`);
  if (reg) registerCli(reg, slug, out, dir);
  for (const w of result.warnings) console.log(`warning: ${w}`);
  if (!existsSync(join(dir, 'reskin', 'mapping.md'))) console.error('note: reskin/mapping.md (the human mapping brief) is missing — Phase 3 requires it');
  return 0;
}

function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && safeRealpath(fileURLToPath(import.meta.url)) === safeRealpath(process.argv[1])) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(`stream-render: ${e.message}`);
    process.exit(e instanceof SetupError ? 2 : 1);
  });
}
