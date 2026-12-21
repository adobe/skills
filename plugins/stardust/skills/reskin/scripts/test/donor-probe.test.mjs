#!/usr/bin/env node
// skills/reskin/scripts/test/donor-probe.test.mjs — donor-probe options for generated specs: custom-property
// assertions, compare "firstFamily", --viewport, --no-sanity, --json, unchanged defaults.
// Browser checks skip with a printed line when playwright does not resolve. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const HERE = dirname(fileURLToPath(import.meta.url));
const PROBE = join(HERE, '..', 'donor-probe.mjs');
const run = (...a) => spawnSync(process.execPath, [PROBE, ...a], { encoding: 'utf8' });

await check('an unknown flag is still rejected with exit 2', () => {
  const r = run('--tokns', 'x');
  assert.equal(r.status, 2); assert.match(r.stderr, /unknown arg: --tokns/);
});

await check('--help documents the new options and exits 0', () => {
  const r = run('--help');
  assert.equal(r.status, 0);
  for (const f of ['--viewport', '--no-sanity', '--json']) assert.ok(r.stdout.includes(f), `usage names ${f}`);
});

await check('a value flag never takes a following --flag or a missing value: exit 2, usage names the flag, nothing written', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'donor-probe-args-'));
  try {
    const base = ['--tokens', 'tokens.json', '--rendered', 'page.html'];
    const cases = [
      [['--json', '--no-sanity'], '--json'],
      [['--json', '--report', 'r.md'], '--json'],
      [['--json'], '--json'],
      [['--viewport', '--no-sanity'], '--viewport'],
      [['--report', '--headed'], '--report'],
      [['--spec'], '--spec'],
    ];
    for (const [extra, flag] of cases) {
      const r = spawnSync(process.execPath, [PROBE, ...base, ...extra], { encoding: 'utf8', cwd });
      assert.equal(r.status, 2, extra.join(' '));
      assert.match(r.stderr, new RegExp(`${flag} needs a value`), extra.join(' '));
    }
    assert.deepEqual(readdirSync(cwd), []);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

let pw = null;
try { pw = await import('playwright'); } catch { /* no browser here */ }
if (!pw) console.log('- browser checks skipped: playwright does not resolve from here');
else {
  const dir = mkdtempSync(join(tmpdir(), 'donor-probe-'));
  try {
    const page = join(dir, 'page.html');
    writeFileSync(page, `<!doctype html><html><head><style>
:root { --max-width: 1200px; --pad:  8px   16px; }
body { font-family: Inter, "Inter-fallback", sans-serif; margin: 0 }
h1 { font-size: 56px } @media (max-width: 600px) { h1 { font-size: 32px } }
</style></head><body><h1>Title</h1></body></html>`);
    const tokens = join(dir, 'tokens.json'); writeFileSync(tokens, '{}');
    const spec = join(dir, 'spec.json');
    writeFileSync(spec, JSON.stringify([
      { label: 'max', selector: ':root', property: '--max-width', value: '1200px' },
      { label: 'fam', selector: 'body', property: 'fontFamily', value: 'inter', compare: 'firstFamily' },
      { label: 'h1', selector: 'h1', property: 'fontSize', value: '32px' },
    ]));
    const base = ['--tokens', tokens, '--rendered', page, '--spec', spec];

    await check('--viewport 360 --no-sanity --json: exit 0, no overflow line, three PASS results', () => {
      const out = join(dir, 'r.json'); const md = join(dir, 'r.md');
      const r = run(...base, '--viewport', '360', '--no-sanity', '--report', md, '--json', out);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.ok(!/overflow/.test(readFileSync(md, 'utf8')), 'no overflow line in the report');
      assert.ok(!/overflow/.test(r.stdout));
      const j = JSON.parse(readFileSync(out, 'utf8'));
      assert.equal(j.pass, true);
      assert.deepEqual(j.results.map((x) => [x.label, x.status]), [['max', 'PASS'], ['fam', 'PASS'], ['h1', 'PASS']]);
      assert.deepEqual(Object.keys(j.results[0]).sort(), ['check', 'detail', 'label', 'status']);
      assert.equal(j.results[0].check, 'max = 1200px');
    });

    await check('without --viewport the page loads at 1440 and the h1 fails', () => {
      const r = run(...base, '--no-sanity');
      assert.equal(r.status, 1);
      assert.match(r.stdout, /FAIL h1 = 32px — 56px/);
    });

    await check('--json is written without --report, and overflow results carry a null label', () => {
      const out = join(dir, 'r2.json');
      const r = run(...base, '--widths', '1440', '--json', out);
      assert.equal(r.status, 1);
      const j = JSON.parse(readFileSync(out, 'utf8'));
      assert.equal(j.pass, false);
      const ov = j.results.find((x) => /overflow/.test(x.check));
      assert.equal(ov.label, null); assert.equal(ov.status, 'PASS');
    });

    await check('custom properties compare whitespace-collapsed; tolerancePx applies', () => {
      const s2 = join(dir, 'spec2.json');
      writeFileSync(s2, JSON.stringify([
        { label: 'pad', selector: ':root', property: '--pad', value: '8px 16px' },
        { label: 'tol', selector: ':root', property: '--max-width', value: '1210px', tolerancePx: 20 },
        { label: 'miss', selector: ':root', property: '--max-width', value: '1100px' },
      ]));
      const r = run('--tokens', tokens, '--rendered', page, '--spec', s2, '--no-sanity');
      assert.equal(r.status, 1);
      assert.match(r.stdout, /FAIL miss = 1100px — 1200px/);
      assert.ok(!/FAIL pad/.test(r.stdout) && !/FAIL tol/.test(r.stdout), r.stdout);
    });

    await check('custom properties compare colours across notations and a family token on its first family', () => {
      const pg = join(dir, 'notation.html');
      writeFileSync(pg, `<!doctype html><html><head><style>
:root { --color-bg: rgb(255 255 255); --short: #FFF; --opaque: rgba(0,47,108,1); --half: rgb(0 0 0 / 50%);
  --heading-font-family: montserrat, montserrat-fallback, arial, sans-serif; }
</style></head><body></body></html>`);
      const s = join(dir, 'notation.json');
      writeFileSync(s, JSON.stringify([
        { label: 'bg', selector: ':root', property: '--color-bg', value: 'rgb(255, 255, 255)' },
        { label: 'short', selector: ':root', property: '--short', value: '#ffffff' },
        { label: 'opaque', selector: ':root', property: '--opaque', value: '#002f6c' },
        { label: 'half', selector: ':root', property: '--half', value: 'rgba(0, 0, 0, 0.5)' },
        { label: 'family', selector: ':root', property: '--heading-font-family', value: 'Montserrat, Arial, sans-serif' },
        { label: 'off', selector: ':root', property: '--color-bg', value: 'rgb(255, 255, 254)' },
        { label: 'offfamily', selector: ':root', property: '--heading-font-family', value: 'Arial, sans-serif' },
      ]));
      const r = run('--tokens', tokens, '--rendered', pg, '--spec', s, '--no-sanity');
      assert.equal(r.status, 1, r.stdout);
      for (const l of ['bg', 'short', 'opaque', 'half', 'family']) assert.ok(!new RegExp(`FAIL ${l} `).test(r.stdout), `${l}: ${r.stdout}`);
      assert.match(r.stdout, /FAIL off = rgb\(255, 255, 254\)/);
      assert.match(r.stdout, /FAIL offfamily = /);
    });

    await check('exclude skips declared overrides: measures the first other match, SKIPs when every match is excluded', () => {
      const pg = join(dir, 'inset.html');
      writeFileSync(pg, '<!doctype html><html><body><main><section class="inset"><div class="container" style="max-width:none">a</div></section><section><div class="container" style="max-width:1180px">b</div></section></main></body></html>');
      const s4 = join(dir, 'spec4.json');
      const entry = { label: 'measure', selector: 'main .container', exclude: '.inset > .container', property: 'maxWidth', value: '1180px', tolerancePx: 20 };
      writeFileSync(s4, JSON.stringify([entry]));
      const r = run('--tokens', tokens, '--rendered', pg, '--spec', s4, '--no-sanity');
      assert.equal(r.status, 0, r.stdout);
      const pg2 = join(dir, 'inset2.html');
      writeFileSync(pg2, '<!doctype html><html><body><main><section class="inset"><div class="container" style="max-width:none">a</div></section></main></body></html>');
      const jp = join(dir, 'inset2.json');
      const r2 = run('--tokens', tokens, '--rendered', pg2, '--spec', s4, '--no-sanity', '--json', jp);
      assert.equal(r2.status, 0, r2.stdout);
      const got = JSON.parse(readFileSync(jp, 'utf8')).results.find((x) => x.label === 'measure');
      assert.equal(got.status, 'SKIP'); assert.match(got.detail, /all 1 match\(es\) declare an override/);
    });

    await check('onPageBg: a heading over a sibling hero image and scrim (no painted ancestor) is not on the page: SKIP; a heading on the plain page is still asserted', () => {
      const pg = join(dir, 'banner.html');
      writeFileSync(pg, `<!doctype html><html><head><style>body{margin:0;background:#fff}.hero{position:relative;height:400px}
        .hero img{position:absolute;inset:0;width:100%;height:100%}.hero::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.45)}
        .banner{position:absolute;inset:auto 0 40px;z-index:1}.banner h2{color:#fff;margin:0}</style></head>
        <body><main><div class="hero"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt=""><div class="banner"><h2>Onkologie</h2></div></div></main></body></html>`);
      const sp = join(dir, 'banner-spec.json');
      writeFileSync(sp, JSON.stringify([{ label: 'heading color', selector: 'main h2', property: 'color', value: 'rgb(131, 0, 81)', onPageBg: true }]));
      const jp = join(dir, 'banner.json');
      const r = run('--tokens', tokens, '--rendered', pg, '--spec', sp, '--no-sanity', '--json', jp);
      assert.equal(r.status, 0, r.stdout);
      const got = JSON.parse(readFileSync(jp, 'utf8')).results.find((x) => x.label === 'heading color');
      assert.equal(got.status, 'SKIP'); assert.match(got.detail, /sit on an image/);
      const plain = join(dir, 'plain-h2.html');
      writeFileSync(plain, '<!doctype html><html><body style="background:#fff"><main><div class="hero" style="position:relative"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" style="width:100px;height:100px"></div><h2 style="color:#fff">Onkologie</h2></main></body></html>');
      const r2 = run('--tokens', tokens, '--rendered', plain, '--spec', sp, '--no-sanity');
      assert.equal(r2.status, 1, r2.stdout);
      assert.match(r2.stdout, /FAIL heading color/);
    });

    await check('onPageBg: an ancestor\'s positioned ::before or ::after with a background is the surface under the heading (the usual EDS hero): SKIP; a small decorative pseudo is not', () => {
      const sp = join(dir, 'pseudo-spec.json');
      writeFileSync(sp, JSON.stringify([{ label: 'heading color', selector: 'main h1', property: 'color', value: 'rgb(131, 0, 81)', onPageBg: true }]));
      const hero = (css) => `<!doctype html><html><head><style>body{margin:0;background:#fff}.hero{position:relative;height:400px}${css}
        .hero h1{position:relative;color:#fff;margin:0}</style></head><body><main><div class="hero"><div><h1>Welcome</h1></div></div></main></body></html>`;
      for (const [name, css] of [['image', '.hero::before{content:"";position:absolute;inset:0;background-image:linear-gradient(#000,#333)}'], ['scrim', '.hero::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.45)}']]) {
        const pg = join(dir, `pseudo-${name}.html`); writeFileSync(pg, hero(css));
        const jp = join(dir, `pseudo-${name}.json`);
        const r = run('--tokens', tokens, '--rendered', pg, '--spec', sp, '--no-sanity', '--json', jp);
        assert.equal(r.status, 0, `${name}: ${r.stdout}`);
        assert.equal(JSON.parse(readFileSync(jp, 'utf8')).results[0].status, 'SKIP', name);
      }
      const dot = join(dir, 'pseudo-dot.html');
      writeFileSync(dot, hero('.hero::before{content:"";position:absolute;top:0;left:0;width:8px;height:8px;background:#000}'));
      const r = run('--tokens', tokens, '--rendered', dot, '--spec', sp, '--no-sanity');
      assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /FAIL heading color/);
    });

    await check('the default heading color row probes the first page-level heading, not a card title or a block heading; none outside pairs the same heading by its text with --pair-page (PASS on the paired colour, FAIL off it); no text on both sides is a FAIL, never a skip', () => {
      const t = join(dir, 'heading-tokens.json');
      writeFileSync(t, JSON.stringify({ palette: { headingFg: 'rgb(131, 0, 81)' } }));
      const css = '<style>body{background:#fff}.card h2,.block h2{color:rgb(208, 0, 111)}h2{color:rgb(131, 0, 81)}</style>';
      const page = (name, body, style = css) => {
        const pg = join(dir, `${name}.html`);
        writeFileSync(pg, `<!doctype html><html><head>${style}</head><body><main>${body}</main></body></html>`);
        return pg;
      };
      const status = (name, body, ...more) => {
        const pg = page(name, body);
        const jp = join(dir, `${name}.json`);
        run('--tokens', t, '--rendered', pg, '--no-sanity', '--json', jp, ...more);
        return JSON.parse(readFileSync(jp, 'utf8')).results.find((x) => x.label === 'heading color');
      };
      assert.equal(status('card-first', '<section><div class="cards"><div class="card"><h2>Featured</h2></div></div></section><section><h2>Our work</h2></section>').status, 'PASS');
      assert.equal(status('block-first', '<div class="section"><div class="cards block"><ul><li><h2>Featured</h2></li></ul></div></div><div class="section"><div class="default-content-wrapper"><h2>Our work</h2></div></div>').status, 'PASS');
      assert.equal(status('section-off', '<section class="cards-container"><h2 style="color:#000">Our work</h2></section>').status, 'FAIL', 'a section wrapper named for its block is no card');
      const CARDS = '<section><div class="cards"><div class="card"><h2>Other</h2></div><div class="card"><h2>Featured  Work</h2></div></div></section>';
      const none = status('cards-only', CARDS);
      assert.equal(none.status, 'FAIL'); assert.match(none.detail, /^no page-level heading: all 2 match\(es\) sit inside a block or a card, and no --pair-page/);
      const same = page('pair-same', '<section class="hero"><h3>Featured work</h3></section>', '<style>h3{color:rgb(208, 0, 111)}</style>');
      const paired = status('cards-paired', CARDS, '--pair-page', same);
      assert.equal(paired.status, 'PASS', paired.detail); assert.match(paired.detail, /^paired by text "featured work"/);
      const off = page('pair-off', '<h2>Featured work</h2>', '<style>h2{color:rgb(0, 0, 0)}</style>');
      const offR = status('cards-off', CARDS, '--pair-page', off);
      assert.equal(offR.status, 'FAIL'); assert.equal(offR.detail, 'paired by text "featured work" (no page-level heading): got rgb(208, 0, 111), the paired page\'s rgb(0, 0, 0)');
      const nomatch = status('cards-nomatch', CARDS, '--pair-page', page('pair-none', '<h2>Elsewhere</h2>'));
      assert.equal(nomatch.status, 'FAIL'); assert.match(nomatch.detail, /no heading text matches one on the paired page$/);
    });

    await check('firstFamily compares only the first family, quote-stripped and case-folded', () => {
      const s3 = join(dir, 'spec3.json');
      writeFileSync(s3, JSON.stringify([
        { label: 'ok', selector: 'body', property: 'fontFamily', value: '"INTER", Arial', compare: 'firstFamily' },
        { label: 'bad', selector: 'body', property: 'fontFamily', value: 'sans-serif', compare: 'firstFamily' },
      ]));
      const r = run('--tokens', tokens, '--rendered', page, '--spec', s3, '--no-sanity');
      assert.equal(r.status, 1);
      assert.match(r.stdout, /FAIL bad = sans-serif/); assert.ok(!/FAIL ok/.test(r.stdout));
    });

    await check('served: a matching first family that is not served is UNSERVED (no PASS, no FAIL, exit 0); a loaded face, a generic family or a match "all" over served elements is PASS; a weight no loaded face covers is UNSERVED', () => {
      const failing = join(dir, 'unserved.html');
      writeFileSync(failing, `<!doctype html><html><head><style>
@font-face { font-family: Brand; src: url("no-such-brand.woff2"); }
body { font-family: Brand, sans-serif; margin: 0 } .g { font-family: sans-serif }
</style></head><body><p>Body</p><p class="g">Generic</p></body></html>`);
      const s4 = join(dir, 'spec4.json');
      writeFileSync(s4, JSON.stringify([
        { label: 'brand', selector: 'p', property: 'fontFamily', value: 'Brand', compare: 'firstFamily', served: true },
        { label: 'all', selector: 'p:not(.g)', property: 'fontFamily', value: 'Brand', compare: 'firstFamily', served: true, match: 'all' },
        { label: 'generic', selector: '.g', property: 'fontFamily', value: 'sans-serif', compare: 'firstFamily', served: true },
        { label: 'plain', selector: 'p', property: 'fontFamily', value: 'Brand', compare: 'firstFamily' },
      ]));
      const out = join(dir, 'r4.json');
      const r = run('--tokens', tokens, '--rendered', failing, '--spec', s4, '--no-sanity', '--json', out);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /PASS — 2\/4 assertions, 2 font not served/);
      assert.match(r.stdout, /^ {2}UNSERVED brand = Brand — declared Brand, served fallback$/m);
      const j = JSON.parse(readFileSync(out, 'utf8'));
      assert.deepEqual(j.results.map((x) => [x.label, x.status]), [['brand', 'UNSERVED'], ['all', 'UNSERVED'], ['generic', 'PASS'], ['plain', 'PASS']]);
      assert.equal(j.pass, true);

      const font = join(HERE, '..', '..', '..', '..', '..', 'aem', 'project-management', 'fonts', 'SourceSans3-Regular.otf');
      copyFileSync(font, join(dir, 'brand.otf'));
      const loaded = join(dir, 'served.html');
      writeFileSync(loaded, readFileSync(failing, 'utf8').replace('url("no-such-brand.woff2")', 'url("brand.otf")').replace('</style>', 'b { font-weight: 700 }\n</style>').replace('<p>Body</p>', '<p>Body <b>bold</b></p>'));
      const s5 = join(dir, 'spec5.json');
      writeFileSync(s5, JSON.stringify([
        { label: 'brand', selector: 'p', property: 'fontFamily', value: 'Brand', compare: 'firstFamily', served: true },
        { label: 'bold', selector: 'b', property: 'fontFamily', value: 'Brand', compare: 'firstFamily', served: true },
      ]));
      const out5 = join(dir, 'r5.json');
      assert.equal(run('--tokens', tokens, '--rendered', loaded, '--spec', s5, '--no-sanity', '--json', out5).status, 0);
      const j5 = JSON.parse(readFileSync(out5, 'utf8'));
      assert.deepEqual(j5.results.map((x) => [x.label, x.status, x.status === 'UNSERVED' ? x.detail : '']), [
        ['brand', 'PASS', ''], ['bold', 'UNSERVED', 'declared Brand, no 700 face loaded (synthesized)'],
      ]);
    });

    await check('the default spec still FAILs a selector that matches nothing', () => {
      const t2 = join(dir, 'tokens2.json');
      writeFileSync(t2, JSON.stringify({ buttons: { primary: { background: 'rgb(0, 0, 0)' } } }));
      const r = run('--tokens', t2, '--rendered', page);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /FAIL primary button bg — selector "main \.btn" matched nothing/);
    });

    await check('--viewport rejects a non-positive-integer value with exit 2', () => {
      for (const v of ['0', '-5', 'abc', '36.5', '']) {
        const r = run(...base, '--viewport', v);
        assert.equal(r.status, 2, `--viewport "${v}"`);
        assert.match(r.stderr, /--viewport needs a positive integer/);
      }
      assert.equal(run(...base, '--viewport').status, 2);
    });

    // match "all": five sections with 64px padding-top except the third, at `middle`; an empty one first, with none.
    const sections = (name, middle) => {
      const file = join(dir, `${name}.html`);
      const rows = [1, 2, 3, 4, 5].map((i) => `<div class="section${i === 3 ? ' mid' : ''}"><p>Section ${i}</p></div>`).join('');
      writeFileSync(file, `<!doctype html><html><head><style>body{margin:0}main>.section{padding:64px 0}main>.section:empty{padding:0}main>.mid{padding-top:${middle}}</style></head><body><main><div class="section"></div>${rows}</main></body></html>`);
      return file;
    };
    const entry = (extra = {}) => ({ label: 'rhythm', selector: 'main > .section:not(:empty)', property: 'paddingTop', value: '64px', tolerancePx: 16, ...extra });
    const probe = (page2, entries, ...more) => {
      const s = join(dir, `spec-${Math.random().toString(36).slice(2)}.json`);
      writeFileSync(s, JSON.stringify(entries));
      return run('--tokens', tokens, '--rendered', page2, '--spec', s, '--no-sanity', ...more);
    };

    await check('match "all": every match within tolerance passes; the detail says how many matches there were', () => {
      const out = join(dir, 'all-pass.json');
      const r = probe(sections('all-pass', '72px'), [entry({ match: 'all' })], '--json', out);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const [result] = JSON.parse(readFileSync(out, 'utf8')).results;
      assert.deepEqual({ label: result.label, status: result.status, detail: result.detail }, { label: 'rhythm', status: 'PASS', detail: 'all 5 matches: 64px, 72px' });
      assert.equal(result.check, 'rhythm = 64px');
    });

    await check('match "all": one middle match off is a FAIL naming it (index of count, and its value); the others are not named', () => {
      const r = probe(sections('all-fail', '96px'), [entry({ match: 'all' })]);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /^  FAIL rhythm = 64px — match 3 of 5: 96px$/m);
      assert.ok(!/match [1245] of/.test(r.stdout), r.stdout);
      const json = join(dir, 'all-fail.json');
      probe(sections('all-fail', '96px'), [entry({ match: 'all' })], '--json', json);
      assert.equal(JSON.parse(readFileSync(json, 'utf8')).results[0].detail, 'match 3 of 5: 96px');
    });

    await check('match "all": a failure past the cap names the first five failing matches and counts the rest; no match at all is "matched nothing"', () => {
      const page2 = join(dir, 'all-many.html');
      writeFileSync(page2, `<!doctype html><html><head><style>body{margin:0}.row{padding-top:200px}.row:first-child{padding-top:64px}</style></head><body>${'<p class="row">x</p>'.repeat(8)}</body></html>`);
      const r = probe(page2, [{ label: 'many', selector: '.row', property: 'paddingTop', value: '64px', tolerancePx: 16, match: 'all' }, entry({ match: 'all', label: 'none', selector: '.no-such' })]);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /^  FAIL many = 64px — match 2 of 8: 200px; match 3 of 8: 200px; match 4 of 8: 200px; match 5 of 8: 200px; match 6 of 8: 200px; … 2 more$/m, r.stdout);
      assert.match(r.stdout, /^  FAIL none — selector "\.no-such" matched nothing$/m);
    });

    await check('without "match" (or with "first") only the first match is asserted, as before: the same page with a middle match off passes', () => {
      const page2 = sections('first-only', '96px');
      for (const extra of [{}, { match: 'first' }]) {
        const r = probe(page2, [entry(extra)]);
        assert.equal(r.status, 0, r.stdout + r.stderr);
      }
      const bad = probe(page2, [entry({ value: '200px' })]);
      assert.equal(bad.status, 1);
      assert.match(bad.stdout, /^  FAIL rhythm = 200px — 64px$/m, 'the failure still reads as the computed value of the first match');
    });

    await check('a match that is neither "all" nor "first" is a setup error, exit 2 naming the entry, before any page is opened', () => {
      const r = probe(sections('bad-match', '64px'), [entry({ match: 'every' })]);
      assert.equal(r.status, 2);
      assert.match(r.stderr, /spec entry "rhythm": match must be "all" \(every match\) or "first" \(the default\), got "every"/);
    });

    await check('--model whose content has no button SKIPs a needs:"button" entry; with a button it is asserted', () => {
      const page2 = sections('needs-button', '64px');
      const model = (ordered) => {
        const f = join(dir, `model-${Math.random().toString(36).slice(2)}.json`);
        writeFileSync(f, JSON.stringify({ sections: [{ slot: 's01', ordered }] }));
        return f;
      };
      const btn = { label: 'button', selector: 'main .btn', property: 'paddingTop', value: '10px', needs: 'button' };
      const none = probe(page2, [entry(), btn], '--model', model([{ kind: 'p', text: 'Hi' }]));
      assert.equal(none.status, 0, none.stderr);
      assert.match(none.stdout, /SKIP button .*has no button/);
      const withBtn = probe(page2, [entry(), btn], '--model', model([{ kind: 'cta', buttonLike: true, text: 'Go' }]));
      assert.equal(withBtn.status, 1, withBtn.stderr);
      assert.match(withBtn.stdout, /FAIL button/);
    });

    await check('--help names the spec key', () => {
      assert.match(run('--help').stdout, /"match": "all"/);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (pw) {
  const dir = mkdtempSync(join(tmpdir(), 'donor-probe-rhythm-'));
  try {
    const tokens = join(dir, 'tokens.json'); writeFileSync(tokens, JSON.stringify({ layout: { sectionPaddingY: '40px' } }));
    const spec = join(dir, 'spec.json');
    writeFileSync(spec, JSON.stringify([{ label: 'rhythm', selector: 'main section', property: 'paddingTop', token: 'layout.sectionPaddingY', tolerancePx: 16 }]));
    const pageOf = (sections) => { const p = join(dir, `p${Math.random().toString(36).slice(2)}.html`); writeFileSync(p, `<!doctype html><html><head><style>body{margin:0} section{padding:40px 0}</style></head><body><main>${sections}</main></body></html>`); return p; };
    const probe = (page) => { const out = join(dir, `${Math.random().toString(36).slice(2)}.json`); const r = run('--tokens', tokens, '--rendered', page, '--spec', spec, '--no-sanity', '--json', out); return { r, j: JSON.parse(readFileSync(out, 'utf8')) }; };
    await check('section rhythm: a source-spaced band (.src-pad) is no match for the token, and is held to at most 2 × the token', () => {
      const ok = probe(pageOf('<section class="src-pad" style="padding-top:72px">a</section><section>b</section>'));
      assert.equal(ok.r.status, 0, ok.r.stdout + ok.r.stderr);
      assert.deepEqual(ok.j.results.map((x) => [x.check, x.status]), [['rhythm: source-spaced bands ≤ 2 × 40px', 'PASS'], ['rhythm = 40px', 'PASS']]);
      const over = probe(pageOf('<section class="src-pad" style="padding-top:100px">a</section><section>b</section>'));
      assert.equal(over.r.status, 1);
      assert.match(over.j.results[0].detail, /1 of 1 over 96px: 100px/);
      const plain = probe(pageOf('<section style="padding-top:72px">a</section>'));
      assert.equal(plain.r.status, 1, 'a band the donor spaces is still judged on the token');
      const only = probe(pageOf('<section class="src-pad" style="padding-top:72px">a</section>'));
      assert.deepEqual(only.j.results.map((x) => x.status), ['PASS', 'SKIP']);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

console.log(failed ? `\n${failed} check(s) failed` : 'all checks passed');
process.exitCode = failed ? 1 : 0;
