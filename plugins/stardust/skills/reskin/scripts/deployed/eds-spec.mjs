// skills/reskin/scripts/deployed/eds-spec.mjs — A2 of the deployed leg, `tokens`: the donor tokens asserted on the
// EDS DOM of the preview, through donor-probe.mjs.
//   edsSpec({ tokens, runtimeContract })  the probe entries: palette, type and the primary button on the selectors
//                                         EDS markup has, then, when the sheet carries layout.sectionPaddingY, its
//                                         top and bottom padding on every non-empty `main > .section` (donor-probe
//                                         match "all", ±16px: the empty metadata section the pipeline leaves is
//                                         skipped; the token must be a px length, else a UsageError), then each :root
//                                         token verbatim (the optional curated names too, when the sheet carries
//                                         them). With figmaChecks (the page's <dir>/reskin/figma-checks/<slug>.json, a
//                                         Figma donor) the section padding rows are left out: a Figma kit pads per
//                                         module and figma-gate's geometry holds each section to its own module
//                                         (figmaPaddingSkip names the SKIP line and how many sections it covers). When
//                                         every content-model section holding the h1 has type entries in those checks
//                                         the display weight row is left out too (model, the page's content model): a
//                                         kit sets heading weight per module and figma-gate's ramp holds each heading
//                                         to its own module's text style (figmaWeightSkip). A token the sheet does not carry has no entry. The probe loads the
//                                         preview at 1440px only, so layout.mobile.sectionPaddingY is asserted as
//                                         :root --section-padding-mobile, not on the sections.
//                                         layout.containerMaxWidth is not asserted here (A3's cap-probe measures it:
//                                         EDS wrappers are full-width by design).
//   runTokens({ dir, slug, preview, reskinPage, env, donorProbe })  writes tokens-spec.json, runs donor-probe on the preview,
//                                         writes tokens.json and returns { verdict, exit, report, json, total, failures,
//                                         skipped, unserved }. The font family is compared on its first family and must be
//                                         served (donor-probe served): one the preview declares but does not serve is
//                                         an unserved line ("font-family token string: declared X, served fallback"),
//                                         left out of total, never a failure (deployed-leg.md § Defaults: a declared
//                                         difference, logged as a font.unserved residual). A probe that cannot give a verdict throws: a UsageError (exit 2),
//                                         an error with code 3 (bot challenge) or code 124 (no verdict). A heading row
//                                         whose selector matches nothing on the preview is a SKIP line, not a failure:
//                                         the heading levels a page delivers are the content and inherited gates' to judge.
//                                         The heading colour row takes the first page-level h2 (donor-probe pageLevel:
//                                         outside a block or a card, the rule the reskin page's probe uses); one with
//                                         every h2 inside a block or a card is paired by text with the reskin page
//                                         (reskinPage, default <dir>/reskin/pages/<slug>.html, served by serve.mjs as
//                                         donor-probe --pair-page): the first preview h2 whose text is a heading's
//                                         there is held to that heading's colour; no text on both sides fails.
// The labels are donor-probe's DEFAULT_SPEC labels for the same token paths, so a failure reads as it does in Phase 5.
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError } from '../figma/errors.mjs';
import { readJson, writeJson } from '../figma/io.mjs';
import { rootTokens } from '../render/root-tokens.mjs';
import { isButtonish } from '../stream-render.mjs';
import { childEnv, coded, outputOf, runChild, setupError } from './child.mjs';
import { deployedDir, readInput } from './io.mjs';
import { serveReskinPage } from './serve.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// donor-probe.mjs sits beside deployed-gate.mjs in both layouts (plugin tree and project copy).
const DONOR_PROBE = resolve(HERE, '..', 'donor-probe.mjs');
const BUTTON = 'main a.button.primary';
const PRIMARY_CLASS = /\.button\.primary(?![\w-])/;

const SKIPPED = [
  'layout.containerMaxWidth: measured by parity cap-probe',
];

// layout.sectionPaddingY: every section with content, top and bottom (EDS leaves an empty metadata section that
// computes the same padding but is no section on the page). The top row keeps donor-probe's DEFAULT_SPEC label.
const SECTIONS = 'main > .section:not(:empty)';
const SECTION_PADDING = [['section rhythm (±16px)', 'paddingTop'], ['section rhythm bottom (±16px)', 'paddingBottom']];
const PX_LENGTH = /^(-?\d+(\.\d+)?px|0)$/;

const ROWS = [
  { label: 'page bg', selector: 'body', property: 'backgroundColor', token: 'palette.pageBg' },
  { label: 'body fg', selector: 'body', property: 'color', token: 'palette.bodyFg' },
  { label: 'font-family token string', selector: 'body', property: 'fontFamily', token: 'type.family', compare: 'firstFamily', served: true },
  { label: 'body font size', selector: 'body', property: 'fontSize', token: 'type.body.fontSize' },
  { label: 'display weight', selector: 'main :is(h1, :where([role="heading"][aria-level="1"]))', property: 'fontWeight', token: 'type.display.fontWeight', level: 'h1' },
  { label: 'heading color', selector: 'main :is(h2, :where([role="heading"][aria-level="2"]))', property: 'color', token: 'palette.headingFg', level: 'h2', onPageBg: true, pageLevel: true },
  { label: 'primary button bg', selector: BUTTON, property: 'backgroundColor', token: 'buttons.primary.background', needs: 'link-button' },
  { label: 'primary button fg', selector: BUTTON, property: 'color', token: 'buttons.primary.color', needs: 'link-button' },
  { label: 'primary button radius', selector: BUTTON, property: 'borderRadius', token: 'buttons.primary.borderRadius', needs: 'link-button' },
  { label: 'primary button padding (±2px)', selector: BUTTON, property: 'padding', token: 'buttons.primary.padding', tolerancePx: 2, needs: 'link-button' },
  { label: 'primary button font size', selector: BUTTON, property: 'fontSize', token: 'buttons.primary.fontSize', needs: 'link-button' },
];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const lookup = (tokens, path) => path.split('.').reduce((o, k) => (isObject(o) ? o[k] : undefined), tokens);
const present = (v) => v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '');

// A Figma donor's modules pad per module, so one layout.sectionPaddingY on every section fails a page whose modules
// differ: with the page's Figma checks file (figmaChecks) the section rows are left to figma-gate (deployed-gate figma),
// whose geometry holds each section's padding to its own module's Figma frame. → the SKIP line, or null.
export function figmaPaddingSkip(figmaChecks) {
  if (!isObject(figmaChecks)) return null;
  const sections = Object.values(isObject(figmaChecks.sections) ? figmaChecks.sections : {}).filter((x) => isObject(x) && !x.skip);
  const padded = sections.filter((x) => (Array.isArray(x.geometry) ? x.geometry : []).some((g) => /^padding(Top|Bottom)$/.test(g?.measure))).length;
  return `layout.sectionPaddingY: a Figma donor pads per module; figma checks hold the padding of ${padded} of ${sections.length} section(s) to their module (deployed-gate figma)`;
}

// A Figma donor's modules set heading weight per module (a Text Container heading at 48/700 beside a hero display at
// 400), so the sheet's one display weight fails a page whose h1 is not a display heading: when every content-model
// section holding an h1 has type entries in the page's Figma checks the row is left to figma-gate's ramp. Without a
// model the h1's section is unknown and the row stays. → the SKIP line, or null.
export function figmaWeightSkip(figmaChecks, model = null) {
  if (!isObject(figmaChecks) || !isObject(model) || !Array.isArray(model.sections)) return null;
  const checks = isObject(figmaChecks.sections) ? figmaChecks.sections : {};
  const slots = model.sections.filter((x) => (Array.isArray(x?.headings) ? x.headings : []).some((h) => String(h?.level ?? '').toLowerCase() === 'h1')).map((x) => x.slot);
  const typed = (slot) => isObject(checks[slot]) && !checks[slot].skip && Array.isArray(checks[slot].type) && checks[slot].type.length > 0;
  if (!slots.length || !slots.every(typed)) return null;
  return `type.display.fontWeight: a Figma donor sets heading weight per module; figma checks hold the type of the h1's section${slots.length > 1 ? 's' : ''} ${slots.join(', ')} to ${slots.length > 1 ? 'their' : 'its'} module (deployed-gate figma ramp)`;
}

// The heading levels the page's content model carries (sections[].headings[].level), or null without a model.
export function modelHeadingLevels(model) {
  if (!isObject(model) || !Array.isArray(model.sections)) return null;
  return new Set(model.sections.flatMap((s) => (Array.isArray(s?.headings) ? s.headings : [])).map((h) => String(h?.level ?? '').toLowerCase()));
}

// Whether the content model has a link styled as a button (a cta node, at any depth, that capture saw as one): what
// EDS delivers as `a.button`. A submit <button> stays a <button> in the form block. null without a model.
export function modelHasLinkButton(model) {
  if (!isObject(model) || !Array.isArray(model.sections)) return null;
  const walk = (nodes) => (Array.isArray(nodes) ? nodes : []).some((n) => isButtonish(n) || walk(n?.children));
  return model.sections.some((s) => walk(s?.ordered) || (Array.isArray(s?.ctas) ? s.ctas : []).some((c) => isButtonish({ kind: 'cta', ...c })));
}

// The rows a page leaves out because its source has nothing for them to measure: a missing h1 or h2 is a FAIL only
// when the source had one, a missing primary button only when the source had a link button.
export function headingSkips(tokens, headingLevels, linkButton = null) {
  const out = [];
  for (const r of ROWS) {
    if (!present(lookup(tokens, r.token))) continue;
    if (r.level && headingLevels && !headingLevels.has(r.level)) out.push(`${r.label}: the content model has no ${r.level}`);
    else if (r.needs === 'link-button' && linkButton === false) out.push(`${r.label}: the content model has no link styled as a button`);
  }
  return out;
}

export function edsSpec({ tokens, runtimeContract, figmaChecks = null, headingLevels = null, linkButton = null, model = null }) {
  const rows = [];
  const weightSkip = figmaWeightSkip(figmaChecks, model);
  for (const { token, level, needs, ...row } of ROWS) {
    const value = lookup(tokens, token);
    if (!present(value)) continue;
    if (token === 'type.display.fontWeight' && weightSkip) continue;
    if (level && headingLevels && !headingLevels.has(level)) continue;
    if (needs === 'link-button' && linkButton === false) continue;
    if (typeof value !== 'string') throw new UsageError(`donor-tokens.json: ${token} must be a string, got ${typeof value}`);
    rows.push({ label: row.label, selector: row.selector, property: row.property, value, ...(row.tolerancePx ? { tolerancePx: row.tolerancePx } : {}), ...(row.compare ? { compare: row.compare } : {}), ...(row.served ? { served: true } : {}), ...(row.onPageBg ? { onPageBg: true } : {}), ...(row.pageLevel ? { pageLevel: true } : {}) });
  }
  if (rows.some((r) => r.selector === BUTTON) && !PRIMARY_CLASS.test(String(runtimeContract?.buttonClasses ?? ''))) {
    throw new UsageError(`runtime-contract.json: buttonClasses (${JSON.stringify(runtimeContract?.buttonClasses ?? null)}) does not mention .button.primary, so the deployed site has no primary button for \`${BUTTON}\` to assert`);
  }
  let root;
  try { root = rootTokens(tokens).entries; } catch (e) { throw new UsageError(`donor-tokens.json: ${e.message}`); }
  const padding = lookup(tokens, 'layout.sectionPaddingY');
  if (present(padding)) {
    if (typeof padding !== 'string' || !PX_LENGTH.test(padding.trim())) {
      throw new UsageError(`donor-tokens.json: layout.sectionPaddingY must be a px length such as "64px" to be asserted on every section of the preview, got ${JSON.stringify(padding)}: write it in px, or leave it out of the sheet`);
    }
    if (!figmaPaddingSkip(figmaChecks)) for (const [label, property] of SECTION_PADDING) rows.push({ label, selector: SECTIONS, property, value: padding.trim(), tolerancePx: 16, match: 'all' });
  }
  return [...rows, ...root.map((e) => ({ label: `:root ${e.name}`, selector: ':root', property: e.name, value: e.value }))];
}

const SELECTOR_NOTHING = /^selector ".*" matched nothing$/;
const HEADING_ROWS = new Set(ROWS.filter((r) => r.level).map((r) => r.label));

// preview is the record of `deployed-gate preview`. The sheet is
// <dir>/reskin/donor-tokens.json, the runtime contract <parent of dir>/stardust/runtime-contract.json (as the
// eligibility check reads it). Blocking: verdict FAIL is exit 1.
export async function runTokens({ dir, slug, preview, reskinPage = join(dir, 'reskin', 'pages', `${slug}.html`), env = process.env, donorProbe = DONOR_PROBE }) {
  const out = deployedDir(dir, slug);
  const files = { record: join(out, 'tokens.json'), spec: join(out, 'tokens-spec.json'), report: join(out, 'tokens-probe.md'), json: join(out, 'tokens-probe.json') };
  for (const f of Object.values(files)) rmSync(f, { force: true });

  const sheetPath = join(dir, 'reskin', 'donor-tokens.json');
  if (typeof preview?.url !== 'string' || !preview.url) throw new UsageError(`${join(out, 'preview.json')} has no url: run deployed-gate preview --page ${slug} again`);
  const tokens = readInput(sheetPath, 'the donor token sheet the reskin writes');
  const runtimeContract = readInput(join(dirname(resolve(dir)), 'stardust', 'runtime-contract.json'), 'deploy\'s runtime probe writes it');
  const checksPath = join(dir, 'reskin', 'figma-checks', `${slug}.json`);
  let figmaChecks = null;
  if (existsSync(checksPath)) {
    try { figmaChecks = readJson(checksPath); } catch (e) { throw new UsageError(`${checksPath} is not valid JSON: ${e.message}`); }
  }
  const paddingSkip = present(lookup(tokens, 'layout.sectionPaddingY')) ? figmaPaddingSkip(figmaChecks) : null;
  const modelPath = join(dir, 'reskin', 'content-model', slug, 'content-model.json');
  let headingLevels = null;
  let linkButton = null;
  let model = null;
  if (existsSync(modelPath)) {
    try { model = readJson(modelPath); } catch (e) { throw new UsageError(`${modelPath} is not valid JSON: ${e.message}`); }
    headingLevels = modelHeadingLevels(model);
    linkButton = modelHasLinkButton(model);
  }
  const weightSkip = present(lookup(tokens, 'type.display.fontWeight')) ? figmaWeightSkip(figmaChecks, model) : null;
  const spec = edsSpec({ tokens, runtimeContract, figmaChecks, headingLevels, linkButton, model });
  if (!spec.length) throw new UsageError(`${sheetPath} holds no token to assert: nothing to assert is no pass`);
  const want = new Map(spec.map((e) => [e.label, e.value]));
  writeJson(files.spec, spec);

  const args = [donorProbe, '--tokens', sheetPath, '--spec', files.spec, '--rendered', preview.url, '--wait-eds', '--no-sanity', '--report', files.report, '--json', files.json];
  const pair = existsSync(reskinPage) ? await serveReskinPage(reskinPage, { root: dirname(resolve(dir)) }) : null;
  if (pair) args.push('--pair-page', pair.url);
  let r;
  try { r = await runChild(process.execPath, args, { env: childEnv(env) }); } catch (e) { throw coded(124, `donor-probe did not start: ${e.message}`); } finally { await pair?.close(); }
  const stop = setupError(r, { name: 'donor-probe' });
  if (stop) throw stop;

  let probe = null;
  if (r.status === 0 || r.status === 1) { try { probe = readJson(files.json); } catch { /* no verdict, reported below */ } }
  const scored = Array.isArray(probe?.results) ? probe.results.filter((x) => x.status === 'PASS' || x.status === 'FAIL') : null;
  const bad = scored?.filter((x) => x.status === 'FAIL') ?? [];
  if (!scored || (r.status === 0) !== (bad.length === 0)) {
    throw coded(124, `donor-probe did not give a verdict (exit ${r.status ?? r.signal}): ${outputOf(r)}`);
  }
  const unmatched = bad.filter((x) => HEADING_ROWS.has(x.label ?? x.check) && SELECTOR_NOTHING.test(x.detail));
  const failures = bad.filter((x) => !unmatched.includes(x)).map((x) => {
    const label = x.label ?? x.check;
    return SELECTOR_NOTHING.test(x.detail) || /^(paired by text|no page-level heading)/.test(x.detail) ? `${label}: ${x.detail}` : `${label}: got ${x.detail}, want ${want.get(label)}`;
  });
  const probeSkips = probe.results.filter((x) => x.status === 'SKIP').map((x) => `${x.label ?? x.check}: ${x.detail}`);
  const unserved = probe.results.filter((x) => x.status === 'UNSERVED').map((x) => `${x.label ?? x.check}: ${x.detail}`);
  const fontFailures = figmaChecks ? unserved.map((u) => `font.unserved: ${u}`) : [];
  failures.push(...fontFailures);
  const nothingSkips = unmatched.map((x) => `${x.label ?? x.check}: ${x.detail} on the preview`);
  const result = { verdict: failures.length ? 'FAIL' : 'PASS', exit: failures.length ? 1 : 0, report: files.report, json: files.json, skipped: [...SKIPPED, ...(paddingSkip ? [paddingSkip] : []), ...(weightSkip ? [weightSkip] : []), ...headingSkips(tokens, headingLevels, linkButton), ...probeSkips, ...nothingSkips], ...(unserved.length ? { unserved } : {}) };
  writeJson(files.record, result);
  return { ...result, total: scored.length - unmatched.length + fontFailures.length, failures, unserved: figmaChecks ? [] : unserved };
}
