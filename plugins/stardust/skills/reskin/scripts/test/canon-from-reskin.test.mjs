#!/usr/bin/env node
// skills/reskin/scripts/test/canon-from-reskin.test.mjs — the reskin → migrate bridge. Pure part: CSS lift
// (every :root block merged into one, kept separately; class-based rules and @media lifted, element rules left), module skeletons
// (slot body emptied, band image blanked), compositional moves, canon delta and content-aware stale
// flags. CLI part (temp dir; pins are skipped when playwright is absent): --help before any I/O,
// refusals, a full run writes canon/ + design/ (the donor's) + migration.json with :root first and a first-approval history entry
// (capture or a skip finding), an unchanged --force re-run keeps
// every file and flags nothing, a changed archetype flags the approved sibling. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonDelta, compositionalMoves, liftCss, mappedSkeletons, mappingModuleIssues, moduleSkeletons, otherArchetypes, previousShot, siblingsToDirect, staleFlags, withoutStamp } from '../canon-from-reskin.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'canon-from-reskin.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const STYLE = `:root { --a: red; }
body:has(> .site-main) { margin: 0; }
.site-main .btn { color: var(--a); }
h1 { font-size: 2em; }
@media (max-width: 640px) { .site-main .btn { width: 100%; } main p { margin: 0; } }
@font-face { font-family: X; }`;
const IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const page = (accent = 'red') => `<!doctype html><html><head><style>${STYLE.replace('red', accent)}</style></head><body>
<header class="site-header" data-canon="header"><a href="/">Home</a></header>
<main class="site-main" data-template="login">
  <section class="band layout-media-band" data-slot="s01" data-module="M2">
    <img class="band-img" src="${IMAGE}" alt="bg">
    <div class="container"><div class="panel"><div class="flow" data-slot-body>
        <h1 class="heading">Login</h1>
    </div></div></div>
  </section>
</main>
<footer class="site-footer" data-canon="footer"><p>Footer</p></footer></body></html>`;

check('liftCss: :root separate; class-based rules and @media inner rules lifted; element and @font-face rules left', () => {
  const r = liftCss(STYLE);
  assert.equal(r.rootBlock, ':root { --a: red; }');
  assert.ok(r.lifted.some((l) => l.startsWith('body:has(> .site-main)')));
  assert.ok(r.lifted.some((l) => l.startsWith('.site-main .btn')));
  assert.ok(r.lifted.some((l) => /^@media \(max-width: 640px\) \{\n {2}\.site-main \.btn/.test(l) && !l.includes('main p')));
  assert.deepEqual(r.leftBehind, ['h1', '@media (max-width: 640px) main p', '@font-face']);
});
check('liftCss: every :root block is merged into the one rootBlock (stream-render emits two); a later name wins in place', () => {
  const r = liftCss(`:root {
  --max-width: 1200px;
  /* absent in donor-tokens.json: --radius */
}
:root {
  --palette-accent: #c00;
  --max-width: 1140px;
  --type-family: "A; B", sans-serif;
  --bg: url(data:image/png;base64,AA==);
}
.site-main .btn { color: var(--palette-accent); max-width: var(--max-width); }`);
  assert.equal(r.rootBlock, ':root {\n  --max-width: 1140px;\n  --palette-accent: #c00;\n  --type-family: "A; B", sans-serif;\n  --bg: url(data:image/png;base64,AA==);\n}');
  assert.deepEqual(r.lifted, ['.site-main .btn { color: var(--palette-accent); max-width: var(--max-width); }']);
  assert.equal(liftCss('.x { color: red; }').rootBlock, null);
});
check('moduleSkeletons: slot body emptied, band image blanked, per-page content gone', () => {
  const { modules, findings } = moduleSkeletons(page());
  assert.deepEqual(findings, []);
  const m2 = modules.get('M2');
  assert.match(m2, /<div class="flow" data-slot-body><\/div><\/div><\/div>\s*<\/section>$/);
  assert.match(m2, /<img class="band-img" data-slot="media" alt="" src="">/);
  assert.ok(!m2.includes('Login') && !m2.includes(IMAGE));
});
check('moduleSkeletons: a module without [data-slot-body] is a finding', () => {
  const { findings } = moduleSkeletons('<section data-module="M9"><p>x</p></section>');
  assert.match(findings[0], /module M9: no \[data-slot-body\]/);
});
check('moduleSkeletons: split layout (media after the body) is emptied and its image blanked', () => {
  const { modules, findings } = moduleSkeletons(`<section class="band layout-split" data-slot="s01" data-module="M1">
      <div class="container"><div class="panel"><div class="flow" data-slot-body>
          <h1 class="heading">Hero</h1>
      </div><img class="split-img" src="https://x.test/h.svg" alt="hero"></div></div>
    </section>`);
  assert.deepEqual(findings, []);
  const m1 = modules.get('M1');
  assert.match(m1, /<div class="flow" data-slot-body><\/div><img class="split-img" data-slot="media" alt="" src=""><\/div><\/div>\s*<\/section>$/);
  assert.ok(!m1.includes('Hero') && !m1.includes('h.svg'));
});
check('moduleSkeletons: a split head (headings above the split) keeps its box but none of its text', () => {
  const { modules } = moduleSkeletons(`<section class="band layout-split" data-slot="s01" data-module="M1">
      <div class="container"><div class="panel"><div class="split-head"><h2 class="heading">Exacerbations</h2></div><div class="flow" data-slot-body>
          <p class="lead">Copy</p>
      </div><img class="split-img" src="https://x.test/h.svg" alt="hero"></div></div>
    </section>`);
  const m1 = modules.get('M1');
  assert.match(m1, /<div class="panel"><div class="split-head"><\/div><div class="flow" data-slot-body><\/div><img class="split-img" data-slot="media"/);
  assert.ok(!m1.includes('Exacerbations') && !m1.includes('Copy'));
});
check('otherArchetypes: first approved/migrated page per other type, own type and unapproved pages skipped', () => {
  const pages = [
    { slug: 'home', type: 'landing', status: 'approved', prototypePath: 'h.html' },
    { slug: 'about', type: 'landing', status: 'approved', prototypePath: 'a.html' },
    { slug: 'blog', type: 'listing', status: 'prototyped', prototypePath: 'b0.html' },
    { slug: 'news', type: 'listing', status: 'migrated', prototypePath: 'n.html' },
    { slug: 'faq', type: 'faq', status: 'approved' },
    { slug: 'misc', status: 'approved', prototypePath: 'm.html' },
  ];
  assert.deepEqual(otherArchetypes(pages, 'home'), [{ slug: 'news', type: 'listing', prototypePath: 'n.html' }]);
  // first page of a type has no prototype: the next one with a prototype stands in, never the type dropped
  const gap = [{ slug: 'about', type: 'landing', status: 'migrated' }, { slug: 'blog', type: 'listing', status: 'migrated', prototypePath: 'b.html' }, { slug: 'index', type: 'landing', status: 'migrated', prototypePath: 'i.html' }];
  assert.deepEqual(otherArchetypes(gap, 'blog'), [{ slug: 'index', type: 'landing', prototypePath: 'i.html' }]);
  // the ledger's handoff archetype wins over list order
  assert.deepEqual(otherArchetypes(pages, 'news', { landing: { archetype: 'about' } }), [{ slug: 'about', type: 'landing', prototypePath: 'a.html' }]);
  assert.deepEqual(otherArchetypes(pages, 'news', { landing: { archetype: 'nope' } }), [{ slug: 'home', type: 'landing', prototypePath: 'h.html' }]);
});
check('mappingModuleIssues: modules without a skeleton and modules composed more than one way', () => {
  const mapping = { pages: {
    home: { slots: { s01: { module: 'M1', layout: 'split', width: 'wide' }, s02: { module: 'M1', layout: 'split', width: 'wide' }, s03: { module: 'M3', layout: 'cards', columns: 2 } } },
    blog: { slots: { s01: { module: 'M2' }, s02: { module: 'M3', layout: 'stack' }, s03: { module: 'M1', layout: 'split', width: 'wide', columns: 3 } } },
  } };
  const r = mappingModuleIssues(mapping, ['M1', 'M3']);
  assert.deepEqual(r.missing, ['M2']);
  assert.deepEqual(r.mixed.map((m) => m.id), ['M3']);
  assert.deepEqual(r.mixed[0].compositions.map((c) => c.at), [['home:s03'], ['blog:s02']]);
});
check('compositionalMoves: chrome line, one line per distinct module composition, button rule; at most 7', () => {
  const moves = compositionalMoves({ chrome: { header: ['s01'], footer: ['s02'] }, pages: { a: { slots: { s01: { module: 'M2', layout: 'media-band', width: 'narrow' } } }, b: { slots: { s01: { module: 'M2', layout: 'media-band', width: 'narrow' } } } } });
  assert.equal(moves.length, 3);
  assert.match(moves[1], /Module M2 composes as a media-band section at narrow width/);
});
check('withoutStamp drops HTML and CSS provenance stamps only', () => {
  assert.equal(withoutStamp('<!-- stardust:canon\n  writtenAt: x\n-->\n<header></header>'), '<header></header>');
  assert.equal(withoutStamp(':root{}\n/* stardust:canon writtenAt y */\n.a{}'), ':root{}\n.a{}');
});
check('canonDelta: null on first approval; lists changed, added and removed files and modules', () => {
  assert.equal(canonDelta(null, { files: {} }), null);
  const prev = { files: { header: { sha: 'h' }, css: { sha: 'c' } }, modules: { M1: '1', M2: '2' } };
  assert.deepEqual(canonDelta(prev, { files: { header: { sha: 'h' }, css: { sha: 'c2' }, footer: { sha: 'f' } }, modules: { M2: '2', M3: '3' } }), ['css', 'footer', 'module:M1', 'module:M3']);
  assert.deepEqual(canonDelta(prev, prev), []);
});
check('previousShot: the latest history entry with a capture, else null', () => {
  assert.equal(previousShot([]), null); assert.equal(previousShot(undefined), null);
  const h = [{ at: '1', shot: 'a.png' }, { at: '2', shot: 'b.png' }, { at: '3' }];
  assert.equal(previousShot(h).shot, 'b.png');
  // multi-archetype canon: compare an archetype only with its own previous capture
  const m = [{ from: 'home', shot: 'h1.png' }, { from: 'news', shot: 'n1.png' }];
  assert.equal(previousShot(m, 'home').shot, 'h1.png'); assert.equal(previousShot(m, 'faq'), null);
});
check('staleFlags: approved non-archetype pages on any change; migrated pages only when their sidecar no longer matches', () => {
  const next = { files: { header: { sha: 'h' }, footer: { sha: 'f' }, css: { sha: 'c2' } }, archetypeSha: 'a2' };
  const pages = [
    { slug: 'arch', status: 'approved' }, { slug: 'sib', status: 'approved' }, { slug: 'dir', status: 'directed' },
    { slug: 'm-old', status: 'migrated' }, { slug: 'm-new', status: 'migrated' }, { slug: 'm-mod', status: 'migrated' }, { slug: 'm-noside', status: 'migrated' },
  ];
  const sidecars = {
    'm-old': { canonShas: { header: 'h', footer: 'f', css: 'c1' }, archetypeSha: 'a1' },
    'm-new': { canonShas: { header: 'h', footer: 'f', css: 'c2' }, archetypeSha: 'a2' },
    'm-mod': { canonShas: { header: 'h', footer: 'f', css: 'c2' }, modules: ['M2'] },
  };
  const out = staleFlags({ pages, archetype: 'arch', changed: ['css', 'module:M2'], sidecars, next });
  assert.deepEqual(out, [
    { slug: 'sib', affected: ['css', 'module:M2'] },
    { slug: 'm-old', affected: ['css', 'archetype'] },
    { slug: 'm-mod', affected: ['module:M2'] },
    { slug: 'm-noside', affected: ['css', 'module:M2'] },
  ]);
  assert.deepEqual(staleFlags({ pages, archetype: 'arch', changed: null, sidecars, next }), []);
  assert.deepEqual(staleFlags({ pages, archetype: 'arch', changed: [], sidecars, next }).map((f) => f.slug), ['m-old']);
});
check('staleFlags: a module the canon only gains flags no approved page; a changed one still does', () => {
  const pages = [{ slug: 'arch', status: 'approved' }, { slug: 'sib', status: 'approved' }];
  const prev = { files: {}, modules: { M2: 'x' } };
  assert.deepEqual(staleFlags({ pages, archetype: 'arch', changed: ['module:M6'], next: { files: {} }, prev }), []);
  assert.deepEqual(staleFlags({ pages, archetype: 'arch', changed: ['module:M2', 'module:M6'], next: { files: {} }, prev }), [{ slug: 'sib', affected: ['module:M2'] }]);
});
check('mappedSkeletons: a module no archetype renders comes from the first page that maps it with a content model; none → not returned', () => {
  const mapping = { pages: {
    a: { template: 'x', slots: { s01: { module: 'M2', layout: 'stack', width: 'narrow' } } },
    b: { template: 'x', slots: { s01: { module: 'M6', layout: 'stack', width: 'narrow' } } },
    c: { template: 'x', slots: { s01: { module: 'M6', layout: 'stack', width: 'narrow' } } },
  } };
  const model = { metadata: {}, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Questions' }] }] };
  const { modules } = mappedSkeletons(['M6', 'M9'], { mapping, tokens: {}, modelOf: (s) => (s === 'c' ? model : null) });
  assert.deepEqual([...modules.keys()], ['M6']);
  assert.equal(modules.get('M6').from, 'c');
  assert.match(modules.get('M6').skel, /^<section\b[^>]*data-module="M6"/);
  assert.doesNotMatch(modules.get('M6').skel, /Questions/, 'per-page content emptied');
});

// ---- CLI ----------------------------------------------------------------------------------------
const tmp = mkdtempSync(join(tmpdir(), 'cfr-'));
const run = (args) => { const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: tmp, encoding: 'utf8' }); return { status: r.status, out: r.stdout, err: r.stderr }; };
const write = (rel, data) => { const f = join(tmp, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data); };
const read = (rel) => readFileSync(join(tmp, rel), 'utf8');
const state = (archStatus = 'approved') => ({ flow: 'reskin', designSource: { kind: 'figma', url: 'https://www.figma.com/design/k' }, pages: [
  { slug: 'login', status: archStatus, prototypePath: 'stardust/prototypes/login-proposed.html', history: [{ status: 'approved', at: '2026-01-01T00:00:00Z' }] },
  { slug: 'reg', status: 'approved', prototypePath: 'stardust/prototypes/reg-proposed.html' },
] });

check('--help in an empty cwd: exit 0, nothing written; no slug: exit 2', () => {
  const h = run(['--help']); assert.equal(h.status, 0); assert.match(h.out, /^usage: node canon-from-reskin\.mjs/);
  assert.equal(run([]).status, 2);
  assert.equal(run(['login', '--visual-threshold', 'x']).status, 2); assert.equal(run(['login', '--visual-threshold']).status, 2);
});
write('stardust/state.json', JSON.stringify(state('directed')));
write('stardust/canon-source/design/DESIGN.md', '---\nname: "Donor"\n---\n\n# Donor\n');
write('stardust/canon-source/design/PRODUCT.md', '# Product\n');
write('stardust/reskin/donor-tokens.json', JSON.stringify({ palette: { accent: 'red' }, layout: { sectionPaddingY: '64px' } }));
write('stardust/reskin/mapping.json', JSON.stringify({ chrome: { header: ['s01'] }, pages: { login: { template: 'login', slots: { s01: { module: 'M2', layout: 'media-band', width: 'narrow' } } } } }));
write('stardust/reskin/donor-modules.md', '| # | Module | EDS block | Where seen | Description |\n|---|---|---|---|---|\n| M2 | Login | form (login) | a | d |\n');
write('stardust/prototypes/login-proposed.html', page());
check('refuses an archetype that is not approved (exit 1)', () => {
  const r = run(['login']); assert.equal(r.status, 1); assert.match(r.err, /refused: login is directed/);
});
check('full run: canon files, :root first in canon.css, migration.json canon + modules; re-run refuses without --force', () => {
  write('stardust/state.json', JSON.stringify(state()));
  const r = run(['login']); assert.equal(r.status, 0, r.err);
  assert.match(read('stardust/canon/canon.css'), /^:root \{ --a: red; \}/);
  assert.match(read('stardust/canon/header.html'), /<header class="site-header" data-canon="header">/);
  assert.equal(read('design/DESIGN.md'), read('stardust/canon-source/design/DESIGN.md'), 'design/ is the donor context, byte for byte');
  assert.equal(readlinkSync(join(tmp, 'DESIGN.md')), 'design/DESIGN.md');
  assert.match(read('.hlxignore'), /^design\/\nDESIGN\.md\nPRODUCT\.md\n$/);
  assert.ok(!existsSync(join(tmp, 'DESIGN.json')));
  const d = JSON.parse(read('stardust/migration.json'));
  assert.equal(d.canon.sourceSlug, 'login');
  assert.deepEqual(Object.keys(d.canon.files), ['header', 'footer', 'css']);
  assert.equal(d.modules.find((m) => m.id === 'M2').canonicalRendering.path, 'stardust/canon/modules/M2.html');
  assert.deepEqual(d.modules.find((m) => m.id === 'M2').eds, { block: 'form', variant: 'login' }, 'the EDS block of deploy Step 2, from donor-modules.md');
  const first = d.canon.history.at(-1); assert.equal(first.kind, 'first-approval');
  // captured when playwright and the replica scripts resolve; otherwise a finding, never a failure
  if (first.shot) assert.match(first.shot, /^stardust\/reskin\/approvals\/login\..*\.png$/); else assert.match(r.out, /FINDING visual record skipped/);
  assert.equal(run(['login']).status, 1);
});
check('--force with identical content: files byte-identical, no delta, nothing stale', () => {
  const before = read('stardust/canon/canon.css');
  const r = run(['login', '--force']); assert.equal(r.status, 0, r.err);
  assert.equal(read('stardust/canon/canon.css'), before);
  assert.match(r.out, /canon delta: none; stale flagged: none/);
  assert.ok(!JSON.parse(read('stardust/state.json')).pages.some((p) => p.stale));
});
check('--force after the archetype changed: delta named, approved sibling flagged stale with the reason; archetype not flagged', () => {
  write('stardust/prototypes/login-proposed.html', page('blue'));
  const r = run(['login', '--force']); assert.equal(r.status, 0, r.err);
  assert.match(r.out, /canon delta: css; stale flagged: reg/);
  const s = JSON.parse(read('stardust/state.json'));
  assert.equal(s.pages[1].stale, true); assert.match(s.pages[1].staleReason, /^canon changed at .*; affected: css$/);
  assert.equal(s.pages[0].stale, undefined); assert.equal(s.pages[1].status, 'approved');
  assert.equal(JSON.parse(read('stardust/migration.json')).canon.history.at(-1).kind, 're-approval');
});
check('--force after a sibling maps a module no archetype renders: skeleton rendered from that page\'s content model, nothing newly stale', () => {
  const m = JSON.parse(read('stardust/reskin/mapping.json'));
  m.pages.reg = { template: 'login', slots: { s01: { module: 'M6', layout: 'stack', width: 'narrow' } } };
  write('stardust/reskin/mapping.json', JSON.stringify(m));
  write('stardust/reskin/content-model/reg/content-model.json', JSON.stringify({ metadata: {}, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'FAQ' }] }] }));
  const s = JSON.parse(read('stardust/state.json')); delete s.pages[1].stale; delete s.pages[1].staleReason; write('stardust/state.json', JSON.stringify(s));
  const r = run(['login', '--force']); assert.equal(r.status, 0, r.err);
  assert.match(r.out, /canon delta: module:M6; stale flagged: none/);
  assert.doesNotMatch(r.out, /no canon skeleton/);
  assert.match(read('stardust/canon/modules/M6.html'), /<section\b[^>]*data-module="M6"/);
  assert.equal(JSON.parse(read('stardust/migration.json')).modules.find((x) => x.id === 'M6').canonicalRendering.from, 'reg');
});


check('a re-run keeps the block contracts deploy wrote in design/components/; the donor-owned files are replaced', () => {
  write('design/components/teaser.json', '{"name":"teaser","title":"Teaser"}');
  write('design/tokens/stale.json', '{}');
  write('stardust/canon-source/design/tokens/tokens.json', '{}');
  assert.equal(run(['login', '--force']).status, 0);
  assert.equal(read('design/components/teaser.json'), '{"name":"teaser","title":"Teaser"}');
  assert.ok(!existsSync(join(tmp, 'design/tokens/stale.json')), 'the donor-owned tokens/ is replaced');
});

// ---- siblings → directed (flow reskin) -----------------------------------------------------------
const P = (slug, type, status, extra = {}) => ({ slug, type, status, history: [{ status, at: 'T0' }], ...extra });
check('siblingsToDirect: extracted pages of an approved type advance; other types, stale, prototyped and later are not', () => {
  const pages = [P('arch', 'article', 'approved'), P('a1', 'article', 'extracted'), P('a2', 'article', 'extracted', { source: 'figma' }),
    P('a3', 'article', 'directed'), P('a4', 'article', 'migrated'), P('a5', 'article', 'extracted', { stale: true, staleReason: 'flow-switch' }),
    P('a6', 'article', 'prototyped'), P('l1', 'listing', 'extracted'), P('u1', null, 'extracted'), P('m0', 'form', 'migrated'), P('f1', 'form', 'extracted')];
  const r = siblingsToDirect(pages);
  assert.deepEqual(r.advance, [{ slug: 'a1', type: 'article' }, { slug: 'a2', type: 'article' }, { slug: 'f1', type: 'form' }]);
  assert.deepEqual(r.left.map((x) => x.slug), ['a5', 'a6']);
  assert.match(r.left[0].why, /^stale \(flow-switch\)/); assert.match(r.left[1].why, /migrate render --all skips it/);
  assert.deepEqual(siblingsToDirect([P('l1', 'listing', 'extracted')]), { advance: [], left: [] }, 'no approved archetype: nothing');
});
const sibTmp = mkdtempSync(join(tmpdir(), 'cfr-sib-'));
const sibRun = (cwd, args) => { const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' }); return { status: r.status, out: r.stdout, err: r.stderr }; };
const sibProject = (dir, flow) => {
  const w = (rel, data) => { const f = join(dir, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data); };
  w('stardust/state.json', JSON.stringify({ _provenance: { writtenBy: 'stardust:extract' }, flow, pages: [
    P('login', 'form', 'approved', { prototypePath: 'stardust/reskin/pages/login.html' }), P('contact', 'form', 'extracted'), P('apply', 'form', 'extracted', { source: 'figma' }),
    P('news', 'article', 'extracted'), P('old', 'form', 'extracted', { stale: true, staleReason: 'flow-switch' })] }, null, 2));
  w('stardust/canon-source/design/DESIGN.md', '---\nname: "Donor"\n---\n');
  w('stardust/reskin/donor-tokens.json', JSON.stringify({ palette: { accent: 'red' }, layout: { sectionPaddingY: '64px' } }));
  w('stardust/reskin/mapping.json', JSON.stringify({ pages: { login: { template: 'login', slots: { s01: { module: 'M2', layout: 'media-band' } } } } }));
  w('stardust/reskin/pages/login.html', page());
};
check('bridge under flow reskin: approved type\'s extracted siblings → directed via state.mjs; others untouched; idempotent', () => {
  sibProject(sibTmp, 'reskin');
  const r = sibRun(sibTmp, ['login']); assert.equal(r.status, 0, r.err);
  assert.match(r.out, /siblings → directed: contact, apply \(form\)/);
  assert.match(r.out, /sibling old \(form\) not advanced: stale \(flow-switch\)/);
  const s = JSON.parse(readFileSync(join(sibTmp, 'stardust', 'state.json'), 'utf8'));
  const by = Object.fromEntries(s.pages.map((p) => [p.slug, p]));
  assert.equal(by.contact.status, 'directed'); assert.equal(by.apply.status, 'directed');
  assert.deepEqual(by.contact.history.at(-1).status, 'directed');
  assert.equal(by.news.status, 'extracted'); assert.equal(by.old.status, 'extracted'); assert.equal(by.login.status, 'approved');
  assert.equal(s._provenance.writtenBy, 'stardust:reskin');
  const again = sibRun(sibTmp, ['login', '--force']); assert.equal(again.status, 0, again.err);
  assert.match(again.out, /siblings → directed: none \(already directed or later\)/);
  assert.equal(JSON.parse(readFileSync(join(sibTmp, 'stardust', 'state.json'), 'utf8')).pages.find((p) => p.slug === 'contact').history.length, 2);
});
check('bridge outside flow reskin: siblings not advanced, said so', () => {
  const d = mkdtempSync(join(tmpdir(), 'cfr-sib-')); sibProject(d, 'redesign');
  const before = readFileSync(join(d, 'stardust', 'state.json'), 'utf8');
  const r = sibRun(d, ['login']); assert.equal(r.status, 0, r.err);
  assert.match(r.out, /siblings: not advanced — state\.json flow is "redesign", not reskin/);
  assert.equal(readFileSync(join(d, 'stardust', 'state.json'), 'utf8'), before);
});

check('capped reskin handoff survives bridge and migrate into rollout as a subset', () => {
  const d = mkdtempSync(join(tmpdir(), 'cfr-capped-'));
  try {
    sibProject(d, 'reskin');
    const statePath = join(d, 'stardust/state.json');
    const s = JSON.parse(readFileSync(statePath, 'utf8'));
    s.site = { originUrl: 'https://example.test', totalDiscovered: 400, pageCap: 100 };
    s.pages = s.pages.filter((p) => ['login', 'contact'].includes(p.slug));
    for (const p of s.pages) {
      p.url = `https://example.test/${p.slug}/`;
      if (p.slug === 'contact') p.representative = 'login';
    }
    writeFileSync(statePath, JSON.stringify(s));
    writeFileSync(join(d, 'stardust/reskin/pages/login.html'), page().replace('<head>', '<head><title>Login</title>'));

    const bridge = sibRun(d, ['login']);
    assert.equal(bridge.status, 0, bridge.err);
    const bridged = JSON.parse(readFileSync(statePath, 'utf8'));
    assert.deepEqual(bridged.site, s.site);
    assert.equal(bridged.pages.find((p) => p.slug === 'contact').status, 'directed');

    const skills = join(dirname(SCRIPT), '..', '..');
    const migrate = spawnSync(process.execPath, [join(skills, 'migrate/scripts/migrate.mjs'), 'render', 'login'], { cwd: d, encoding: 'utf8' });
    assert.equal(migrate.status, 0, migrate.stderr);
    assert.deepEqual(JSON.parse(readFileSync(statePath, 'utf8')).site, s.site);
    const inventory = spawnSync(process.execPath, [join(skills, 'rollout/scripts/inventory.mjs'), '--migrated', 'stardust/migrated', '--out', 'stardust/rollout', '--state', 'stardust/state.json'], { cwd: d, encoding: 'utf8' });
    assert.equal(inventory.status, 0, inventory.stderr);
    const rollout = JSON.parse(readFileSync(join(d, 'stardust/rollout/rollout.json'), 'utf8'));
    assert.deepEqual(rollout.scope, { pages: 2, discovered: 400, capped: true, pageCap: 100 });
    assert.match(inventory.stdout, /Scope\s+2 of 400 discovered pages in scope — a SUBSET: the other 398 are not delivered/);
    const pages = JSON.parse(readFileSync(join(d, 'stardust/rollout/coverage/pages.json'), 'utf8')).pages;
    assert.equal(pages.find((p) => p.slug === 'contact').delivery.status, 'content-pending');

    const updated = JSON.parse(readFileSync(statePath, 'utf8'));
    updated.site.totalDiscovered = 3;
    updated.site.pageCap = 2;
    writeFileSync(statePath, JSON.stringify(updated));
    const closeCap = spawnSync(process.execPath, [join(skills, 'rollout/scripts/inventory.mjs'), '--migrated', 'stardust/migrated', '--out', 'stardust/rollout', '--state', 'stardust/state.json'], { cwd: d, encoding: 'utf8' });
    assert.equal(closeCap.status, 0, closeCap.stderr);
    const closeScope = JSON.parse(readFileSync(join(d, 'stardust/rollout/rollout.json'), 'utf8')).scope;
    assert.deepEqual(closeScope, { pages: 2, discovered: 3, capped: true, pageCap: 2 });
    assert.match(closeCap.stdout, /2 of 3 discovered pages in scope — a SUBSET: the other 1 are not delivered/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
