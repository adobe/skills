#!/usr/bin/env node
// skills/replica/scripts/test/breakpoint-lint.test.mjs — the breakpoint-lint.mjs contract: every query form normalised to
// its switch point (min/max, range, reversed, em, 1px complementary pairs collapse, `max-width: 900px` ≠ 900), CSS read in
// @media preludes only (never declarations or comments), JS media strings and innerWidth comparisons read, interpolated
// features advisory, a CSS upper bound (also a lower bound under `not`) → desktop-first exit 1 with or without a target
// (attributes and JS exempt), HTML comments blanked, off-target → exit 1 with file:line, a desktop-first row under a
// target listed once with its rewrite on the nearest target step, sizing.json target read, --inventory distinct points,
// --help that reads nothing, usage errors and a missing named file on exit 2.
// Run: node plugins/stardust/skills/replica/scripts/test/breakpoint-lint.test.mjs   (well under 1 s)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDesktopFirst, nearestStep, parseTarget, switchPoints } from '../breakpoint-lint.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'breakpoint-lint.mjs');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'breakpoint-lint-test-')));

let failed = 0; let checks = 0;
const check = (name, fn) => { checks += 1; try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const run = (cwd, ...args) => { const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const write = (base, rel, text) => { mkdirSync(dirname(join(base, rel)), { recursive: true }); writeFileSync(join(base, rel), text); };
const px = (text, kind = 'css') => switchPoints(text, kind).map((h) => h.px);

check('min/max/range/reversed/em normalise to the switch point', () => {
  assert.deepEqual(px('@media (min-width: 900px) {}'), [900]);
  assert.deepEqual(px('@media (max-width: 899px) {}'), [900]);
  assert.deepEqual(px('@media (max-width: 900px) {}'), [901]);
  assert.deepEqual(px('@media (max-width: 899.98px) {}'), [900]);
  assert.deepEqual(px('@media (width >= 600px) {}'), [600]);
  assert.deepEqual(px('@media (width < 1200px) {}'), [1200]);
  assert.deepEqual(px('@media (width <= 767px) {}'), [768]);
  assert.deepEqual(px('@media (width > 1023px) {}'), [1024]);
  assert.deepEqual(px('@media (600px <= width < 900px) {}'), [600, 900]);
  assert.deepEqual(px('@media screen and (min-width: 56.25em) {}'), [900]);
  assert.deepEqual(px('@media (min-width: 0) {}'), []);
});

check('complementary 1px pair is one switch point', () => {
  assert.deepEqual(px('@media (max-width: 840px) { a{} } @media (min-width: 841px) { b{} }'), [841, 841]);
});

check('CSS: declarations and comments are not queries; line numbers kept', () => {
  const css = '.c { max-width: 1200px; min-width: 320px; }\n/* @media (min-width: 777px) */\n\n@media (min-width: 900px) {\n.c { max-width: 600px; } }\n';
  const hits = switchPoints(css, 'css');
  assert.deepEqual(hits.map((h) => [h.px, h.line, h.form]), [[900, 4, 'min']]);
});

check('JS: matchMedia strings, constants, innerWidth both ways; inline styles and element widths ignored', () => {
  const js = [
    "const isDesktop = window.matchMedia('(min-width: 1024px)');",
    "const MQ = '(width >= 768px)';",
    'if (window.innerWidth < 1024) {}',
    'if (900 <= innerWidth) {}',
    'if (document.documentElement.clientWidth > 599) {}',
    "el.style.cssText = 'max-width: 600px';",
    'if (card.clientWidth < 300) {}',
    "// matchMedia('(min-width: 777px)')",
  ].join('\n');
  assert.deepEqual(switchPoints(js, 'js').map((h) => [h.px, h.line]), [[1024, 1], [768, 2], [1024, 3], [900, 4], [600, 5]]);
});

check('JS: an interpolated feature is advisory (px null), never a number', () => {
  const hits = switchPoints('const q = matchMedia(`(min-width: ${BP}px)`);', 'js');
  assert.deepEqual(hits.map((h) => [h.px, h.form]), [[null, '?']]);
});

check('desktop-first = a CSS upper bound only (max, <, <=, range top); attributes and JS exempt', () => {
  const flagged = (text, kind = 'css') => switchPoints(text, kind).filter(isDesktopFirst).map((h) => h.text);
  assert.deepEqual(flagged('@media (max-width: 767px) {} @media (width <= 480px) {} @media (width < 900px) {}'), ['max-width: 767px', 'width <= 480px', 'width < 900px']);
  assert.deepEqual(flagged('@media (600px <= width < 900px) {}'), ['width < 900px']);
  assert.deepEqual(flagged('@media (min-width: 768px) {} @media (width >= 900px) {} @media (prefers-reduced-motion: reduce) {}'), []);
  assert.deepEqual(flagged('<source media="(max-width: 599px)" srcset="a.jpg">', 'html'), []);
  assert.deepEqual(flagged("matchMedia('(max-width: 899px)'); if (innerWidth < 900) {}", 'js'), []);
});

check('`not` reverses the bound: query-level `not` its query, `not (…)` its group', () => {
  const hits = (text) => switchPoints(text, 'css').map((h) => [h.px, h.form]);
  assert.deepEqual(hits('@media not all and (min-width: 900px) {}'), [[900, 'max']]);
  assert.deepEqual(hits('@media not all and (max-width: 899px) {}'), [[900, 'min']]);
  assert.deepEqual(hits('@media (min-width: 600px) and (not (min-width: 900px)) {}'), [[600, 'min'], [900, 'max']]);
  assert.deepEqual(hits('@media not (width < 900px) {}'), [[900, 'min']]);
  for (const gap of [' ', '  ', '\n', '\t', ' \n\t ']) {
    assert.deepEqual(hits(`@media not${gap}(min-width: 900px) {}`), [[900, 'max']], JSON.stringify(gap));
  }
  assert.deepEqual(hits('@media not  all and (min-width: 900px) {}'), [[900, 'max']]);
  assert.deepEqual(hits('@media not print, (min-width: 600px) {}'), [[600, 'min']]);
  assert.deepEqual(hits('@media not all and (not (min-width: 600px)) {}'), [[600, 'min']]);
  assert.deepEqual(switchPoints('@media not all and (min-width: 900px) {}', 'css').filter(isDesktopFirst).map((h) => h.text), ['not min-width: 900px']);
});

check('HTML: `<!-- -->` blanked outside <style>/<script>, lines kept', () => {
  const html = "<p>don't</p><!-- @media (max-width: 600px)\n<source media=\"(max-width: 599px)\"> -->\n<style>\n@media (width >= 600px) {}\n</style>\n";
  assert.deepEqual(switchPoints(html, 'html').map((h) => [h.px, h.line]), [[600, 4]]);
});

check('parseTarget: sorted unique positive integers, else null', () => {
  assert.deepEqual(parseTarget('1200, 600,900,600'), [600, 900, 1200]);
  assert.deepEqual(parseTarget([900, 600]), [600, 900]);
  assert.equal(parseTarget('600,abc'), null);
  assert.equal(parseTarget([]), null);
});

const proj = join(root, 'proj');
write(proj, 'styles/styles.css', '@media (width >= 900px) { :root { --nav-height: 64px; } }\n');
write(proj, 'blocks/header/header.js', "const isDesktop = window.matchMedia('(width >= 900px)');\n");
write(proj, 'blocks/cards/cards.css', '.cards { display: grid; }\n@media (max-width: 599px) { .cards { gap: 8px; } }\n');
write(proj, 'blocks/cards/vendor.min.js', "matchMedia('(min-width: 1234px)');\n");
write(proj, 'node_modules/x/x.css', '@media (min-width: 1234px) {}\n');

check('no target: direction only — a desktop-first query → exit 1 with the mobile-first rewrite point', () => {
  const r = run(proj);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /blocks\/cards\/cards\.css:2 {2}max-width: 599px {2}→ desktop-first: write the narrow layout as the base, the wider one in \(width >= 600px\)/);
  assert.match(r.out, /breakpoint-lint: 1 desktop-first, 0 off-target in 1 files \(no target set\)/);
});

check('no target, mobile-first → clean, exit 0', () => {
  write(proj, 'blocks/cards/cards.css', '.cards { display: grid; gap: 8px; }\n@media (width >= 600px) { .cards { gap: 16px; } }\n');
  const r = run(proj);
  assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /clean — 3 switches in 3 files, all mobile-first \(no target set\)/);
});

check('clean against --target (min.js and node_modules not walked)', () => {
  const r = run(proj, '--target', '600,900,1200');
  assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /clean — 3 switches in 3 files, all mobile-first, all on 600,900,1200/);
});

check('off-target → exit 1, one file:line row each, summary', () => {
  write(proj, 'blocks/hero/hero.css', '\n@media (min-width: 1024px) { .hero { height: 60vh; } }\n');
  const r = run(proj, '--target', '600,900,1200');
  assert.equal(r.code, 1);
  assert.match(r.out, /blocks\/hero\/hero\.css:2 {2}min-width: 1024px {2}→ switches at 1024px/);
  assert.match(r.out, /breakpoint-lint: 0 desktop-first, 1 off-target in 1 files \(target 600,900,1200\)/);
});

check('a prototype dir lints its inline <style> and <source media> (.html)', () => {
  const protos = join(root, 'protos');
  write(protos, 'home-proposed.html', '<style>\n@media (min-width: 768px) { .x { a: b } }\n@media (max-width: 899px) { .y { a: b } }\n</style>\n<source media="(min-width: 900px)"><source media="(max-width: 599px)">\n');
  const r = run(root, '--root', protos, '--dirs', '.', '--target', '600,900,1200');
  assert.equal(r.code, 1);
  assert.match(r.out, /home-proposed\.html:2 {2}min-width: 768px {2}→ switches at 768px/);
  assert.match(r.out, /home-proposed\.html:3 {2}max-width: 899px {2}→ desktop-first/);
  assert.match(r.out, /1 desktop-first, 1 off-target in 1 files/);
  assert.doesNotMatch(r.out, /:5 /);
});

check('with a target, a desktop-first row is listed once, its rewrite on the nearest target step', () => {
  const snap = join(root, 'snap');
  write(snap, 'styles/styles.css', '@media (max-width: 767px) { .a { b: c } }\n@media (max-width: 599px) { .d { e: f } }\n');
  const r = run(snap, '--target', '600,900');
  assert.equal(r.code, 1);
  assert.match(r.out, /styles\.css:1 {2}max-width: 767px {2}→ desktop-first: write the narrow layout as the base, the wider one in \(width >= 900px\), the nearest target step to 768px/);
  assert.match(r.out, /styles\.css:2 {2}max-width: 599px {2}→ desktop-first: [^\n]*\(width >= 600px\)\n/);
  assert.doesNotMatch(r.out, /→ switches at/);
  assert.match(r.out, /breakpoint-lint: 2 desktop-first, 0 off-target in 1 files \(target 600,900\)/);
  assert.equal(nearestStep(750, [600, 900]), 600); assert.equal(nearestStep(750, [900, 600]), 600);
});

check('under a target the desktop-first hint names the nearest target step', () => {
  const protos = join(root, 'protos-hint');
  write(protos, 'a-proposed.html', '<style>\n@media (max-width: 1023px) { .y { a: b } }\n</style>\n');
  const r = run(root, '--root', protos, '--dirs', 'a-proposed.html', '--target', '600,900,1200');
  assert.equal(r.code, 1);
  assert.match(r.out, /a-proposed\.html:2 {2}max-width: 1023px {2}→ desktop-first: .* \(width >= 900px\)/);
});

check('a missing named file in --dirs → exit 2; a missing dir is skipped', () => {
  const r = run(root, '--root', join(root, 'protos'), '--dirs', 'nope-proposed.html');
  assert.equal(r.code, 2); assert.match(r.err, /nope-proposed\.html does not exist/);
  assert.equal(run(proj, '--dirs', 'blocks,missing-dir').code, 0);
});

check('target read from stardust/replica/sizing.json target (the sizing model); no file = no target; bad value or the old --design → exit 2', () => {
  write(proj, 'stardust/replica/sizing.json', JSON.stringify({ containerMaxWidth: '1200px', probeWidth: 2560, target: [600, 900, 1024, 1200] }));
  assert.equal(run(proj).code, 0);
  write(proj, 'DESIGN.json', JSON.stringify({ extensions: { breakpoints: { target: ['wide'] } } }));
  assert.equal(run(proj).code, 0, 'DESIGN.json is no longer read');
  write(proj, 'stardust/replica/sizing.json', JSON.stringify({ target: ['wide'] }));
  const r = run(proj);
  assert.equal(r.code, 2); assert.match(r.err, /sizing\.json target is not a list of positive integers/);
  const old = run(proj, '--design', 'DESIGN.json');
  assert.equal(old.code, 2); assert.match(old.err, /--design is gone/);
});

check('--inventory lists distinct switch points with min/max split', () => {
  const live = join(root, 'live');
  write(live, 'site.css', '@media (max-width: 840px){} @media (min-width: 841px){} @media (min-width: 1024px){}');
  write(live, 'page.html', '<picture><source media="(min-width: 1024px)" srcset="a.jpg"></picture>');
  const r = run(root, '--inventory', live);
  assert.equal(r.code, 0);
  assert.match(r.out, / {2}841px {2}×2 {2}min 1 \/ max 1/);
  assert.match(r.out, / 1024px {2}×2 {2}min 2 \/ max 0/);
  assert.match(r.out, /2 distinct switch points/);
});

check('--help reads nothing; usage errors exit 2 with one stderr line', () => {
  const empty = mkdtempSync(join(tmpdir(), 'breakpoint-lint-help-'));
  const h = run(empty, '--help');
  assert.equal(h.code, 0); assert.match(h.out, /Usage:/); assert.deepEqual(readdirSync(empty), []);
  rmSync(empty, { recursive: true, force: true });
  for (const args of [['--bogus'], ['--target'], ['--target', '9x'], ['--inventory']]) {
    const r = run(proj, ...args);
    assert.equal(r.code, 2, args.join(' ')); assert.equal(r.err.trim().split('\n').length, 1);
  }
});

rmSync(root, { recursive: true, force: true });
console.log(`\n${checks - failed}/${checks} passed`);
process.exit(failed ? 1 : 0);
