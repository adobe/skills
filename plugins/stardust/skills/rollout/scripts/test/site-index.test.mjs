#!/usr/bin/env node
// skills/rollout/scripts/test/site-index.test.mjs — the delivered-site index and site guide (site-index.mjs): blocks per page are read from
// the delivered content, not the coverage plan; undocumented variants are the ones the block header does not name;
// open items, deliberate differences and repo dependencies come from the run's records; the AGENTS.md block is
// upserted between its markers without touching other lines; every input is optional; --dry-run and --help write
// nothing. Run: node plugins/stardust/skills/rollout/scripts/test/site-index.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blockDoc, blocksIn, bulletsUnder, collect, contentPath, designContext, indexJSON, pagesUsing, prompts, renderReadmeBlock, registerEntries, renderReadme, tableUnder, upsertBlock } from '../site-index.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site-index.mjs');
let failed = 0;
const tests = [];
const check = (name, fn) => tests.push([name, fn]);

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'site-index-'));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return root;
}

const CARDS_JS = `/**
 * cards — the source's card grid (div.cards) with an optional tab.
 *
 * @variants block: blue-tab | gray
 *   | flush-top (no top padding)
 */
export default function decorate() {}
`;
const FULL = {
  'blocks/cards/cards.js': CARDS_JS,
  'blocks/hero/hero.js': '/**\n * hero — the big banner.\n */\n',
  'blocks/header/header.js': '',
  'content/index.html': '<main><div><div class="hero"><div></div></div><div class="cards blue-tab sky-tab"></div></div></main>',
  'content/about.html': '<main><div><div class="cards gray"></div><div class="section-metadata"></div></div></main>',
  'content/nav.html': '<div><p>nav</p></div>',
  'stardust/state.json': { flow: 'replica', site: { originUrl: 'https://www.example.com', redirects: [{ from: '/old', to: '/' }], sourceMissing: [{ url: 'https://www.example.com/gone' }], appRoutes: [] } },
  'stardust/rollout/rollout.json': { site: { liveHost: 'main--site--org.aem.live' } },
  'stardust/rollout/coverage/pages.json': { pages: [
    { slug: 'home', path: '/', templateId: 'home', blocks: ['hero', 'cards', 'event-calendar'], delivery: { status: 'verified' }, source: { sourceUrl: 'https://www.example.com/' } },
    { slug: 'about', path: '/About', templateId: 'home', blocks: ['hero'],
      delivery: { status: 'verified' } },
    { slug: 'later', path: '/Later', templateId: 'home', blocks: [],
      delivery: { status: 'pending' } },
  ] },
  'stardust/rollout/report.md': '# Report\n\n## Owner actions\n- Wire the form endpoint.\n- Fonts licensing (register R-01).\n\n## Other\n- not an action\n',
  'stardust/dynamic-features.md': '# Dynamic\n\n## Features\n| # | id | feature | status | disposition | decision / owner |\n|---|---|---|---|---|---|\n| 1 | f1 | lead form | `interim` | rebuild-native | OWNER: endpoint |\n| 2 | f2 | lead form 2 | interim | rebuild-native | OWNER: endpoint |\n| 3 | x | sign-in | interim | decided-out | OWNER: stays on source |\n| 4 | m | menu | done | rebuild-native | none |\n',
  'stardust/replica/inconsistency-register.md': '# Register\n\n## R-01 — Fonts self-hosted\n\n- **Status:** deferred\n\n## R-02 — Tighter grid\n\n- **Status:** applied\n',
  'stardust/replica/accepted.json': { accepted: [{ kind: 'MISSING CTA', text: 'Buy', root: 'header', reason: 'A/B test on the source' }] },
  'stardust/direction.md': '# Direction\n\n## Link-audit decision — out-of-scope links point at the source\n',
  'stardust/redirects.tsv': '# source\tdestination\n/old\t/\n',
  'stardust/learnings.md': '### x\n- status: pending\n### y\n- status: folded\n',
  'package.json': { scripts: { lint: 'eslint .', 'lint:breakpoints': 'node stardust/scripts/replica/breakpoint-lint.mjs' } },
  '.hlxignore': '*.md\nstardust/\n',
  'fonts/LICENSING.md': '# Fonts\n',
};

check('contentPath: leaves, the root and folder indexes', () => {
  assert.equal(contentPath('index.html'), '/');
  assert.equal(contentPath('about.html'), '/about');
  assert.equal(contentPath(join('a', 'index.html')), '/a/');
  assert.equal(contentPath(join('a', 'b.html')), '/a/b');
});

check('a mixed-case content filename keeps its spelling, not its URL case', () => {
  const root = project({
    'content/News/Story.html': '<h1>Story</h1>',
    'stardust/rollout/coverage/pages.json': { pages: [{ slug: 'Story', path: '/news/story' }] },
  });
  try {
    const { pages, undelivered } = collect(root);
    assert.deepEqual(undelivered, []);
    assert.equal(pages[0].file, 'content/News/Story.html');
    assert.equal(pages[0].path, '/news/story');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('blocksIn: only known block names, in order, with their variants', () => {
  const got = blocksIn('<div class="cards blue-tab  gray"></div><div class="section-metadata"></div><div class="hero"></div>', new Set(['cards', 'hero']));
  assert.deepEqual(got, [{ name: 'cards', variants: ['blue-tab', 'gray'] }, { name: 'hero', variants: [] }]);
});

check('blockDoc: summary is the first sentence without parentheticals; @variants continuation lines count', () => {
  const d = blockDoc(CARDS_JS);
  assert.equal(d.summary, 'the source\'s card grid with an optional tab');
  assert.equal(d.tagged, true);
  assert.deepEqual([...d.documented].sort(), ['blue-tab', 'flush-top', 'gray']);
  assert.equal(blockDoc('export default 1;').tagged, false);
});

check('tableUnder / bulletsUnder / registerEntries parse the record formats', () => {
  assert.equal(tableUnder(FULL['stardust/dynamic-features.md'], 'Features').length, 4);
  assert.equal(tableUnder(FULL['stardust/dynamic-features.md'], 'Features')[0]['decision / owner'], 'OWNER: endpoint');
  assert.deepEqual(bulletsUnder(FULL['stardust/rollout/report.md'], 'Owner actions'), ['Wire the form endpoint.', 'Fonts licensing (register R-01).']);
  assert.deepEqual(registerEntries(FULL['stardust/replica/inconsistency-register.md']).map((r) => `${r.id}:${r.status}`), ['R-01:deferred', 'R-02:applied']);
});

check('collect: blocks per page come from content, not the coverage plan; undelivered and other documents are kept apart', () => {
  const root = project(FULL);
  try {
    const m = collect(root);
    const home = m.pages.find((p) => p.path === '/');
    assert.equal(m.pages.find((p) => p.slug === 'about')?.path, '/about');
    const file = 'stardust/rollout/coverage/pages.json';
    assert.equal(readFileSync(join(root, file), 'utf8'), JSON.stringify(FULL[file]));
    assert.deepEqual(home.blocks.map((b) => b.name), ['hero', 'cards']); // not the plan's event-calendar
    assert.equal(home.source, 'https://www.example.com/');
    assert.equal(home.slug, 'home');
    assert.deepEqual([...m.blocks.cards.pages].sort(), ['/', '/about']);
    assert.deepEqual(m.blocks.cards.undocumented, ['sky-tab']);
    assert.deepEqual(m.undelivered, [{ path: '/later', status: 'pending' }]);
    assert.deepEqual(m.other.map((o) => `${o.path}:${o.kind}`), ['/nav:chrome']);
    assert.deepEqual(m.ownerFeatures.map((f) => f.feature), ['lead form', 'lead form 2']); // decided-out is a difference, not open
    assert.deepEqual(m.decidedOut.map((f) => f.feature), ['sign-in']);
    assert.equal(m.redirectRows, 1); // the comment header is not a row
    assert.equal(m.learningsPending, 1);
    assert.deepEqual(m.npmDeps.map((d) => d.script), ['lint:breakpoints']);
    assert.equal(m.hlxIgnoresStardust, true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('renderReadme: open items, deliberate differences, blocks and dependencies; deferred register entries only once', () => {
  const root = project(FULL);
  try {
    const md = renderReadme(collect(root), { generatedAt: '2026-01-02T00:00:00Z' });
    assert.match(md, /^# Site guide — www\.example\.com → main--site--org\.aem\.live/);
    assert.match(md, /## Open before go-live\n\n- Wire the form endpoint\.\n- Fonts licensing \(register R-01\)\.\n/);
    assert.doesNotMatch(md, /R-01 — Fonts self-hosted \(deferred/); // already named by the owner actions
    assert.match(md, /\| lead form; lead form 2 \| interim \| OWNER: endpoint \|/); // grouped by decision
    assert.match(md, /\*\*R-02\*\* Tighter grid — applied/);
    assert.match(md, /\*\*Accepted:\*\* MISSING CTA "Buy" \(header\) — A\/B test on the source/);
    assert.match(md, /\*\*Not rebuilt:\*\* sign-in/);
    assert.match(md, /\*\*Decision:\*\* Link-audit decision/);
    assert.match(md, /\| cards \| the source's card grid with an optional tab \| 2 \| [^|]*\bsky-tab\*[^|]* \|/);
    assert.doesNotMatch(md, /blue-tab\*|gray\*/);
    assert.match(md, /- \*\*Blocks:\*\* 3 in `blocks\/`\. \*\*Redirects:\*\* 1 row in/);
    assert.match(md, /check the code and `content\/` too/);
    assert.match(md, /`npm run lint:breakpoints` runs/);
    assert.match(md, /\*\*In the plan but not in `content\/`:\*\* \/later \(pending\)/);
    assert.doesNotMatch(md, /spec\/knowledge/); // where-to-look rows only for records that exist
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('renderReadme: a project with only content and blocks still renders, and flags stardust/ missing from .hlxignore', () => {
  const root = project({ 'blocks/hero/hero.js': '', 'content/index.html': '<div class="hero"></div>', 'stardust/state.json': {} });
  try {
    const md = renderReadme(collect(root));
    assert.match(md, /1 page in `content\/`/);
    assert.match(md, /\*\*`stardust\/` is not in `\.hlxignore`\*\*/);
    assert.doesNotMatch(md, /## Open before go-live/);
    assert.doesNotMatch(md, /## Deliberate differences/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('indexJSON: only the delivered block index and the repo ties — nothing another record already holds', () => {
  const root = project(FULL);
  try {
    const j = indexJSON(collect(root), '2026-01-02T00:00:00Z');
    assert.deepEqual(Object.keys(j), ['_provenance', 'pages', 'other', 'blocks', 'repo']);
    assert.deepEqual(Object.keys(j.pages[0]).sort(), ['blocks', 'file', 'path', 'slug']);
    assert.deepEqual(j.other, [{ path: '/nav', slug: null, file: 'content/nav.html', kind: 'chrome', blocks: [] }]);
    assert.deepEqual(Object.keys(j.blocks.cards).sort(), ['contract', 'debt', 'debtOffRegister', 'documented', 'pages', 'undocumented', 'variants']);
    assert.equal(j.blocks.cards.contract, null); // no design/: the header comment decides
    assert.deepEqual(j.blocks.cards.variants, { 'blue-tab': 1, 'sky-tab': 1, gray: 1 });
    assert.deepEqual(j.repo.npmDeps.map((d) => d.script), ['lint:breakpoints']);
    assert.equal(j._provenance.writtenAt, '2026-01-02T00:00:00Z');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('pagesUsing: any of the named blocks, in content order', () => {
  const root = project(FULL);
  try {
    const m = collect(root);
    assert.deepEqual(pagesUsing(m, ['hero']).map((p) => p.path), ['/']);
    assert.deepEqual(pagesUsing(m, ['cards']).map((p) => p.path).sort(), ['/', '/about']);
    assert.deepEqual(pagesUsing(m, ['header']), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('the index uses only project block paths from failed captures', () => {
  const paths = ['/blocks/banner/banner.css', '/blocks/header/header.css',
    '/blocks/footer/footer.css', '/widgets/hero/hero.css', '/blocks/hero/../hero.css'];
  const root = project({ ...FULL,
    'blocks/banner/banner.js': '',
    'stardust/replica/gates/all-360/about/eds.json': { error: 'failed', cssPaths: paths },
    'stardust/replica/gates/all-1440/home/eds.json': { error: 'failed', cssPaths: [null, 1] },
  });
  try {
    const index = collect(root);
    assert.deepEqual(pagesUsing(index, ['banner']).map((p) => p.slug), ['about']);
    assert.deepEqual(pagesUsing(index, ['hero']).map((p) => p.slug), ['home']);
    assert.deepEqual(pagesUsing(index, ['header', 'footer']), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('the index keeps block dependencies from another published host', () => {
  const banner = { css: { '/blocks/banner/banner.css': 'a'.repeat(64) } };
  const root = project({ ...FULL,
    'blocks/banner/banner.js': '',
    'stardust/replica/gates/all-1440/home/eds.json': { css: {} },
    'stardust/replica/gates/all-1440/home/other-hosts.json': {
      'https://main--site--org.aem.live': banner,
    },
  });
  try {
    assert.deepEqual(pagesUsing(collect(root), ['banner']).map((p) => p.slug), ['home']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('page selection includes link-generated and observed blocks, not other links', () => {
  const root = project({ ...FULL,
    'content/index.html': '<p><a href="https://player.vimeo.com/video/123">Clip</a></p>'
      + '<p><a href="/widgets/a/b.html">Search</a></p>',
    'content/about.html': '<p>Also watch <a href="https://youtu.be/other">this</a></p>',
    'blocks/widget/widget.js': '', 'blocks/embed/embed.js': '', 'blocks/banner/banner.js': '',
    'stardust/replica/gates/all-360/about/eds.json': {
      css: { '/blocks/banner/banner.css': 'a'.repeat(64) },
    },
  });
  try {
    const model = collect(root);
    const slugs = (name) => pagesUsing(model, [name]).map((p) => p.slug);
    assert.deepEqual(slugs('embed'), ['home']);
    assert.deepEqual(slugs('widget'), ['home']);
    assert.deepEqual(slugs('banner'), ['about']);
    assert.deepEqual(slugs('cards'), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('CLI --pages-using: paths, or gate-all --only slugs; unknown block exits 2; writes nothing', () => {
  const root = project(FULL);
  try {
    const paths = spawnSync(process.execPath, [SCRIPT, '--root', root, '--pages-using', 'cards'], { encoding: 'utf8' });
    assert.equal(paths.status, 0, paths.stderr);
    assert.deepEqual(paths.stdout.trim().split('\n').sort(), ['/', '/about']);
    const slugs = spawnSync(process.execPath, [SCRIPT, '--root', root, '--pages-using', 'hero,cards', '--slugs'], { encoding: 'utf8' });
    assert.deepEqual(slugs.stdout.trim().split(',').sort(), ['about', 'home']);
    const bad = spawnSync(process.execPath, [SCRIPT, '--root', root, '--pages-using', 'nope'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /not in blocks\/: nope/);
    assert.equal(existsSync(join(root, 'stardust', 'site-index.json')), false);
    assert.equal(existsSync(join(root, 'AGENTS.md')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

const DESIGNED = {
  ...FULL,
  'design/DESIGN.md': '---\nname: x\n---\n',
  'design/context.json': { schemaVersion: 1, pageTypes: [{ name: 'home', title: 'Home page', components: ['hero', 'cards'] }] },
  'design/components/cards.json': { name: 'cards', looks: [{ name: 'default' }, { name: 'gray', class: 'gray' }] },
  'styles/tokens.css': ':root{}',
  'stardust/replica/design-debt.json': { looks: [{ block: 'cards', class: 'blue-tab', pages: ['/about'], reason: 'source one-off' }] },
};

check('designContext: contracts with their declared look classes, page types, the debt register; absent without design/', () => {
  const root = project(DESIGNED);
  try {
    const d = designContext(root);
    assert.equal(d.present, true);
    assert.deepEqual([...d.contracts.cards.declared], ['gray']);
    assert.deepEqual(d.pageTypes, [{ name: 'home', title: 'Home page', components: ['hero', 'cards'] }]);
    assert.equal(d.debt.length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
  const bare = project(FULL);
  try { assert.equal(designContext(bare).present, false); } finally { rmSync(bare, { recursive: true, force: true }); }
});

check('collect with design/: declared, debt and undeclared looks; debt on an unlisted page; blocks without a contract', () => {
  const root = project(DESIGNED);
  try {
    const m = collect(root);
    const c = m.blocks.cards;
    assert.equal(c.contract, true);
    assert.equal(m.blocks.hero.contract, false);
    assert.deepEqual(c.debt, ['blue-tab']);
    assert.deepEqual(c.undocumented, ['sky-tab']); // gray is declared; blue-tab is debt, not drift
    assert.deepEqual(c.debtOffRegister, [{ class: 'blue-tab', pages: ['/'] }]); // registered for /about only
    assert.deepEqual(m.design.withoutContract.sort(), ['header', 'hero']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('renderReadme with design/: contract wording, † and * marks, off-register debt, Building something new, page types', () => {
  const root = project(DESIGNED);
  try {
    const md = renderReadme(collect(root), { generatedAt: '2026-01-02T00:00:00Z' });
    assert.match(md, /contract is `design\/components\/<name>\.json`/);
    assert.match(md, /\| cards \| [^|]+ \| 2 \| [^|]*\bblue-tab†[^|]*\bsky-tab\*[^|]* \|/);
    assert.doesNotMatch(md, /gray[*†]/);
    assert.match(md, /No contract in `design\/components\/`: header, hero\./);
    assert.match(md, /\*\*Debt looks on pages the register does not list\*\*[^\n]*`cards\.blue-tab` on \//);
    assert.match(md, /## Building something new\n/);
    assert.match(md, /used through `styles\/tokens\.css`/);
    assert.match(md, /design-validate\.mjs design --drift --content content/);
    assert.match(md, /\| home \| Home page \| hero, cards \|/);
    assert.match(md, /\| How to build a new page or block \| `design\/`, § Building something new above \|/);
    assert.match(md, /\| migration debt \|/);
    const bare = project(FULL);
    try { assert.doesNotMatch(renderReadme(collect(bare)), /Building something new/); } finally { rmSync(bare, { recursive: true, force: true }); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('AGENTS.md block names design/ and the debt register only when the project has a design context', () => {
  const root = project(DESIGNED);
  try {
    spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
    assert.match(readFileSync(join(root, 'AGENTS.md'), 'utf8'), /start from `design\/`[^\n]*design-debt\.json/);
  } finally { rmSync(root, { recursive: true, force: true }); }
  const bare = project(FULL);
  try {
    spawnSync(process.execPath, [SCRIPT, '--root', bare], { encoding: 'utf8' });
    assert.doesNotMatch(readFileSync(join(bare, 'AGENTS.md'), 'utf8'), /design\//);
  } finally { rmSync(bare, { recursive: true, force: true }); }
});

check('prompts: only what the project can answer; design prompts only with design/', () => {
  const root = project(FULL);
  try {
    const ask = prompts(collect(root));
    assert.equal(ask[0], 'What is left before we can go live?');
    assert.match(ask[1], /`cards` block/); // the most-used block
    assert.ok(ask.some((q) => /deliberately differ from www\.example\.com/.test(q)));
    assert.ok(!ask.some((q) => /design\//.test(q)));
    assert.ok(!ask.some((q) => /</.test(q))); // no raw angle brackets: GitHub would read them as HTML
  } finally { rmSync(root, { recursive: true, force: true }); }
  const designed = project(DESIGNED);
  try { assert.match(prompts(collect(designed))[2], /Build a new `home` page from `design\/`/); } finally { rmSync(designed, { recursive: true, force: true }); }
  const bare = project({ 'blocks/hero/hero.js': '', 'content/index.html': '<div class="hero"></div>', 'stardust/state.json': {} });
  try { assert.deepEqual(prompts(collect(bare)), ['Which pages use the `hero` block, and what do I re-check if I change it?']); } finally { rmSync(bare, { recursive: true, force: true }); }
});

check('root README.md: block at the top with the first three prompts; idempotent; the rest of the file kept; --no-readme skips it', () => {
  const root = project({ ...FULL, 'README.md': '# Your Project\n\nBoilerplate.\n' });
  try {
    const block = renderReadmeBlock(collect(root));
    assert.match(block, /^> \*\*This site was migrated with stardust\*\* from www\.example\.com \(same design, new platform\)\./);
    assert.equal((block.match(/^> - "/gm) || []).length, 3);
    assert.match(block, /\[`stardust\/README\.md`\]\(stardust\/README\.md\)/);
    spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
    spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    assert.match(readme, /^<!-- >>> stardust[^\n]*-->\n> \*\*This site was migrated/);
    assert.match(readme, /<!-- <<< stardust -->\n\n# Your Project\n\nBoilerplate\.\n$/);
    assert.equal(readme.match(/>>> stardust/g).length, 1);
    assert.match(readFileSync(join(root, 'stardust', 'README.md'), 'utf8'), /## Ask your agent\n\nOpen this repository with a coding agent/);
  } finally { rmSync(root, { recursive: true, force: true }); }
  const skip = project({ ...FULL, 'README.md': '# Mine\n' });
  try {
    spawnSync(process.execPath, [SCRIPT, '--root', skip, '--no-readme'], { encoding: 'utf8' });
    assert.equal(readFileSync(join(skip, 'README.md'), 'utf8'), '# Mine\n');
  } finally { rmSync(skip, { recursive: true, force: true }); }
});

check('upsertBlock top: prepends once, then replaces in place', () => {
  const once = upsertBlock('# T\n', 'v1', { top: true });
  assert.match(once, /^<!-- >>> stardust[^\n]*-->\nv1\n<!-- <<< stardust -->\n\n# T\n$/);
  assert.equal(upsertBlock(once, 'v2', { top: true }), once.replace('v1', 'v2'));
});

check('upsertBlock: appends once, replaces in place, never touches lines outside the markers', () => {
  const once = upsertBlock('# AGENTS.md\n\nKeep me.\n', 'v1');
  assert.match(once, /^# AGENTS\.md\n\nKeep me\.\n\n<!-- >>> stardust[^\n]*-->\nv1\n<!-- <<< stardust -->\n$/);
  const twice = upsertBlock(`${once}\nAfter.\n`, 'v2');
  assert.equal(twice.match(/>>> stardust/g).length, 1);
  assert.match(twice, /Keep me\.[\s\S]*v2[\s\S]*After\./);
  assert.doesNotMatch(twice, /v1/);
  assert.match(upsertBlock(null, 'x'), /^<!-- >>> stardust/);
});

check('CLI: writes README, site-index.json and the AGENTS.md block; CLAUDE.md only when it does not pull AGENTS.md in', () => {
  const root = project({ ...FULL, 'AGENTS.md': '# AGENTS.md\n\nBoilerplate.\n', 'CLAUDE.md': 'See @AGENTS.md' });
  try {
    const r = spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(root, 'stardust', 'README.md'), 'utf8'), /## Blocks as delivered/);
    const json = JSON.parse(readFileSync(join(root, 'stardust', 'site-index.json'), 'utf8'));
    assert.equal(json.pages.length, 2);
    const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8');
    assert.match(agents, /^# AGENTS\.md\n\nBoilerplate\.\n\n<!-- >>> stardust/);
    assert.match(agents, /read `stardust\/README\.md`/);
    assert.equal(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), 'See @AGENTS.md');
    spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
    assert.equal(readFileSync(join(root, 'AGENTS.md'), 'utf8').match(/>>> stardust/g).length, 1); // idempotent
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('CLI: --dry-run prints and writes nothing; --no-agents leaves AGENTS.md alone; no stardust/ exits 2', () => {
  const root = project(FULL);
  try {
    const dry = spawnSync(process.execPath, [SCRIPT, '--root', root, '--dry-run'], { encoding: 'utf8' });
    assert.equal(dry.status, 0);
    assert.match(dry.stdout, /^# Site guide/);
    assert.equal(existsSync(join(root, 'stardust', 'README.md')), false);
    spawnSync(process.execPath, [SCRIPT, '--root', root, '--no-agents'], { encoding: 'utf8' });
    assert.equal(existsSync(join(root, 'AGENTS.md')), false);
    const empty = mkdtempSync(join(tmpdir(), 'site-index-empty-'));
    assert.equal(spawnSync(process.execPath, [SCRIPT, '--root', empty], { encoding: 'utf8' }).status, 2);
    rmSync(empty, { recursive: true, force: true });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

check('CLI: --help prints the usage and writes nothing', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'site-index-help-'));
  try {
    const r = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.match(r.stdout, /Usage: node stardust\/scripts\/rollout\/site-index\.mjs/);
    assert.deepEqual(readdirSync(cwd), []);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

for (const [name, fn] of tests) {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed += 1; console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`); }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
