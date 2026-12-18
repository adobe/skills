#!/usr/bin/env node
/**
 * skills/deploy/scripts/qa-gate.mjs — the stock Local-QA assertion gate (#101).
 *
 * Three e2e runs showed every conversion hand-rolling an ad-hoc probe.mjs
 * (~3–5 min each) asserting the same invariants the section schema already
 * encodes. This is that probe, bundled: point it at the HARNESS page (through
 * the dev server) and the page's eds-schema JSON and it asserts the whole
 * decoration contract in one run.
 *
 *   node skills/deploy/scripts/qa-gate.mjs http://localhost:3000/stardust/.work/harness/page.html \
 *        --schema stardust/eds-schema/<page>.json [--join <join.json>] [--sizing <file> | --no-cap] [--maxw <px>] [--full-bleed hero,band]
 *        [--h1 <n>]
 *
 *   --sizing <file>  the measured sizing model (default stardust/replica/sizing.json, written by
 *                    cap-probe.mjs --write-sizing): probeWidth sets the wide pass's viewport,
 *                    containerMaxWidth is the cap asserted there and the --maxw default (1340 when
 *                    fluid). No model is a setup error (exit 2), never a silent default. The URL
 *                    may be the harness or the published origin — the cap assert is the same on both.
 *   --no-cap         a prototype with no captured source: no model is read, the wide width is
 *                    derived from the build and the outer cap is not asserted (one WARN line).
 *   --h1 <n>         the <h1> count the page must have (default 1). A reskin passes the source page's
 *                    count (its content model): a source with no h1, or two, keeps it.
 *
 * Writes: nothing — PASS/WARN/FAIL lines go to stdout.
 *
 * Exit 2: usage, or a setup error (browser.mjs, playwright, cap-probe.mjs or the sizing model missing).
 * Asserts (FAIL → exit 1):
 *   - the runtime booted: body.appear present (a blank render = harness bug, #40)
 *   - exactly one <h1> (--h1 <n> for another count), no heading nested inside it (#35/#55)
 *   - >0 sections; every [data-block-name] reaches data-block-status="loaded" (an EDS widget
 *     is a `widget` block loaded from widgets/<path>/<name>.* — the dev server must serve widgets/)
 *   - zero pageerror events; zero broken images (loaded but naturalWidth 0)
 *   - every block instance renders non-empty (height > 5px, has child elements); a block inside a
 *     closed tab panel ([role=tabpanel] hidden or not displayed) is not laid out, so it is skipped
 *   - schema unit counts: each schema section with repeats count N≥2 renders
 *     ≥N units in its matching page block (only item groups count: isItemGroup —
 *     a run of prose paragraphs is no repeat unit), matched by ORDER among the non-chrome
 *     sections, never by section name (grid/flex children or unit-level
 *     headings — the 1-of-N / 0-of-N segmentation collapse, #48/#52/#62).
 *     --join <join.json> (figma-gate's join on the preview: { sections: [{ slot, index }] })
 *     matches a schema section that carries a slot to the block in its joined
 *     main > div instead: a section holding no block no longer shifts the rest.
 *   - per slot (a schema section with `photos`, matched to main [data-slot] on the page, measured at the
 *     schema's width): no fewer photos than the schema (an <img> or a painted background photo of 100×100 px
 *     or more — a band photo published as plain text is lost); where a schema row holds 2+ units (a unit:
 *     the outermost element with one h2–h6 whose grid/flex parent has another), the same units per row, row
 *     for row, each row's tallest unit within 10% of the schema's height.
 *   - wide pass at the DERIVED width (#13 → #124): the viewport is the sizing model's probeWidth
 *     (max(2560, largest captured cap × 1.25) — never a fixed 1600/1920: a probe at a cap's
 *     own width cannot see the cap). It asserts the OUTER cap
 *     through the shared ../../replica/scripts/cap-probe.mjs (probePage): the page's content
 *     cap (main / section scaffold) must hold within ±20 px of containerMaxWidth — FAIL names
 *     the scaffold rule (recorded: a build declared --container-max and never applied it,
 *     rendered edge to edge at every width, and both pixel gates passed because 1440 is
 *     narrower than the cap). A null containerMaxWidth asserts that the build adds no cap.
 *     Then the per-block check: content boxes stay ≤ --maxw unless the block is genuinely
 *     full-bleed in the schema order — over-wide boxes print as WARN.
 *   - --full-bleed a,b (the INVERSE of #13): for blocks the prototype renders
 *     edge-to-edge, the block's section wrapper must compute the full viewport
 *     width. A template-level cap (`main > .section > div { max-width }`) that
 *     out-specifies the block's own `max-width: none` squeezes heroes, dark
 *     bands and card grids into a capped column with white gutters — it reads
 *     as a block bug and shipped three times before the template rule was
 *     found. WARN with the measured widths (cross-check the template CSS).
 *
 * Deliberately NOT here: CLS (deployed-URL only — the harness false-passes,
 * #100/#101), content/visual-diff (Step 10, deployed-URL only), and
 * interactive drives (#28 — hand-write those per block).
 */
/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax */
import fs from 'fs';
import { fileURLToPath } from 'url';

const CHROME = ['header', 'footer'];

const ITEM_TAGS = new Set(['li', 'article', 'a', 'tr', 'figure']);
const ITEM_CLASS = /(^|[-_])(card|teaser|tile|item)s?([-_]|$)/i;
const PROSE_TAGS = new Set(['p', 'span', 'em', 'strong', 'b', 'i', 'small', 'sup', 'sub', 'code', 'blockquote']);

/**
 * Whether a schema repeat group ({ unitSelector: 'TAG.firstclass', unit, members? }) is a group of items a
 * block renders one by one, not a run of prose: an item tag (li, article, a, tr, figure) or a card-like first
 * class (card, teaser, tile, item) is; a prose tag (p, span, …) when every member has a heading, an image or
 * a link (a run of linked paragraphs is a link list, still held); any other tag also when every member has two
 * text runs (a stat: number and label). Only a run of bare prose is left out. `members` are the per-member compositions
 * section-schema writes; an older schema has only `unit`, the first member's.
 */
export function isItemGroup(rep) {
  const [tag = '', cls = ''] = String(rep?.unitSelector || '').split('.');
  const t = tag.toLowerCase();
  if (ITEM_TAGS.has(t) || ITEM_CLASS.test(cls)) return true;
  const members = Array.isArray(rep?.members) && rep.members.length ? rep.members : [rep?.unit || {}];
  const prose = PROSE_TAGS.has(t);
  return members.every((u) => u.headings > 0 || u.imgs > 0 || u.ctas > 0 || (!prose && u.textRuns >= 2));
}

/**
 * Schema unit counts, pure: each schema section with a repeat group of count ≥2 is held to a block
 * instance. With a join (figma-gate's join.json: { sections: [{ slot, index }] }, index = position in
 * the decorated main) a schema section carrying a slot is held to the first block in its joined
 * section; otherwise to the block at its own position among the non-chrome schema sections (ORDER,
 * never section name — sections that share one name each keep their own instance). Only item groups
 * (isItemGroup) count. `instances` are
 * the page's non-chrome block measurements in DOM order, each with `section`, its main > div index.
 * Returns [{ kind: 'ok'|'warn'|'fail', text }].
 */
export function checkUnits(schema, instances, join = null) {
  const out = [];
  if (!schema || !Array.isArray(schema.sections)) return out;
  const joined = new Map((join?.sections || []).filter((j) => Number.isInteger(j.index)).map((j) => [j.slot, j.index]));
  let pos = -1;
  schema.sections.forEach((s) => {
    const chrome = CHROME.includes(s.section);
    if (!chrome) pos += 1;
    const repeats = (s.repeats || []).filter((rep) => rep.count >= 2 && isItemGroup(rep));
    if (!repeats.length) return;
    const bySlot = !chrome && join && s.slot;
    let inst;
    if (bySlot) {
      if (!joined.has(s.slot)) { out.push({ kind: 'warn', text: `schema section "${s.slot}" (repeats) is not in the join — verify manually` }); return; }
      inst = instances.find((i) => i.section === joined.get(s.slot));
      if (!inst) { out.push({ kind: 'warn', text: `schema section "${s.slot}" (repeats) has no block in joined section ${joined.get(s.slot)} — verify manually` }); return; }
    } else {
      inst = chrome ? null : instances[pos];
      if (!inst) { out.push({ kind: 'warn', text: `schema section "${s.section}" (repeats) has no matching page block by order — verify manually` }); return; }
    }
    const want = Math.max(...repeats.map((rep) => rep.count));
    // schema-informed proxy: the unitSelector's TAG (proto classes don't survive
    // conversion, the semantic tag usually does), else densest grid / headings
    const tags = repeats.map((rep) => (rep.unitSelector || '').split('.')[0].toLowerCase()).filter(Boolean);
    const tagGot = Math.max(0, ...tags.map((t) => (inst.tagCounts || {})[t] || 0));
    const got = Math.max(inst.unitCount, inst.headingUnits, tagGot);
    out.push({
      kind: got >= want ? 'ok' : 'fail',
      text: `units: "${bySlot ? s.slot : s.section}"${bySlot ? '' : ` #${pos + 1}`} → block ${inst.name} renders ≥${want} — rendered ${got} (grid kids ${inst.unitCount} / unit headings ${inst.headingUnits} / tag ${tagGot})`,
    });
  });
  return out;
}

/* eslint-disable no-undef */
/**
 * Runs IN the page on one section (a selector): `photos` counts its <img> plus every rendered element at least
 * 100×100 px that paints a url() background (a band photo drawn in CSS is still a photo); `rows` are its units
 * grouped by top edge: a unit is the outermost element holding exactly one h2–h6 (itself or inside) whose
 * grid or flex parent has another such child. Each row is { n, h } with h the row's tallest unit, in px, and
 * floor: true when every unit has a link or button and their last ones share a bottom edge (±6px).
 */
export function measureSection(sel) {
  const root = document.querySelector(sel);
  if (!root) return null;
  const H = 'h2,h3,h4,h5,h6';
  const heads = (el) => (el.matches(H) ? 1 : 0) + el.querySelectorAll(H).length;
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const photos = root.querySelectorAll('img').length + [root, ...root.querySelectorAll('*')].filter((el) => {
    if (!/url\(/.test(getComputedStyle(el).backgroundImage)) return false;
    const r = el.getBoundingClientRect(); return r.width >= 100 && r.height >= 100;
  }).length;
  const isUnit = (el) => heads(el) === 1 && shown(el) && el.parentElement
    && ['grid', 'flex', 'inline-grid', 'inline-flex'].includes(getComputedStyle(el.parentElement).display)
    && [...el.parentElement.children].some((k) => k !== el && heads(k) === 1 && shown(k));
  const units = [...root.querySelectorAll('*')].filter(isUnit).filter((el, _, all) => !all.some((o) => o !== el && o.contains(el)));
  const btn = (el) => { const b = [...el.querySelectorAll('a[href],button')].filter(shown).pop(); return b ? b.getBoundingClientRect().bottom : null; };
  const rows = [];
  units.map((el) => ({ r: el.getBoundingClientRect(), b: btn(el) })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).forEach(({ r, b }) => {
    const row = rows[rows.length - 1];
    if (row && Math.abs(r.top - row.top) <= 8) { row.n += 1; row.h = Math.max(row.h, Math.round(r.height)); row.bs.push(b); } else rows.push({ top: r.top, n: 1, h: Math.round(r.height), bs: [b] });
  });
  const floor = (bs) => bs.length >= 2 && bs.every((b) => b !== null) && Math.max(...bs) - Math.min(...bs) <= 6;
  return { photos, rows: rows.map(({ n, h, bs }) => (floor(bs) ? { n, h, floor: true } : { n, h })) };
}
/* eslint-enable no-undef */

/**
 * Per slot, pure: each schema section with a slot and `photos` (section-schema's measureSection) is held to the
 * page's main [data-slot] section measured the same way. Fewer photos fails. Where the schema has a row of 2 or
 * more units, the page's units per row must match row for row, and each row's height within 10% of the schema's;
 * a schema row with floor (its cards' buttons share a line) fails when the page's row doesn't.
 * `measured` maps slot → measureSection's result (null when the page has no such slot).
 */
export function checkSections(schema, measured) {
  const out = [];
  (schema?.sections || []).filter((s) => s.slot && Number.isInteger(s.photos)).forEach((s) => {
    const m = measured[s.slot];
    if (!m) { out.push({ kind: 'warn', text: `"${s.slot}" is not on the page (no main [data-slot="${s.slot}"]) — verify manually` }); return; }
    out.push({ kind: m.photos >= s.photos ? 'ok' : 'fail', text: `photos: "${s.slot}" renders ${m.photos} — the page has ${s.photos}${m.photos < s.photos ? ' (a band or background photo published as plain text is dropped: keep it in a block)' : ''}` });
    const want = s.rows || [];
    if (!want.some((r) => r.n >= 2)) return;
    const per = (rows) => rows.map((r) => r.n).join(', ');
    if (per(m.rows) !== per(want)) { out.push({ kind: 'fail', text: `rows: "${s.slot}" renders ${per(m.rows) || 'no units'} per row — the page has ${per(want)} (one block per row, each with that row's column widths)` }); return; }
    want.forEach((r, i) => {
      const got = m.rows[i].h;
      const okH = Math.abs(got - r.h) <= r.h * 0.1;
      out.push({ kind: okH ? 'ok' : 'fail', text: `card height: "${s.slot}" row ${i + 1} is ${got}px — the page's is ${r.h}px (within 10%)` });
      if (r.floor) out.push({ kind: m.rows[i].floor ? 'ok' : 'fail', text: `buttons: "${s.slot}" row ${i + 1} ${m.rows[i].floor ? 'lines' : "doesn't line"} its cards' buttons up — the page sets them at the foot of each card${m.rows[i].floor ? '' : ' (cards block: each card a flex column, its actions margin-top: auto)'}` });
    });
  });
  return out;
}

/** The <h1> assert: `want` is --h1 (default 1). Pure. */
export function h1Check(found, want = 1) {
  return { pass: found === want, label: want === 1 ? 'exactly one <h1>' : `${want} <h1> (the source's count)`, detail: `found ${found}` };
}

/**
 * The non-empty render assert per block. A block in a closed tab panel has no layout box by design (an inactive
 * tab), so it is reported as skipped rather than failed. Pure: `blocks` are the page evaluation's measurements.
 */
export function renderChecks(blocks) {
  return blocks.map((b) => (b.inClosedPanel
    ? { pass: true, label: `block ${b.name} renders non-empty`, detail: 'skipped: in a closed tab panel' }
    : { pass: b.height > 5 && b.kids > 0, label: `block ${b.name} renders non-empty`, detail: `h=${b.height} kids=${b.kids}` }));
}

async function main() {
  // --help prints this file's usage header, so an agent never reads the source to learn the flags.
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    const src = fs.readFileSync(new URL(import.meta.url), 'utf8');
    const header = src.match(/\/\*\*[\s\S]*?\*\//);
    console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
    process.exit(0);
  }

  // the browser front door is loaded only past the --help guard, so --help answers on a checkout without it.
  const BROWSER = ['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs']
    .map((p) => new URL(p, import.meta.url)).find((u) => fs.existsSync(u));
  if (!BROWSER) {
    console.error('qa-gate: browser.mjs not found (looked in ../../stardust/scripts/ and ../stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
    process.exit(2);
  }
  const { openBrowser, newPage, goto, loadPlaywright } = await import(BROWSER.href);
  // playwright first: a missing browser is the first setup error to name (then the sizing model).
  if (!process.argv.slice(2).includes('--help')) await loadPlaywright().catch((e) => { console.error(`qa-gate: ${e.message}`); process.exit(2); });

  const args = process.argv.slice(2);
  const url = args.find((a) => !a.startsWith('--'));
  const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
  const schemaPath = opt('schema', null);
  // The sizing model is stardust/replica/sizing.json (lib/sizing.mjs; cap-probe.mjs --write-sizing writes it); the
  // probe itself is the replica skill's cap-probe.mjs — plugin tree or the documented project copy (stardust/scripts/).
  if (args.includes('--design')) { console.error('qa-gate: --design is gone: the sizing model moved out of DESIGN.json to stardust/replica/sizing.json — use --sizing <file> (or --no-cap for a prototype with no captured source)'); process.exit(2); }
  if (!url) { console.error('usage: qa-gate.mjs <harnessURL> [--schema <eds-schema.json>] [--join <join.json>] [--sizing <file> | --no-cap] [--maxw <px>] [--full-bleed hero,band] [--h1 <n>]'); process.exit(2); }
  const h1Want = Number(opt('h1', '1'));
  if (!Number.isInteger(h1Want) || h1Want < 0) { console.error(`qa-gate: --h1 needs a whole number ≥ 0, got ${opt('h1')}`); process.exit(2); }
  const noCap = args.includes('--no-cap');
  const HERE = new URL('.', import.meta.url);
  const CONTRACTS = ['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs'].map((p) => new URL(p, HERE)).find((u) => fs.existsSync(u));
  if (!CONTRACTS) { console.error('qa-gate: contracts.mjs not found (looked in ../../stardust/scripts/ and ../stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).'); process.exit(2); }
  const { SIZING_FILE, SizingError, readSizing } = await import(CONTRACTS.href);
  let sizing = null;
  if (!noCap) {
    try { sizing = readSizing(opt('sizing', SIZING_FILE), { need: ['probeWidth', 'containerMaxWidth'] }); } catch (e) {
      if (!(e instanceof SizingError)) throw e;
      console.error(`qa-gate: ${e.message}; or pass --no-cap for a prototype with no captured source`); process.exit(2);
    }
  }
  const capProbeUrl = ['../../replica/scripts/cap-probe.mjs', '../replica/cap-probe.mjs'].map((p) => new URL(p, HERE)).find((u) => fs.existsSync(u));
  if (!capProbeUrl) { console.error('qa-gate: cap-probe.mjs not found beside this script (../../replica/scripts/ or ../replica/) — copy the replica scripts dir; the wide pass asserts the outer cap through it (#124)'); process.exit(2); }
  const capProbe = await import(capProbeUrl.href);
  const maxw = Number(opt('maxw', sizing && sizing.containerMaxWidth ? sizing.containerMaxWidth : 1340));
  const fullBleed = (opt('full-bleed', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
  const schema = schemaPath ? JSON.parse(fs.readFileSync(schemaPath, 'utf8')) : null;
  const joinPath = opt('join', null);
  const join = joinPath ? JSON.parse(fs.readFileSync(joinPath, 'utf8')) : null;

  const fails = [];
  const warns = [];
  const ok = [];
  const check = (cond, label, detail = '') => (cond ? ok : fails).push(`${label}${detail ? ` — ${detail}` : ''}`);

  // exit 1 is a failed assert: a browser that cannot start is a setup error, exit 2
  const browser = await openBrowser({ mode: 'plain' }).catch((e) => { console.error(`qa-gate: ${e.message}`); process.exit(2); });
  const page = await newPage(browser, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await goto(page, url, { waitUntil: 'networkidle', timeout: 60000 });
  // let lazy sections load
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => { setTimeout(r, 60); }); }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1200);

  const r = await page.evaluate(() => {
    const out = {};
    out.appear = document.body.classList.contains('appear');
    out.h1 = document.querySelectorAll('h1').length;
    out.h1Nested = document.querySelectorAll('h1 h1, h1 h2, h1 h3, h1 h4, h1 h5, h1 h6').length;
    out.sections = document.querySelectorAll('main .section').length;
    out.blocks = [...document.querySelectorAll('[data-block-name]')].map((b) => {
      const rect = b.getBoundingClientRect();
      const containers = [b, ...b.querySelectorAll('*')].filter((e) => ['grid', 'flex'].includes(getComputedStyle(e).display));
      const cand = containers[0] || null;
      // the repeating container is the DENSEST grid/flex, not the first (an
      // outer 2-col layout wrapping a 5-item rail would otherwise read as 2)
      const unitCount = containers.reduce((m, e) => Math.max(m, e.children.length), 0);
      // tag-level unit proxies (the schema's unitSelector tag maps to these)
      const tagCounts = {
        article: b.querySelectorAll('article').length,
        li: b.querySelectorAll('li').length,
        figure: b.querySelectorAll('figure').length,
        details: b.querySelectorAll('details').length, // accordions/FAQ units (was a false-negative "units 0")
        tr: b.querySelectorAll('tr').length, // table rows (the table block)
        label: b.querySelectorAll('label').length, // form fields
        fieldset: b.querySelectorAll('fieldset').length,
        dt: b.querySelectorAll('dt').length,
      };
      const headingUnits = b.querySelectorAll('h3, h4, h5').length;
      const main = document.querySelector('main');
      const top = main ? [...main.children].find((c) => c.contains(b)) : null;
      let inClosedPanel = false;
      for (let p = b.parentElement?.closest('[role="tabpanel"]'); p && !inClosedPanel; p = p.parentElement?.closest('[role="tabpanel"]')) {
        inClosedPanel = p.hidden || p.getAttribute('aria-hidden') === 'true' || getComputedStyle(p).display === 'none';
      }
      return {
        name: b.dataset.blockName,
        inClosedPanel,
        section: top ? [...main.children].indexOf(top) : -1,
        status: b.dataset.blockStatus,
        height: Math.round(rect.height || b.scrollHeight),
        kids: b.childElementCount,
        layout: cand ? getComputedStyle(cand).display : 'block-only',
        unitCount,
        headingUnits,
        tagCounts,
      };
    });
    // content.da.live / admin.da.live are auth-gated → 401 to an anon harness browser,
    // so they read as "broken" locally though they ingest fine (was a false-negative).
    // The delivered-URL check (B1 .plain.html about:error / img-count) is the real image gate.
    out.brokenImgs = [...document.querySelectorAll('img')]
      .filter((i) => !/(content|admin)\.da\.live/.test(i.currentSrc || i.src || ''))
      .filter((i) => i.complete && !i.naturalWidth).length;
    // page sections that hold blocks, in order (for schema matching)
    out.blockSections = [...document.querySelectorAll('main .section')]
      .filter((s) => s.querySelector('[data-block-name]'))
      .map((s) => {
        const b = s.querySelector('[data-block-name]');
        return { block: b.dataset.blockName };
      });
    return out;
  });

  check(r.appear, 'body.appear set (runtime booted)');
  { const h = h1Check(r.h1, h1Want); check(h.pass, h.label, h.detail); }
  check(r.h1Nested === 0, 'no heading nested inside <h1>', `found ${r.h1Nested}`);
  check(r.sections > 0, 'main .section count > 0', `${r.sections} sections`);
  check(pageErrors.length === 0, 'zero pageerror events', pageErrors.slice(0, 3).join(' | '));
  check(r.brokenImgs === 0, 'zero broken images', `${r.brokenImgs} broken`);
  const rendered = renderChecks(r.blocks);
  r.blocks.forEach((b, i) => {
    check(b.status === 'loaded', `block ${b.name} loaded`, `status=${b.status}`);
    check(rendered[i].pass, rendered[i].label, rendered[i].detail);
  });

  // schema unit counts, matched to the page's block instances by slot through --join, else by ORDER (checkUnits)
  const bucket = { ok, warn: warns, fail: fails };
  checkUnits(schema, r.blocks.filter((b) => !CHROME.includes(b.name)), join).forEach((f) => bucket[f.kind].push(f.text));

  // per slot at the schema's width: photos, and units per row with their height (checkSections)
  const slots = (schema?.sections || []).filter((s) => s.slot && Number.isInteger(s.photos)).map((s) => s.slot);
  if (slots.length) {
    await page.setViewportSize({ width: schema.width || 1280, height: 900 });
    await page.waitForTimeout(600);
    const measured = {};
    for (const sl of slots) measured[sl] = await page.evaluate(measureSection, `main [data-slot="${sl}"]`);
    await page.setViewportSize({ width: 1440, height: 900 });
    checkSections(schema, measured).forEach((f) => bucket[f.kind].push(f.text));
  }

  // full-bleed pass (inverse of #13): the declared full-bleed blocks' section
  // wrappers must span the viewport; a template-level max-width cap out-specifying
  // the block's `max-width: none` is the recorded cause.
  if (fullBleed.length) {
    const fb = await page.evaluate((names) => {
      const vw = document.documentElement.clientWidth;
      return [...document.querySelectorAll('[data-block-name]')]
        .filter((b) => names.includes(b.dataset.blockName))
        .map((b) => {
          const wrapper = b.closest('main > .section > div') || b.parentElement;
          return { name: b.dataset.blockName, w: Math.round(wrapper.getBoundingClientRect().width), vw };
        });
    }, fullBleed);
    fullBleed.filter((n) => !fb.some((b) => b.name === n)).forEach((n) => warns.push(`full-bleed: block ${n} not found on the page — check the --full-bleed list`));
    fb.forEach((b) => (b.w >= b.vw - 2 ? ok : warns).push(`full-bleed: block ${b.name} wrapper spans ${b.w}px of ${b.vw}px viewport${b.w < b.vw - 2 ? ' — a template-level `main > .section > div { max-width }` cap is likely out-specifying the block\'s escape rule; define ONE full-bleed escape at template level and route the block through it' : ''}`));
  }

  // wide pass at the derived width (#13 → #124): the outer cap first, through the shared probe, then the
  // per-block boxes at the same viewport.
  let wideW;
  {
    const model = await capProbe.probePage(page, { rootSel: 'main', probeWidth: sizing ? sizing.probeWidth : null });
    wideW = model.probeWidth;
    const got = model.contentMaxWidth;
    if (!sizing) warns.push(`wide-${wideW}: --no-cap — the outer cap is not asserted (#124). Build content cap: ${got === null ? 'none (fluid)' : `${got}px`}`);
    else if (sizing.containerMaxWidth === null) check(got === null, `no content cap at ${wideW} (sizing containerMaxWidth null — live is fluid, #124)`, got === null ? '' : `build caps content at ${got}px (${model.contentFrom}) — remove the scaffold cap`);
    else check(got !== null && Math.abs(got - sizing.containerMaxWidth) <= 20, `content cap ${sizing.containerMaxWidth}px holds at ${wideW} (#124)`, got === null ? `content runs ${model.root.w2}px wide — apply the cap on the section scaffold (main { max-width } for a shell/content cap, main > .section > div { max-width } for a module cap; deploy Step 3)` : `build cap ${got}px (${model.contentFrom}) vs sizing ${sizing.containerMaxWidth}px`);
  }
  const wide = await page.evaluate(() => [...document.querySelectorAll('[data-block-name]')].map((b) => {
    const inner = b.querySelector('.wrap, [class*="inner"], [class*="container"]') || b.firstElementChild;
    return { name: b.dataset.blockName, w: inner ? Math.round(inner.getBoundingClientRect().width) : 0 };
  }));
  wide.filter((b) => b.w > maxw + 40 && !['header', 'footer'].includes(b.name) && !fullBleed.includes(b.name)) // declared full-bleed blocks are exempt from #13
    .forEach((b) => warns.push(`wide-${wideW}: block ${b.name} content spans ${b.w}px (> ${maxw}) — full-bleed is correct ONLY if the prototype section has no inner max-width wrapper (#13)`));

  await browser.close();

  ok.forEach((l) => console.log(`  ✓ ${l}`));
  warns.forEach((l) => console.log(`  ⚠ ${l}`));
  fails.forEach((l) => console.log(`  ✗ ${l}`));
  console.log(`QA GATE: ${fails.length === 0 ? 'PASS' : 'FAIL'} — ${ok.length} ok, ${warns.length} warn, ${fails.length} fail`);
  process.exit(fails.length ? 1 : 0);
}

// run only as a CLI: an import (the test) gets checkUnits without a browser
const isCli = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isCli) await main();
