#!/usr/bin/env node
// skills/reskin/scripts/test/deployed-gate-tokens.test.mjs — A2 of the deployed leg, `deployed-gate tokens`: the
// donor tokens asserted on the EDS DOM of the preview. edsSpec (pure) first, then runTokens against stub probes
// (the exit mapping), then the CLI against the fake preview of
// fixtures/deployed/ with the real donor-probe. The pure and stub checks run anywhere; the browser checks need
// playwright and print a skip line when it does not resolve. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError } from '../figma/errors.mjs';
import { readJson } from '../figma/io.mjs';
import { main } from '../deployed-gate.mjs';
import { edsSpec, figmaPaddingSkip, figmaWeightSkip, headingSkips, modelHasLinkButton, runTokens } from '../deployed/eds-spec.mjs';
import { deployedDir } from '../deployed/io.mjs';
import { rootTokens } from '../render/root-tokens.mjs';
import { fixturePath, startPreviewServer } from './fixtures/deployed/servers.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, '..');
const GATE = join(SCRIPTS, 'deployed-gate.mjs');
const TOKEN = 'canary-789';
const scratch = mkdtempSync(join(tmpdir(), 'deployed-gate-tokens-'));
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const sheet = () => readJson(join(HERE, 'fixtures', 'figma-gate', 'donor-tokens.json'));
const contract = () => readJson(fixturePath('runtime-contract.json'));

// One gate run: { status, stdout, stderr, all }. The ambient hooks are cleared so a run only sees what it is given.
const run = (args, { cwd = scratch, env = {}, script = GATE } = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, [script, ...args], { cwd, env: { ...process.env, DEPLOY_VERIFY_ORIGIN: '', ...env } });
  let stdout = ''; let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (status) => resolve({ status, stdout, stderr, all: `${stdout}\n${stderr}` }));
});

// A project root: the eligibility files, the token sheet and (unless `preview` is false) the record of the preview
// step, pointed at `origin`. `skip` names the files to leave out, `record` overrides fields of the record.
const project = (name, { origin = 'http://127.0.0.1:9', skip = [], preview = true, record = {} } = {}) => {
  const root = join(scratch, name);
  mkdirSync(join(root, 'stardust', 'reskin'), { recursive: true });
  mkdirSync(join(root, 'scripts'), { recursive: true });
  const files = {
    'stardust/runtime-contract.json': readFileSync(fixturePath('runtime-contract.json'), 'utf8'),
    'stardust/reskin/donor-tokens.json': readFileSync(join(HERE, 'fixtures', 'figma-gate', 'donor-tokens.json'), 'utf8'),
    'head.html': '<script src="/scripts/aem.js" type="module"></script>\n',
    'scripts/aem.js': '// the boilerplate runtime\n',
  };
  for (const [rel, body] of Object.entries(files)) if (!skip.includes(rel)) writeFileSync(join(root, rel), body);
  if (preview) {
    const out = deployedDir(join(root, 'stardust'), 'home');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'preview.json'), `${JSON.stringify({
      url: `${origin}/ns/home`, origin, path: '/ns/home', plain: `${origin}/ns/home.plain.html`, namespace: 'ns', sandbox: false, checkedAt: new Date().toISOString(), ...record,
    }, null, 2)}\n`);
  }
  return root;
};
const outOf = (root) => deployedDir(join(root, 'stardust'), 'home');
const recordOf = (root) => readJson(join(outOf(root), 'tokens.json'));
const tokens = (root, extra = [], opts = {}) => run(['tokens', '--page', 'home', ...extra], { cwd: root, ...opts });

// The fixture page with strings replaced, served from a file of its own. It declares Inter; a face of it that never
// loads (no network request) makes "declared, not served" the same on every machine, so the font-family row is the
// one UNSERVED result: an ADVISORY tokens font.unserved line, left out of n.
const NEVER_INTER = '@font-face { font-family: Inter; src: local("No Such Inter Face"); }';
const variant = (name, ...pairs) => {
  const file = join(scratch, `${name}.html`);
  let html = readFileSync(fixturePath('home.html'), 'utf8').replace('<style>', `<style>\n${NEVER_INTER}`);
  for (const [from, to] of pairs) {
    assert.ok(html.includes(from), `the fixture page has ${from}`);
    html = html.replace(from, () => to);
  }
  writeFileSync(file, html);
  return file;
};

const LABELS = ['page bg', 'body fg', 'font-family token string', 'body font size', 'display weight', 'heading color', 'primary button bg', 'primary button fg', 'primary button radius', 'primary button padding (±2px)', 'primary button font size'];
const SECTION_LABELS = ['section rhythm (±16px)', 'section rhythm bottom (±16px)'];

await check('edsSpec skips what the source has nothing for: no h1 drops display weight, no link styled as a button drops the button rows (a submit <button> does not count)', () => {
  const t = sheet();
  const labels = (o) => edsSpec({ tokens: t, runtimeContract: contract(), ...o }).filter((e) => e.selector !== ':root').map((e) => e.label);
  assert.ok(!labels({ headingLevels: new Set(['h2']) }).includes('display weight'));
  assert.ok(!labels({ linkButton: false }).some((l) => l.startsWith('primary button')));
  assert.ok(labels({ linkButton: true }).includes('primary button bg'));
  const form = { sections: [{ ordered: [{ kind: 'formControl', tag: 'button', text: 'Senden' }] }] };
  const cta = { sections: [{ ordered: [{ kind: 'list', children: [{ kind: 'cta', text: 'Mehr', classes: 'btn' }] }] }] };
  assert.equal(modelHasLinkButton(form), false);
  assert.equal(modelHasLinkButton(cta), true);
  assert.deepEqual(headingSkips(t, new Set(['h2']), false).map((x) => x.split(':')[0]), ['display weight', 'primary button bg', 'primary button fg', 'primary button radius', 'primary button padding (±2px)', 'primary button font size']);
});

await check('edsSpec on the fixture tokens: body, heading and primary-button entries on the EDS selectors, the section padding on every section, then the :root block verbatim', () => {
  const t = sheet();
  const spec = edsSpec({ tokens: t, runtimeContract: contract() });
  assert.deepEqual(spec.filter((e) => e.selector !== ':root').map((e) => e.label), [...LABELS, ...SECTION_LABELS]);
  const by = (label) => spec.find((e) => e.label === label);
  assert.deepEqual(by('page bg'), { label: 'page bg', selector: 'body', property: 'backgroundColor', value: 'rgb(255, 255, 255)' });
  assert.deepEqual(by('body fg'), { label: 'body fg', selector: 'body', property: 'color', value: 'rgb(26, 26, 26)' });
  assert.deepEqual(by('font-family token string'), { label: 'font-family token string', selector: 'body', property: 'fontFamily', value: 'Inter', compare: 'firstFamily', served: true });
  assert.deepEqual(by('body font size'), { label: 'body font size', selector: 'body', property: 'fontSize', value: '18px' });
  assert.deepEqual(by('display weight'), { label: 'display weight', selector: 'main :is(h1, :where([role="heading"][aria-level="1"]))', property: 'fontWeight', value: '700' });
  assert.deepEqual(by('heading color'), { label: 'heading color', selector: 'main :is(h2, :where([role="heading"][aria-level="2"]))', property: 'color', value: 'rgb(31, 58, 95)', onPageBg: true, pageLevel: true }, 'the first h2 outside blocks and cards, as on the reskin page');
  assert.deepEqual(by('primary button bg'), { label: 'primary button bg', selector: 'main a.button.primary', property: 'backgroundColor', value: 'rgb(31, 58, 95)' });
  assert.deepEqual(by('primary button padding (±2px)'), { label: 'primary button padding (±2px)', selector: 'main a.button.primary', property: 'padding', value: '12px 24px', tolerancePx: 2 });
  for (const [label, property, value] of [['primary button fg', 'color', 'rgb(255, 255, 255)'], ['primary button radius', 'borderRadius', '8px'], ['primary button font size', 'fontSize', '16px']]) {
    assert.deepEqual(by(label), { label, selector: 'main a.button.primary', property, value });
  }
  assert.ok(spec.some((e) => e.selector === 'main a.button.primary' && e.property === 'backgroundColor'));

  const root = rootTokens(t).entries;
  assert.ok(root.length > 20, 'the fixture sheet fills most of the :root block');
  assert.deepEqual(spec.filter((e) => e.selector === ':root'), root.map((e) => ({ label: `:root ${e.name}`, selector: ':root', property: e.name, value: e.value })));
  assert.deepEqual(by(':root --max-width'), { label: ':root --max-width', selector: ':root', property: '--max-width', value: '1200px' });
  assert.deepEqual(by(':root --section-padding'), { label: ':root --section-padding', selector: ':root', property: '--section-padding', value: '80px' });
  assert.equal(spec.length, LABELS.length + SECTION_LABELS.length + root.length, 'nothing else');
  assert.deepEqual(spec.slice(0, LABELS.length + SECTION_LABELS.length).map((e) => e.label), [...LABELS, ...SECTION_LABELS], 'the assertions on the page come before the :root block');
});

await check('edsSpec: layout.sectionPaddingY becomes top and bottom padding assertions on every non-empty main > .section (±16px, match "all"); layout.containerMaxWidth stays out', () => {
  const spec = edsSpec({ tokens: sheet(), runtimeContract: contract() });
  const SECTIONS = 'main > .section:not(:empty)';
  assert.deepEqual(spec.filter((e) => e.selector === SECTIONS), [
    { label: 'section rhythm (±16px)', selector: SECTIONS, property: 'paddingTop', value: '80px', tolerancePx: 16, match: 'all' },
    { label: 'section rhythm bottom (±16px)', selector: SECTIONS, property: 'paddingBottom', value: '80px', tolerancePx: 16, match: 'all' },
  ]);
  assert.ok(!spec.some((e) => e.property === 'maxWidth' || /container/i.test(e.label) || e.selector === 'main .container'), 'the container measure is parity\'s cap-probe');
  assert.ok(spec.filter((e) => e.selector !== SECTIONS).every((e) => e.match === undefined), 'the other entries assert the first match, as before');
  assert.ok(spec.findIndex((e) => e.selector === ':root') > spec.findLastIndex((e) => e.selector === SECTIONS), 'the section entries come before the :root block');
  const t = sheet();
  t.layout.sectionPaddingY = ' 64px ';
  assert.ok(edsSpec({ tokens: t, runtimeContract: contract() }).filter((e) => e.selector === SECTIONS).every((e) => e.value === '64px'), 'the value is trimmed');
  t.layout.sectionPaddingY = '0';
  assert.ok(edsSpec({ tokens: t, runtimeContract: contract() }).some((e) => e.selector === SECTIONS && e.value === '0'), 'a zero padding is a px length');
  delete t.layout.sectionPaddingY;
  assert.ok(!edsSpec({ tokens: t, runtimeContract: contract() }).some((e) => e.selector === SECTIONS), 'a sheet without the token has no section entry');
});

await check('edsSpec with the page\'s Figma checks file leaves the section padding rows to figma-gate (a kit pads per module); figmaPaddingSkip names how many sections the checks hold to their module', () => {
  const checks = { version: 1, page: 'home', sections: {
    s01: { geometry: [{ id: 'g1', selector: ':scope', node: '1:3', measure: 'paddingTop' }], type: [] },
    s02: { geometry: [{ id: 'g1', selector: '.card', node: '1:8', measure: 'width' }], type: [] },
    s03: { skip: 'not drawn' },
  } };
  const spec = edsSpec({ tokens: sheet(), runtimeContract: contract(), figmaChecks: checks });
  const SECTIONS = 'main > .section:not(:empty)';
  assert.ok(!spec.some((e) => e.selector === SECTIONS), 'no uniform section padding against a per-module kit');
  assert.ok(spec.some((e) => e.label === ':root --section-padding'), 'the token itself is still asserted verbatim');
  assert.equal(figmaPaddingSkip(checks), 'layout.sectionPaddingY: a Figma donor pads per module; figma checks hold the padding of 1 of 2 section(s) to their module (deployed-gate figma)');
  assert.equal(figmaPaddingSkip(null), null);
  assert.ok(edsSpec({ tokens: sheet(), runtimeContract: contract(), figmaChecks: null }).some((e) => e.selector === SECTIONS), 'without a checks file: every section, as before');
});

await check('edsSpec leaves the display weight row to figma-gate\'s ramp only when the section holding the h1 has Figma type checks (a kit sets heading weight per module)', () => {
  const typed = { version: 1, page: 'home', sections: { s01: { geometry: [], type: [{ id: 't1', selector: 'h1', node: '768:12441' }] }, s02: { geometry: [], type: [] }, s03: { skip: 'not drawn' } } };
  const model = (slot) => ({ sections: [{ slot: 's01', headings: [] }, { slot: 's02', headings: [] }].map((x) => (x.slot === slot ? { ...x, headings: [{ level: 'h1', text: 'Home' }] } : x)) });
  const weight = (figmaChecks, m) => edsSpec({ tokens: sheet(), runtimeContract: contract(), figmaChecks, model: m }).some((e) => e.label === 'display weight');
  assert.ok(!weight(typed, model('s01')));
  assert.equal(figmaWeightSkip(typed, model('s01')), 'type.display.fontWeight: a Figma donor sets heading weight per module; figma checks hold the type of the h1\'s section s01 to its module (deployed-gate figma ramp)');
  assert.ok(weight(typed, model('s02')), 'the h1 sits in an untyped section: the row stays though another section is typed');
  assert.equal(figmaWeightSkip(typed, model('s02')), null);
  assert.equal(figmaWeightSkip(typed), null, 'without a content model the h1\'s section is unknown: the row stays');
  const untyped = { version: 1, page: 'home', sections: { s01: { geometry: [], type: [] } } };
  assert.equal(figmaWeightSkip(untyped, model('s01')), null);
  assert.ok(weight(untyped, model('s01')));
  assert.ok(edsSpec({ tokens: sheet(), runtimeContract: contract() }).some((e) => e.label === 'display weight'));
});

await check('edsSpec: the optional curated paths (cards.primary.*, buttons.primary.height, layout.mobile.*) are asserted as :root entries when present, and add nothing when absent', () => {
  const t = sheet();
  const base = edsSpec({ tokens: t, runtimeContract: contract() });
  assert.ok(!base.some((e) => /--card-|--button-height|-mobile$/.test(e.property)), 'the fixture sheet carries none of them');
  t.cards = { primary: { background: 'rgb(245, 245, 245)', borderRadius: '12px', padding: '24px', titleColor: 'rgb(9, 9, 9)' } };
  t.buttons.primary.height = '48px';
  t.layout.mobile = { sectionPaddingY: '40px', gutter: '16px' };
  const spec = edsSpec({ tokens: t, runtimeContract: contract() });
  for (const [name, value] of [['--card-bg', 'rgb(245, 245, 245)'], ['--card-radius', '12px'], ['--card-padding', '24px'], ['--card-title-color', 'rgb(9, 9, 9)'], ['--button-height', '48px'], ['--section-padding-mobile', '40px'], ['--gutter-mobile', '16px']]) {
    assert.deepEqual(spec.find((e) => e.property === name), { label: `:root ${name}`, selector: ':root', property: name, value });
  }
  assert.equal(spec.length, base.length + 7, 'the desktop section rhythm is unchanged: the tokens step measures 1440px only');
});

await check('edsSpec: a layout.sectionPaddingY that is not a px length cannot be asserted: a UsageError (exit 2) naming the path and the value', () => {
  for (const bad of ['4rem', '5%', '80px 0', 'var(--space)', '80', 'calc(2 * 40px)', 80, ['80px']]) {
    const t = sheet();
    t.layout.sectionPaddingY = bad;
    assert.throws(() => edsSpec({ tokens: t, runtimeContract: contract() }), (e) => e instanceof UsageError && e.code === 2 && /layout\.sectionPaddingY/.test(e.message), JSON.stringify(bad));
  }
  const t = sheet();
  t.layout.sectionPaddingY = '4rem';
  assert.throws(() => edsSpec({ tokens: t, runtimeContract: contract() }), /must be a px length such as "64px".*got "4rem"/);
});

await check('edsSpec with headingLevels leaves out the heading row of a level the content model lacks; without them every row stays', () => {
  const labels = (levels) => edsSpec({ tokens: sheet(), runtimeContract: contract(), ...(levels ? { headingLevels: new Set(levels) } : {}) }).map((e) => e.label);
  assert.ok(labels().includes('heading color') && labels().includes('display weight'));
  assert.ok(!labels(['h1', 'h3']).includes('heading color'), 'no h2 in the model: no h2 row');
  assert.ok(labels(['h1', 'h3']).includes('display weight'));
  assert.ok(labels(['h2']).includes('heading color'));
  assert.ok(!labels(['h2']).includes('display weight'), 'no h1 in the model: no display weight row');
});

await check('edsSpec omits what the sheet does not carry, and an empty sheet gives no entries', () => {
  const t = sheet();
  delete t.palette.headingFg;
  delete t.buttons.primary.padding;
  delete t.layout;
  const labels = edsSpec({ tokens: t, runtimeContract: contract() }).map((e) => e.label);
  assert.ok(!labels.includes('heading color') && !labels.includes('primary button padding (±2px)'));
  assert.ok(labels.includes('page bg') && labels.includes('primary button bg'));
  assert.ok(!labels.includes(':root --max-width') && !labels.includes(':root --section-padding'), 'the :root block follows the sheet too');
  assert.ok(!labels.some((l) => SECTION_LABELS.includes(l)), 'and so do the section entries');
  assert.deepEqual(edsSpec({ tokens: {}, runtimeContract: contract() }), []);
  assert.deepEqual(edsSpec({ tokens: { palette: { pageBg: '  ' } }, runtimeContract: contract() }), [], 'a blank value is absent');
});

await check('edsSpec: a runtime contract whose buttonClasses lacks .button.primary is a UsageError naming buttonClasses; one without primary-button tokens to assert is not', () => {
  for (const runtimeContract of [{}, undefined, null, { buttonClasses: '.button / .button.secondary' }, { buttonClasses: '.button.primary-large' }, { buttonClasses: 7 }]) {
    assert.throws(() => edsSpec({ tokens: sheet(), runtimeContract }), (e) => e instanceof UsageError && e.code === 2 && /buttonClasses/.test(e.message), JSON.stringify(runtimeContract));
  }
  assert.doesNotThrow(() => edsSpec({ tokens: sheet(), runtimeContract: { buttonClasses: '.button.primary, .button.secondary' } }));
  assert.doesNotThrow(() => edsSpec({ tokens: sheet(), runtimeContract: { buttonClasses: '.button.primary' } }), 'the end of the string counts');
  const noButtons = sheet();
  delete noButtons.buttons;
  assert.ok(edsSpec({ tokens: noButtons, runtimeContract: {} }).length > 0, 'no primary button in the sheet, nothing that needs the class');
});

await check('edsSpec: a token that is no string, or no value a :root block can hold, is a UsageError naming the path', () => {
  const object = sheet();
  object.palette.bodyFg = { r: 1 };
  assert.throws(() => edsSpec({ tokens: object, runtimeContract: contract() }), (e) => e instanceof UsageError && /palette\.bodyFg/.test(e.message));
  const unsafe = sheet();
  unsafe.palette.pageBg = 'red; } body { display: none';
  assert.throws(() => edsSpec({ tokens: unsafe, runtimeContract: contract() }), (e) => e instanceof UsageError && /palette\.pageBg/.test(e.message));
});

await check('edsSpec labels are donor-probe\'s DEFAULT_SPEC labels for the same token paths, so a failure reads as it does in Phase 5', () => {
  const probe = readFileSync(join(SCRIPTS, 'donor-probe.mjs'), 'utf8');
  const defaults = new Set([...probe.matchAll(/label: '([^']+)'/g)].map((m) => m[1]));
  for (const label of [...LABELS, SECTION_LABELS[0]]) assert.ok(defaults.has(label), `donor-probe's default spec has no "${label}"`);
});

// ---- runTokens against stub probes ----------------------------------------------------------------------------

// A stand-in for donor-probe: records what it was given, then writes `json` (when set), prints `stderr` and exits.
// It lives in scratch, or at `at`.
const stubProbe = (name, { exit = 0, stderr = '', json = null, at = join(scratch, `${name}.mjs`) } = {}) => {
  const file = at;
  const seen = join(scratch, `${name}.seen.json`);
  writeFileSync(file, `import { writeFileSync } from 'node:fs';
const argv = process.argv.slice(2);
writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv }));
${json ? `writeFileSync(argv[argv.indexOf('--json') + 1], ${JSON.stringify(JSON.stringify(json))});` : ''}
process.stderr.write(${JSON.stringify(stderr)});
process.exit(${exit});
`);
  return { file, seen: () => readJson(seen) };
};
const PASSING = { pass: true, results: [{ check: 'page bg = rgb(255, 255, 255)', label: 'page bg', status: 'PASS', detail: 'rgb(255, 255, 255)' }] };
const attempt = async (fn) => { try { return { value: await fn() }; } catch (e) { return { error: e }; } };

await check('runTokens hands donor-probe the spec, the preview URL and --wait-eds', async () => {
  const root = project('stub-args');
  const dir = join(root, 'stardust');
  const preview = readJson(join(outOf(root), 'preview.json'));
  const stub = stubProbe('probe-args', { exit: 0, json: PASSING });
  const r = await runTokens({ dir, slug: 'home', preview, donorProbe: stub.file });
  const { argv } = stub.seen();
  const arg = (flag) => argv[argv.indexOf(flag) + 1];
  assert.equal(arg('--tokens'), join(dir, 'reskin', 'donor-tokens.json'));
  assert.equal(arg('--spec'), join(outOf(root), 'tokens-spec.json'));
  assert.equal(arg('--rendered'), preview.url);
  assert.ok(argv.includes('--wait-eds') && argv.includes('--no-sanity'));
  assert.equal(arg('--json'), r.json);
  assert.equal(arg('--report'), r.report);
  assert.deepEqual(readJson(join(outOf(root), 'tokens-spec.json')), edsSpec({ tokens: sheet(), runtimeContract: contract() }));
  assert.equal(r.verdict, 'PASS');
  assert.equal(r.exit, 0);
  assert.equal(r.total, 1);
  assert.deepEqual(recordOf(root), { verdict: 'PASS', exit: 0, report: r.report, json: r.json, skipped: r.skipped });
});

await check('runTokens with a Figma checks file: no section padding row in the spec, and a SKIP line naming the figma step in the record', async () => {
  const root = project('stub-figma');
  mkdirSync(join(root, 'stardust', 'reskin', 'figma-checks'), { recursive: true });
  writeFileSync(join(root, 'stardust', 'reskin', 'figma-checks', 'home.json'), JSON.stringify({ version: 1, page: 'home', sections: { s01: { geometry: [{ id: 'g1', selector: ':scope', node: '1:3', measure: 'paddingBottom' }], type: [] } } }));
  const stub = stubProbe('probe-figma', { exit: 0, json: PASSING });
  const r = await runTokens({ dir: join(root, 'stardust'), slug: 'home', preview: readJson(join(outOf(root), 'preview.json')), donorProbe: stub.file });
  assert.ok(!readJson(join(outOf(root), 'tokens-spec.json')).some((e) => e.selector === 'main > .section:not(:empty)'));
  assert.deepEqual(r.skipped, ['layout.containerMaxWidth: measured by parity cap-probe', 'layout.sectionPaddingY: a Figma donor pads per module; figma checks hold the padding of 1 of 1 section(s) to their module (deployed-gate figma)']);
  const missingFace = stubProbe('probe-figma-missing-face', { exit: 0, json: { ...PASSING, results: [...PASSING.results,
    { label: 'font-family token string', status: 'UNSERVED', detail: 'declared Fixture, served fallback' },
  ] } });
  const blocked = await runTokens({ dir: join(root, 'stardust'), slug: 'home', preview: readJson(join(outOf(root), 'preview.json')), donorProbe: missingFace.file });
  assert.equal(blocked.exit, 1);
  assert.equal(blocked.total, 2);
  assert.deepEqual(blocked.failures, ['font.unserved: font-family token string: declared Fixture, served fallback']);
  assert.equal(recordOf(root).verdict, 'FAIL');
  writeFileSync(join(root, 'stardust', 'reskin', 'figma-checks', 'home.json'), '{ not json');
  await assert.rejects(runTokens({ dir: join(root, 'stardust'), slug: 'home', preview: readJson(join(outOf(root), 'preview.json')), donorProbe: stub.file }), (e) => e instanceof UsageError && /figma-checks/.test(e.message));
});

await check('runTokens: a heading row that matched nothing is a SKIP line and leaves the total; a non-heading row that matched nothing still fails', async () => {
  const root = project('stub-heading-nothing');
  const json = { pass: false, results: [
    { check: 'page bg', label: 'page bg', status: 'PASS', detail: 'rgb(255, 255, 255)' },
    { check: 'heading color', label: 'heading color', status: 'FAIL', detail: 'selector "main :is(h2)" matched nothing' },
  ] };
  const r = await runTokens({ dir: join(root, 'stardust'), slug: 'home', preview: readJson(join(outOf(root), 'preview.json')), donorProbe: stubProbe('probe-heading-nothing', { exit: 1, json }).file });
  assert.equal(r.verdict, 'PASS');
  assert.equal(r.total, 1);
  assert.ok(r.skipped.includes('heading color: selector "main :is(h2)" matched nothing on the preview'));
  const button = { pass: false, results: [...json.results, { check: 'primary button bg', label: 'primary button bg', status: 'FAIL', detail: 'selector "main a.button.primary" matched nothing' }] };
  const f = await runTokens({ dir: join(root, 'stardust'), slug: 'home', preview: readJson(join(outOf(root), 'preview.json')), donorProbe: stubProbe('probe-button-nothing', { exit: 1, json: button }).file });
  assert.equal(f.verdict, 'FAIL');
  assert.deepEqual(f.failures, ['primary button bg: selector "main a.button.primary" matched nothing']);
});

await check('runTokens: donor-probe exit 1 with its JSON is the FAIL verdict with one line per failing assertion; the record says so', async () => {
  const root = project('stub-fail');
  const json = { pass: false, results: [
    { check: 'page bg = rgb(255, 255, 255)', label: 'page bg', status: 'PASS', detail: 'rgb(255, 255, 255)' },
    { check: 'primary button bg = rgb(31, 58, 95)', label: 'primary button bg', status: 'FAIL', detail: 'rgb(200, 30, 30)' },
    { check: 'primary button fg', label: 'primary button fg', status: 'FAIL', detail: 'selector "main a.button.primary" matched nothing' },
  ] };
  const stub = stubProbe('probe-fail', { exit: 1, json });
  const preview = readJson(join(outOf(root), 'preview.json'));
  const r = await runTokens({ dir: join(root, 'stardust'), slug: 'home', preview, donorProbe: stub.file });
  assert.equal(r.verdict, 'FAIL');
  assert.equal(r.exit, 1);
  assert.equal(r.total, 3);
  assert.equal(r.failures.length, 2);
  assert.match(r.failures[0], /^primary button bg: got rgb\(200, 30, 30\), want rgb\(31, 58, 95\)$/);
  assert.match(r.failures[1], /^primary button fg: selector "main a\.button\.primary" matched nothing$/);
  assert.equal(recordOf(root).verdict, 'FAIL');
  assert.equal(recordOf(root).exit, 1);
});

await check('runTokens exit mapping: probe exit 2 is a UsageError, exit 3 a challenge (code 3), no verdict is code 124; no stale JSON or record survives', async () => {
  const root = project('stub-exits');
  const dir = join(root, 'stardust');
  const preview = readJson(join(outOf(root), 'preview.json'));
  const call = (stub) => attempt(() => runTokens({ dir, slug: 'home', preview, donorProbe: stub.file }));
  const setup = await call(stubProbe('probe-2', { exit: 2, stderr: `[donor-probe] HTTP 401 at ${preview.url}\n` }));
  assert.ok(setup.error instanceof UsageError && setup.error.code === 2, String(setup.error));
  assert.match(setup.error.message, /HTTP 401/);

  const challenge = await call(stubProbe('probe-3', { exit: 3, stderr: `[donor-probe] bot challenge at ${preview.url}\n` }));
  assert.ok(challenge.error && challenge.error.code === 3 && !(challenge.error instanceof UsageError), String(challenge.error));
  assert.match(challenge.error.message, /bot challenge/);

  for (const [name, stub] of [['exit 1, no JSON', stubProbe('probe-1', { exit: 1, stderr: 'boom\n' })], ['exit 0, no JSON', stubProbe('probe-0', { exit: 0 })], ['exit 7', stubProbe('probe-7', { exit: 7, json: PASSING })]]) {
    writeFileSync(join(outOf(root), 'tokens-probe.json'), JSON.stringify(PASSING));
    writeFileSync(join(outOf(root), 'tokens.json'), JSON.stringify({ verdict: 'PASS' }));
    const crash = await call(stub);
    assert.ok(crash.error && crash.error.code === 124 && !(crash.error instanceof UsageError), `${name}: ${String(crash.error)}`);
    assert.match(crash.error.message, /did not give a verdict/, name);
    assert.ok(!existsSync(join(outOf(root), 'tokens.json')), `${name}: no record from an earlier run`);
    if (!/JSON/.test(name)) continue;
    assert.ok(!existsSync(join(outOf(root), 'tokens-probe.json')), `${name}: the earlier JSON was removed before the probe ran, so it is not read as this run's`);
  }
  const lies = await call(stubProbe('probe-lies', { exit: 0, json: { pass: false, results: [{ check: 'x', label: 'x', status: 'FAIL', detail: 'y' }] } }));
  assert.equal(lies.error?.code, 124, 'an exit that contradicts the JSON is no verdict');
});

await check('runTokens: the sheet and the runtime contract are read from <dir>/reskin and <parent of dir>/stardust; missing or unreadable is a UsageError naming the file', async () => {
  const stub = stubProbe('probe-setup', { exit: 0, json: PASSING });
  const attemptAt = async (name, opts) => {
    const root = project(name, opts);
    return attempt(() => runTokens({ dir: join(root, 'stardust'), slug: 'home', preview: readJson(join(outOf(root), 'preview.json')), donorProbe: stub.file }));
  };
  const noSheet = await attemptAt('setup-no-sheet', { skip: ['stardust/reskin/donor-tokens.json'] });
  assert.ok(noSheet.error instanceof UsageError, String(noSheet.error));
  assert.match(noSheet.error.message, /reskin[\\/]donor-tokens\.json/);
  const noContract = await attemptAt('setup-no-contract', { skip: ['stardust/runtime-contract.json'] });
  assert.ok(noContract.error instanceof UsageError, String(noContract.error));
  assert.match(noContract.error.message, /runtime-contract\.json/);

  const bad = project('setup-bad-sheet');
  writeFileSync(join(bad, 'stardust', 'reskin', 'donor-tokens.json'), '{ nope');
  const badSheet = await attempt(() => runTokens({ dir: join(bad, 'stardust'), slug: 'home', preview: readJson(join(outOf(bad), 'preview.json')), donorProbe: stub.file }));
  assert.ok(badSheet.error instanceof UsageError && /donor-tokens\.json is not valid JSON/.test(badSheet.error.message), String(badSheet.error));

  const empty = project('setup-empty-sheet');
  writeFileSync(join(empty, 'stardust', 'reskin', 'donor-tokens.json'), '{}\n');
  const noTokens = await attempt(() => runTokens({ dir: join(empty, 'stardust'), slug: 'home', preview: readJson(join(outOf(empty), 'preview.json')), donorProbe: stub.file }));
  assert.ok(noTokens.error instanceof UsageError && /nothing to assert/.test(noTokens.error.message), `a sheet with no tokens is no pass: ${noTokens.error}`);

  const noButton = project('setup-no-button-class');
  writeFileSync(join(noButton, 'stardust', 'runtime-contract.json'), '{ "buttonClasses": ".button / .button.secondary" }\n');
  const noClass = await attempt(() => runTokens({ dir: join(noButton, 'stardust'), slug: 'home', preview: readJson(join(outOf(noButton), 'preview.json')), donorProbe: stub.file }));
  assert.ok(noClass.error instanceof UsageError && /buttonClasses/.test(noClass.error.message), String(noClass.error));
});

await check('the project copy of the scripts finds donor-probe beside the gate: a probe exit 3 is gate exit 3, no verdict is 124, exit 2 is 2, and the verdict lines come from the probe\'s JSON', async () => {
  const copy = join(scratch, 'copy');
  cpSync(SCRIPTS, join(copy, 'reskin'), { recursive: true, filter: (src) => src !== join(SCRIPTS, 'test') });
  cpSync(join(SCRIPTS, '..', '..', 'diff', 'scripts'), join(copy, 'diff'), { recursive: true });
  const at = join(copy, 'reskin', 'donor-probe.mjs');
  const gate = (name, probe) => {
    stubProbe(name, { at, ...probe });
    return run(['tokens', '--page', 'home'], { cwd: project('copy-proj'), script: join(copy, 'reskin', 'deployed-gate.mjs') });
  };
  const challenge = await gate('copy-3', { exit: 3, stderr: '[donor-probe] bot challenge at x\n' });
  assert.equal(challenge.status, 3, challenge.all);
  assert.match(challenge.stderr, /^deployed-gate: \[donor-probe\] bot challenge at x/);
  const crash = await gate('copy-1', { exit: 1, stderr: 'crashed\n' });
  assert.equal(crash.status, 124, crash.all);
  assert.match(crash.stderr, /did not give a verdict \(exit 1\): crashed/);
  const setup = await gate('copy-2', { exit: 2, stderr: '[donor-probe] unreachable\n' });
  assert.equal(setup.status, 2, setup.all);
  const fail = await gate('copy-fail', { exit: 1, json: { pass: false, results: [{ check: 'page bg = rgb(255, 255, 255)', label: 'page bg', status: 'FAIL', detail: 'rgb(0, 0, 0)' }] } });
  assert.equal(fail.status, 1, fail.all);
  assert.equal(fail.stdout.split('\n')[0], 'FAIL tokens 1/1');
  assert.ok(fail.stdout.includes('  page bg: got rgb(0, 0, 0), want rgb(255, 255, 255)'), fail.stdout);
  const pass = await gate('copy-0', { exit: 0, json: PASSING });
  assert.equal(pass.status, 0, pass.all);
  assert.equal(pass.stdout.split('\n')[0], 'PASS tokens 1/1');
});

await check('--help documents tokens beside preview; the usage errors of tokens exit 2 and write nothing', async () => {
  const dir = mkdtempSync(join(scratch, 'help-'));
  copyFileSync(GATE, join(dir, 'deployed-gate.mjs'));
  const r = await run(['--help'], { cwd: dir, script: join(dir, 'deployed-gate.mjs') });
  assert.equal(r.status, 0, r.all);
  assert.match(r.stdout, /deployed-gate\.mjs tokens --page <slug> \[--dir stardust\]/);
  assert.match(r.stdout, /layout\.containerMaxWidth/);
  assert.match(r.stdout, /layout\.sectionPaddingY, when the sheet carries it \(a px length, else exit\s+2\), is asserted as the top and bottom padding of every non-empty main > \.section/);
  assert.ok(!/layout\.sectionPaddingY \(EDS section rhythm/.test(r.stdout), 'no longer said to be skipped');
  assert.match(r.stdout, /not run: skipped/);
  assert.deepEqual(readdirSync(dir), ['deployed-gate.mjs'], 'wrote nothing');

  const root = project('tokens-usage', { preview: false });
  for (const [args, re] of [
    [['tokens'], /tokens needs --page <slug>/],
    [['tokens', '--page', '../x'], /--page must be a slug/],
    [['tokens', '--page', 'home', '--org', 'o'], /unknown flag --org for tokens/],
    [['tokens', '--page', 'home', '--sandbox'], /unknown flag --sandbox for tokens/],
    [['tokens', '--page', 'home', 'stray'], /unexpected argument "stray"/],
    [['tokens', '--page'], /--page needs a value/],
    [['tokens', '--page', 'home', '--dir'], /--dir needs a value/],
  ]) {
    const got = await run(args, { cwd: root });
    assert.equal(got.status, 2, `${args.join(' ')}: ${got.all}`);
    assert.match(got.stderr, re, args.join(' '));
  }
  assert.ok(!existsSync(join(root, 'stardust', '.work')), 'a usage error wrote nothing');
});

await check('tokens needs the record of `preview`: absent is exit 2 naming deployed-gate preview; problems is exit 2; a skipped leg is "not run: skipped", exit 0, nothing run', async () => {
  const absent = project('rec-absent', { preview: false });
  const none = await tokens(absent);
  assert.equal(none.status, 2, none.all);
  assert.match(none.stderr, /deployed-gate preview/);

  const problems = project('rec-problems', { record: { problems: ['the page path /home is outside /ns/'] } });
  const refused = await tokens(problems);
  assert.equal(refused.status, 2, refused.all);
  assert.match(refused.stderr, /preview has problems: run deployed-gate preview again/);
  assert.ok(!existsSync(join(outOf(problems), 'tokens.json')));

  // The leg is skipped before anything else is looked at: the sheet and contract need not exist either.
  const skipped = project('rec-skipped', { skip: ['stardust/runtime-contract.json', 'stardust/reskin/donor-tokens.json'], record: { skipped: true, reason: 'not an aem-boilerplate project: missing head.html at the project root', url: null, origin: null, plain: null } });
  const idle = await tokens(skipped);
  assert.equal(idle.status, 0, idle.all);
  assert.equal(idle.stdout.trim(), 'not run: skipped');
  assert.ok(!existsSync(join(outOf(skipped), 'tokens.json')) && !existsSync(join(outOf(skipped), 'tokens-spec.json')), 'nothing written');
});

await check('main dispatches tokens to a replaceable step and returns its exit code; --help runs before it', async () => {
  const lines = [];
  const code = await main(['tokens', '--page', 'home'], { log: (m) => lines.push(m), steps: { tokens: async ({ opts, log }) => { log(`stub ${opts.page}`); return 5; } } });
  assert.equal(code, 5);
  assert.deepEqual(lines, ['stub home']);
  assert.equal(await main(['tokens', '--help'], { log: () => {}, steps: { tokens: async () => { throw new Error('must not run'); } } }), 0);
});

// ---- the CLI with the real donor-probe, against the fake preview -----------------------------------------------

let playwrightOk = false;
try { await import('playwright'); playwrightOk = true; } catch { console.log('skip  browser parts (playwright not importable here; run this test in an environment that has it)'); }

if (playwrightOk) {
  const total = edsSpec({ tokens: sheet(), runtimeContract: contract() }).length - 1;
  const SKIPS = [/^SKIP layout\.containerMaxWidth: measured by parity cap-probe$/m];
  // The fixture's one h2 is the cards block's title, which no heading colour row reads: a page-level h2 in default
  // content carries the token on the variants that pass.
  const CARDS_SECTION = '<div class="section cards-container" data-section-status="initialized">';
  const PAGE_H2 = [CARDS_SECTION, `${CARDS_SECTION}<div class="default-content-wrapper"><h2 id="overview" style="color: rgb(31, 58, 95)">Overview</h2></div>`];
  const UNSERVED_LINE = /^ADVISORY tokens font\.unserved: font-family token string: declared Inter, served fallback$/m;

  await check('preview then tokens on the fake preview: PASS tokens n/n, the one SKIP line (the container measure), exit 0; the files and the record are written', async () => {
    const server = await startPreviewServer({ pages: { '/ns/home': variant('page-plain', PAGE_H2) } });
    try {
      const root = project('cli-pass', { preview: false });
      const pv = await run(['preview', '--page', 'home', '--org', 'o', '--repo', 'r', '--branch', 'b', '--path', '/ns/home', '--namespace', 'ns'], { cwd: root, env: { DEPLOY_VERIFY_ORIGIN: server.origin } });
      assert.equal(pv.status, 0, pv.all);
      const elsewhere = join(scratch, 'cli-elsewhere');
      mkdirSync(elsewhere, { recursive: true });
      const r = await tokens(elsewhere, ['--dir', join(root, 'stardust')]);
      assert.equal(r.status, 0, r.all);
      assert.match(r.stdout, new RegExp(`^PASS tokens ${total}/${total}$`, 'm'));
      for (const re of SKIPS) assert.match(r.stdout, re);
      assert.match(r.stdout, UNSERVED_LINE, 'a declared font the preview does not serve is no silent pass');
      assert.ok(!/FAIL/.test(r.stdout), r.stdout);
      const out = outOf(root);
      const rec = recordOf(root);
      assert.equal(rec.verdict, 'PASS');
      assert.equal(rec.exit, 0);
      assert.deepEqual(rec.skipped, ['layout.containerMaxWidth: measured by parity cap-probe']);
      assert.deepEqual(rec.unserved, ['font-family token string: declared Inter, served fallback']);
      assert.ok(!r.stdout.includes('sectionPaddingY'), 'the section padding is asserted, not skipped');
      assert.ok(existsSync(rec.report) && existsSync(rec.json), 'the probe\'s report and JSON are where the record says');
      assert.deepEqual(Object.keys(rec), ['verdict', 'exit', 'report', 'json', 'skipped', 'unserved']);
      assert.deepEqual(readJson(join(out, 'tokens-spec.json')), edsSpec({ tokens: sheet(), runtimeContract: contract() }));
      assert.equal(readJson(rec.json).results.length, total + 1);
      assert.ok(!existsSync(join(elsewhere, 'stardust')), 'nothing under the cwd');
      assert.ok(server.requests.some((q) => q.path === '/ns/home'), 'the page was asked for');
    } finally { await server.close(); }
  });

  await check('a changed primary-button colour is exit 1: FAIL tokens 1/n naming "primary button bg" with the page\'s and the token\'s value, and the record says FAIL', async () => {
    const page = variant('page-button-colour', PAGE_H2, ['a.button.primary { background: rgb(31, 58, 95);', 'a.button.primary { background: rgb(200, 30, 30);']);
    const server = await startPreviewServer({ pages: { '/ns/home': page } });
    try {
      const root = project('cli-fail', { origin: server.origin });
      const r = await tokens(root);
      assert.equal(r.status, 1, r.all);
      assert.match(r.stdout, new RegExp(`^FAIL tokens 1/${total}$`, 'm'));
      const lines = r.stdout.split('\n').filter((l) => l.startsWith('  '));
      assert.deepEqual(lines, ['  primary button bg: got rgb(200, 30, 30), want rgb(31, 58, 95)']);
      for (const re of SKIPS) assert.match(r.stdout, re);
      assert.ok(!/^PASS/m.test(r.stdout));
      assert.equal(recordOf(root).verdict, 'FAIL');
      assert.equal(recordOf(root).exit, 1);
    } finally { await server.close(); }
  });

  await check('heading probes find an explicitly levelled page-level heading; a heading level the preview does not deliver is a SKIP line, not a failure (the content and inherited gates judge heading levels); an h2 only inside a block fails the heading colour', async () => {
    const aria = variant('page-heading-role', [CARDS_SECTION,
      `${CARDS_SECTION}<div class="default-content-wrapper"><div role="heading" aria-level="2" style="color: rgb(31, 58, 95)">Overview</div></div>`]);
    const cardsOnly = variant('page-heading-in-block');
    const missing = variant('page-heading-missing', ['<h2 id="everything-in-one-place">Everything in one place</h2>', '<div>Everything in one place</div>']);
    const server = await startPreviewServer({ pages: { '/ns/home': aria, '/ns/missing': missing, '/ns/in-block': cardsOnly } });
    try {
      const root = project('cli-heading-role', { origin: server.origin });
      const pass = await tokens(root);
      assert.equal(pass.status, 0, pass.all);
      assert.equal(readJson(join(outOf(root), 'tokens-probe.json')).results.find((x) => x.label === 'heading color').status, 'PASS', 'the page-level heading, not the card block\'s h2');
      const record = readJson(join(outOf(root), 'preview.json'));
      writeFileSync(join(outOf(root), 'preview.json'), JSON.stringify({ ...record, url: `${server.origin}/ns/in-block` }));
      const inBlock = await tokens(root);
      assert.equal(inBlock.status, 1, inBlock.all);
      assert.deepEqual(inBlock.stdout.split('\n').filter((l) => l.startsWith('  ')), ['  heading color: no page-level heading: all 1 match(es) sit inside a block or a card, and no --pair-page to pair one by text']);
      // With the reskin page there, the block's h2 is paired by its text with the reskin page's heading of that text.
      const reskinPage = join(root, 'stardust', 'reskin', 'pages', 'home.html');
      mkdirSync(dirname(reskinPage), { recursive: true });
      writeFileSync(reskinPage, '<!doctype html><html><body><main><h1>Home</h1><h3 style="color: rgb(31, 58, 95)">Everything in ONE place</h3></main></body></html>');
      const paired = await tokens(root);
      assert.equal(paired.status, 0, paired.all);
      assert.match(readJson(join(outOf(root), 'tokens-probe.json')).results.find((x) => x.label === 'heading color').detail, /^paired by text "everything in one place"/);
      writeFileSync(reskinPage, '<!doctype html><html><body><main><h2 style="color: rgb(0, 0, 0)">Everything in one place</h2></main></body></html>');
      const pairedOff = await tokens(root);
      assert.equal(pairedOff.status, 1, pairedOff.all);
      assert.deepEqual(pairedOff.stdout.split('\n').filter((l) => l.startsWith('  ')), ['  heading color: paired by text "everything in one place" (no page-level heading): got rgb(31, 58, 95), the paired page\'s rgb(0, 0, 0)']);
      rmSync(dirname(reskinPage), { recursive: true });
      writeFileSync(join(outOf(root), 'preview.json'), JSON.stringify({ ...record, url: `${server.origin}/ns/missing` }));
      const unmatched = await tokens(root);
      assert.equal(unmatched.status, 0, unmatched.all);
      assert.ok(recordOf(root).skipped.some((x) => /^heading color: selector .* matched nothing on the preview$/.test(x)), JSON.stringify(recordOf(root).skipped));
      const model = join(root, 'stardust', 'reskin', 'content-model', 'home');
      mkdirSync(model, { recursive: true });
      writeFileSync(join(model, 'content-model.json'), JSON.stringify({ sections: [{ headings: [{ level: 'h1', text: 'Home' }, { level: 'h3', text: 'Everything in one place' }] }] }));
      const skipped = await tokens(root);
      assert.equal(skipped.status, 0, skipped.all);
      assert.ok(recordOf(root).skipped.some((x) => /^heading color: the content model has no h2/.test(x)), JSON.stringify(recordOf(root).skipped));
    } finally { await server.close(); }
  });

  await check('every non-empty main > .section is held to layout.sectionPaddingY: the empty metadata section is skipped, and a last section 60px over the token fails by its match where the first section alone would pass', async () => {
    const skipEmpty = variant('page-empty-section', PAGE_H2, ['main .section:empty { display: none; }', 'main .section:empty { display: none; padding: 0; }']);
    const off = variant('page-section-off', PAGE_H2, ['main .section.cards-container { padding: 80px 120px;', 'main .section.cards-container { padding: 140px 120px;']);
    const server = await startPreviewServer({ pages: { '/ns/home': skipEmpty, '/ns/off': off } });
    try {
      const root = project('cli-sections', { origin: server.origin });
      const pass = await tokens(root);
      assert.equal(pass.status, 0, pass.all);
      assert.match(pass.stdout, new RegExp(`^PASS tokens ${total}/${total}$`, 'm'), 'the empty section (padding 0) is not a match');
      const sectionRows = readJson(join(outOf(root), 'tokens-probe.json')).results.filter((x) => SECTION_LABELS.includes(x.label));
      assert.deepEqual(sectionRows.map((x) => [x.label, x.status, x.detail]), [['section rhythm (±16px)', 'PASS', 'all 2 matches: 96px, 80px'], ['section rhythm bottom (±16px)', 'PASS', 'all 2 matches: 96px, 80px']]);

      const record = readJson(join(outOf(root), 'preview.json'));
      writeFileSync(join(outOf(root), 'preview.json'), `${JSON.stringify({ ...record, url: `${server.origin}/ns/off`, plain: `${server.origin}/ns/off.plain.html`, path: '/ns/off' }, null, 2)}\n`);
      const fail = await tokens(root);
      assert.equal(fail.status, 1, fail.all);
      assert.match(fail.stdout, new RegExp(`^FAIL tokens 2/${total}$`, 'm'));
      assert.deepEqual(fail.stdout.split('\n').filter((l) => l.startsWith('  ')), [
        '  section rhythm (±16px): got match 2 of 2: 140px, want 80px',
        '  section rhythm bottom (±16px): got match 2 of 2: 140px, want 80px',
      ]);
    } finally { await server.close(); }
  });

  await check('a page whose button lost the primary class is a FAIL for each button assertion ("matched nothing"), never a skip; a :root token that moved fails by its name', async () => {
    const page = variant('page-no-primary', PAGE_H2, ['class="button primary">Get started', 'class="button">Get started'], ['--max-width: 1200px;', '--max-width: 1100px;']);
    const server = await startPreviewServer({ pages: { '/ns/home': page } });
    try {
      const root = project('cli-matched-nothing', { origin: server.origin });
      const r = await tokens(root);
      assert.equal(r.status, 1, r.all);
      assert.match(r.stdout, new RegExp(`^FAIL tokens 6/${total}$`, 'm'));
      for (const label of ['primary button bg', 'primary button fg', 'primary button radius', 'primary button padding (±2px)', 'primary button font size']) {
        assert.ok(r.stdout.includes(`  ${label}: selector "main a.button.primary" matched nothing`), `${label}: ${r.stdout}`);
      }
      assert.ok(r.stdout.includes('  :root --max-width: got 1100px, want 1200px'), r.stdout);
    } finally { await server.close(); }
  });

  await check('a protected preview (401 without a header) is never a pass: the probe measures nothing, exit 2', async () => {
    const server = await startPreviewServer({ token: TOKEN });
    try {
      const root = project('cli-protected', { origin: server.origin });
      const anon = await tokens(root);
      assert.equal(anon.status, 2, anon.all);
      assert.ok(!/^PASS/m.test(anon.stdout), anon.all);
    } finally { await server.close(); }
  });

  await check('a preview that does not answer is no verdict and no pass: the probe\'s refusal is exit 2 with the record removed', async () => {
    const root = project('cli-down', { origin: 'http://127.0.0.1:9' });
    writeFileSync(join(outOf(root), 'tokens.json'), '{"verdict":"PASS"}\n');
    const r = await tokens(root);
    assert.equal(r.status, 2, r.all);
    assert.ok(!/^PASS/m.test(r.stdout));
    assert.ok(!existsSync(join(outOf(root), 'tokens.json')), 'a stale record is removed');
  });
}

rmSync(scratch, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
