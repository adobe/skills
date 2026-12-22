#!/usr/bin/env node
// skills/replica/scripts/test/extend-pass.test.mjs: extend-pass.mjs across runs, that is what one run leaves for the
// next. A first run whose C-final applied one foundation request (and never froze again), then pass x1, then pass x2,
// in a real git project. The opening accepts a manifest that is only older than the delivery, and stops on an edit
// made after it. `close` commits the guard's removal, so the next opening and a clone of the last checkpoint are
// clean. Also the resume rules, the refusals, a shallow checkout, and the project-copy layout. Needs git.
// Run: node plugins/stardust/skills/replica/scripts/test/extend-pass.test.mjs   (about 10 s)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILLS = join(HERE, '..', '..', '..');
const SCRIPT = join(HERE, '..', 'extend-pass.mjs');
const FREEZE = join(HERE, '..', 'foundation-freeze.mjs');
const ROSTER = join(HERE, '..', 'extend-roster.mjs');
const MANIFEST = 'stardust/rollout/foundation-freeze.json';
const LEDGER = 'stardust/status.jsonl';
const root = realpathSync(mkdtempSync(join(tmpdir(), 'extend-pass-test-')));
// the machine's git configuration (identity, hooks, signing) never reaches a test repository
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };

let failed = 0; let checks = 0;
const check = async (name, fn) => { checks += 1; try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const sh = (cwd, cmd, ...args) => { const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: ENV }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const git = (cwd, ...args) => { const r = sh(cwd, 'git', ...args); assert.equal(r.code, 0, `git ${args.join(' ')}: ${r.err}`); return r.out; };
const node = (cwd, script, ...args) => sh(cwd, process.execPath, script, ...args);
const pass = (cwd, ...args) => node(cwd, SCRIPT, ...args);
const w = (cwd, rel, text) => { mkdirSync(dirname(join(cwd, rel)), { recursive: true }); writeFileSync(join(cwd, rel), text); };
const rd = (cwd, rel) => readFileSync(join(cwd, rel), 'utf8');
const has = (cwd, rel) => existsSync(join(cwd, rel));
const commit = (cwd, msg) => { git(cwd, 'add', '-A'); git(cwd, 'commit', '-q', '-m', msg); };
const status = (cwd, ...paths) => git(cwd, 'status', '--porcelain', '--', ...(paths.length ? paths : ['.'])).trim();
let clock = 0;
const line = (cwd, o) => { clock += 1; appendFileSync(join(cwd, LEDGER), `${JSON.stringify({ ts: new Date(Date.UTC(2026, 0, 1, 0, 0, clock)).toISOString(), skill: 'stardust:replica', ...o })}\n`); };
const ledger = (cwd) => rd(cwd, LEDGER).trim().split('\n').map((l) => JSON.parse(l));
const lastReplica = (cwd) => ledger(cwd).filter((l) => l.skill === 'stardust:replica').at(-1);
const foundationCheck = (cwd) => node(cwd, FREEZE, 'check').code;

// A delivered first run. Its C-final applies one queued foundation request after the C0 freeze. `refreeze: false` is
// the first-run contract before this change: the manifest is left older than the delivery. `true` is the contract now.
function delivered(name, { refreeze = false } = {}) {
  const p = join(root, name); mkdirSync(p);
  git(p, 'init', '-q');
  w(p, 'styles/styles.css', 'body { color: black }\n.dead { color: red }\n'); w(p, 'head.html', '<meta charset="utf-8">\n'); w(p, 'blocks/header/header.js', '// header\n');
  w(p, 'content/index.html', '<main>home</main>\n'); w(p, 'PRODUCT.md', '# product\n'); w(p, 'stardust/current/DESIGN.json', '{}\n');
  line(p, { phase: 'handoff', event: 'start' });
  assert.equal(node(p, FREEZE, 'freeze', '--paths', 'styles,head.html,blocks/header').code, 0);
  commit(p, 'replica phase 5 C-deliver unit foundation: frozen');
  w(p, 'stardust/rollout/foundation-requests.md', '- cluster-a | drop the dead rule | evidence | all templates\n');
  w(p, 'styles/styles.css', 'body { color: black }\n');   // C-final applies the request
  if (refreeze) assert.equal(node(p, FREEZE, 'freeze', '--from', MANIFEST).code, 0);
  line(p, { phase: 'handoff', event: 'end', detail: '1 page delivered' });
  commit(p, 'replica phase 5 handoff: 1 page delivered');
  return p;
}
// One delivery unit of a pass, with the real roster script: a page, its record, the guard, the checkpoint commit.
function deliver(p, track, page) {
  const X = `stardust/replica/extend/${track}`;
  w(p, `${X}/urls.txt`, `https://src.test/${page}/\n`); w(p, `${X}/reserved.paths`, '/\n');
  line(p, { phase: 'handoff', event: 'start', track });
  w(p, `content/${page}/index.html`, `<main>${page}</main>\n`);
  assert.equal(node(p, ROSTER, 'output', '--pass', X, '--unit', `c-${page}`, '--files', `${page}/index.html`).code, 0);
  const pub = node(p, ROSTER, 'publish', '--pass', X); assert.equal(pub.code, 0, pub.err);
  commit(p, `replica ${track} C-deliver unit c-${page}: 1 page live`);
  line(p, { phase: 'handoff', event: 'end', track });
}

await check('--help prints the usage and touches nothing; a missing or unknown command, both request flags, a count that is no positive integer and an unknown flag exit 2', () => {
  const dir = join(root, 'empty'); mkdirSync(dir);
  const h = pass(dir, '--help');
  assert.equal(h.code, 0, h.err); assert.match(h.out, /extend-pass\.mjs/); assert.match(h.out, /open/); assert.match(h.out, /close/);
  assert.deepEqual(readdirNames(dir), []);
  for (const args of [[], ['status'], ['open', '--extend-next', '2', '--extend', 'https://src.test/a'], ['open', '--extend-next', '0'], ['open', '--extend-next', 'two'], ['open', '--extend-next'], ['open', '--pages', 'a'], ['close', '--extend-next', '1']]) {
    const r = pass(dir, ...args);
    assert.equal(r.code, 2, `${args.join(' ')}: ${r.out}${r.err}`); assert.match(r.err, /^extend-pass: /);
  }
  assert.deepEqual(readdirNames(dir), []);
});
function readdirNames(dir) { return spawnSync('ls', ['-A', dir], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean); }

await check('an extension adds lowercase paths and keeps the first delivery', async () => {
  const p = delivered('mixed-case', { refreeze: true });
  const rollout = (script, ...args) => {
    const r = node(p, join(SKILLS, 'rollout', 'scripts', script), ...args);
    assert.equal(r.code, 0, r.err);
  };
  const migrate = join(SKILLS, 'migrate', 'scripts', 'migrate.mjs');
  const { outputPathFor, sidecarFor } = await import(pathToFileURL(migrate).href);
  const add = (slug, url) => {
    const { outputPath } = outputPathFor(url);
    w(p, `stardust/migrated/${outputPath}`, '<h1>Story</h1>');
    w(p, `stardust/migrated/${sidecarFor(outputPath)}`, JSON.stringify({ slug, sourceUrl: url }));
    rollout('inventory.mjs');
  };
  const first = 'https://src.test/en/LeadStory.html';
  const url = 'https://src.test/fr/NextStory.html';
  w(p, 'stardust/state.json', JSON.stringify({ pages: [{ slug: 'first', url: first }] }));
  add('first', first);
  rollout('update-coverage.mjs', 'first', '--status', 'verified');
  const opened = pass(p, 'open', '--extend-next', '1');
  assert.equal(opened.code, 0, opened.err);
  const roster = 'stardust/replica/extend/x1/urls.txt';
  w(p, 'candidates.txt', [first.toLowerCase(), url].join('\n'));
  const selected = node(p, ROSTER, 'select', '--candidates', 'candidates.txt',
    '--out', roster, '--max', '1');
  assert.equal(selected.code, 0, selected.err);
  add('next', rd(p, roster).trim());
  const { pages } = JSON.parse(rd(p, 'stardust/rollout/coverage/pages.json'));
  assert.deepEqual(pages.map((r) => [r.slug, r.path, r.delivery.status]), [
    ['first', '/en/leadstory', 'verified'], ['next', '/fr/nextstory', 'pending'],
  ]);
  assert.equal(pages[1].source.sourceUrl, url);
});

const P = delivered('site');   // the project every check below until the clone shares: first run, x1, x2

await check('a first run that applied one foundation request and never froze again: the opening still opens x1 — the manifest is older than the delivery, the foundation is what the delivery commit holds — and freezes it as delivered', () => {
  assert.equal(foundationCheck(P), 1, 'the precondition of this check: the delivered manifest reads `changed styles/styles.css`');
  const head = git(P, 'rev-parse', 'HEAD').trim();
  const r = pass(P, 'open', '--extend-next', '1');
  assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /opened x1: stardust\/replica\/extend\/x1/);
  assert.match(r.out, /was older than the delivery/);
  assert.equal(foundationCheck(P), 0, 'the manifest records the delivered foundation now: the unit checks of the pass read it');
  assert.deepEqual(JSON.parse(rd(P, MANIFEST)).paths, ['styles', 'head.html', 'blocks/header'], 'with the project\'s own paths, not the script\'s defaults');
  assert.equal(rd(P, 'styles/styles.css'), 'body { color: black }\n', 'no foundation file was touched');
  const X = 'stardust/replica/extend/x1';
  assert.equal(rd(P, `${X}/request.txt`), '--extend-next 1\n'); assert.equal(rd(P, `${X}/base.txt`), `${head}\n`);
  assert.equal(rd(P, `${X}/opening.paths`), '/index.html\n');
  assert.deepEqual(Object.keys(JSON.parse(rd(P, `${X}/content-freeze.json`)).files), ['content/index.html']);
  assert.equal(rd(P, `${X}/spec/PRODUCT.md`), '# product\n'); assert.equal(rd(P, `${X}/spec/stardust/current/DESIGN.json`), '{}\n');
  assert.deepEqual(JSON.parse(rd(P, `${X}/spec-freeze.json`)).paths, ['PRODUCT.md', 'stardust/current/DESIGN.json']);
  const last = lastReplica(P);
  assert.deepEqual([last.phase, last.event, last.track, last.detail], ['extend', 'start', 'x1', `extend-next 1 @ ${head}`]);
});

await check('the opening is idempotent on the open pass: the same command, another request or none resumes x1 — no second start line, no file replaced; a piece missing before `extract start` is made again, the opening snapshot never is (a `blocked` line with its next step, exit 1)', () => {
  const X = 'stardust/replica/extend/x1'; const n = ledger(P).length;
  const base = rd(P, `${X}/base.txt`);
  for (const args of [['--extend-next', '1'], ['--extend', 'https://src.test/other'], []]) {
    const r = pass(P, 'open', ...args);
    assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /resumed x1: stardust\/replica\/extend\/x1/);
  }
  assert.equal(ledger(P).length, n); assert.equal(rd(P, `${X}/request.txt`), '--extend-next 1\n');
  rmSync(join(P, X, 'request.txt')); rmSync(join(P, X, 'base.txt')); rmSync(join(P, X, 'spec-freeze.json')); rmSync(join(P, X, 'spec', 'PRODUCT.md'));
  assert.equal(pass(P, 'open').code, 0);
  assert.equal(rd(P, `${X}/request.txt`), '--extend-next 1\n'); assert.equal(rd(P, `${X}/base.txt`), base);
  assert.equal(has(P, `${X}/spec-freeze.json`), true); assert.equal(rd(P, `${X}/spec/PRODUCT.md`), '# product\n');
  const paths = rd(P, `${X}/opening.paths`); const before = rd(P, LEDGER);
  rmSync(join(P, X, 'opening.paths'));
  const b = pass(P, 'open');
  assert.equal(b.code, 1, b.out + b.err); assert.match(b.err, /opening\.paths missing, and it is never made again/);
  assert.equal(has(P, `${X}/opening.paths`), false);
  const blocked = lastReplica(P);
  assert.deepEqual([blocked.phase, blocked.event, blocked.track], ['extend', 'blocked', 'x1']); assert.match(blocked.next, /then send the same command/);
  w(P, `${X}/opening.paths`, paths);
  // after `extract start` every piece exists: a missing one is a blocked line, not a re-made baseline
  line(P, { phase: 'extract', event: 'start', track: 'x1' });
  rmSync(join(P, X, 'spec-freeze.json'));
  const late = pass(P, 'open');
  assert.equal(late.code, 1, late.out + late.err); assert.match(late.err, /spec-freeze\.json missing/); assert.equal(has(P, `${X}/spec-freeze.json`), false);
  w(P, LEDGER, before);   // the two blocked lines and the extract line of this check leave the ledger
  assert.equal(pass(P, 'open').code, 0); assert.equal(has(P, `${X}/spec-freeze.json`), true);
});

await check('close refuses while the pass still runs — a phase of its track open, or the spec changed — and leaves it open: no `extend end`, the guard kept', () => {
  line(P, { phase: 'extract', event: 'start', track: 'x1' }); line(P, { phase: 'extract', event: 'end', track: 'x1' });
  deliver(P, 'x1', 'visit');
  assert.equal(rd(P, 'content/.deploy-allow'), '# pass x1\n/visit/index\n');
  assert.equal(pass(P, 'close').code, 2, 'an open pass needs --detail');
  line(P, { phase: 'handoff', event: 'start', track: 'x1' });
  const open = pass(P, 'close', '--detail', '1 pages delivered (x1), 2 live');
  assert.equal(open.code, 1, open.out + open.err); assert.match(open.err, /stardust:replica handoff of pass x1 is still open/);
  line(P, { phase: 'handoff', event: 'end', track: 'x1' });
  w(P, 'PRODUCT.md', '# product, re-promoted\n');
  const spec = pass(P, 'close', '--detail', '1 pages delivered (x1), 2 live');
  assert.equal(spec.code, 1, spec.out + spec.err); assert.match(spec.out, /changed PRODUCT\.md/); assert.match(spec.err, /the spec changed during pass x1/);
  w(P, 'PRODUCT.md', '# product\n');
  assert.equal(lastReplica(P).event === 'end' && lastReplica(P).phase === 'extend', false);
  assert.equal(has(P, 'content/.deploy-allow'), true);
});

await check('close ends x1: the content report, `extend end` with its detail, the guard removed AND that removal committed with the closing line — the tree is clean, and a clone of the last checkpoint holds no guard', async () => {
  w(P, 'content/index.html', '<main>home, edited by the owner during the pass</main>\n');
  const r = pass(P, 'close', '--detail', '1 pages delivered (x1), 2 live');
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /changed content\/index\.html/, 'the owner\'s edit to an opening document is named'); assert.match(r.out, /added content\/visit\/index\.html/);
  assert.match(r.out, /closed x1/);
  const last = lastReplica(P);
  assert.deepEqual([last.phase, last.event, last.track, last.detail], ['extend', 'end', 'x1', '1 pages delivered (x1), 2 live']);
  assert.equal(has(P, 'content/.deploy-allow'), false);
  assert.equal(status(P, 'content/.deploy-allow', LEDGER), '', 'the removal and the closing line are committed');
  assert.equal(git(P, 'log', '-1', '--format=%s').trim(), 'replica extend x1 end: 1 pages delivered (x1), 2 live');
  assert.deepEqual(git(P, 'show', '--name-status', '--format=', 'HEAD').trim().split('\n').sort(), ['D\tcontent/.deploy-allow', `M\t${LEDGER}`], 'that commit holds its own two paths, not the owner\'s edit');
  git(P, 'checkout', '-q', '--', 'content/index.html');
  assert.equal(status(P), '');
  const clone = join(root, 'clone-after-x1'); git(root, 'clone', '-q', P, clone);
  assert.equal(has(clone, 'content/.deploy-allow'), false);
  const { publishGuard } = await import(pathToFileURL(join(SKILLS, 'deploy', 'scripts', 'publish-guard.mjs')).href);
  assert.equal(publishGuard(join(clone, 'content')), null, 'no pass open and no guard there: the deployer runs as on main');
});

await check('x2 opens after x1 closed — the deployer\'s own ledger and log under content/ changed since the last checkpoint, and do not stop it — and closes early (0 new pages) without a guard: its closing line is committed too', () => {
  const head = git(P, 'rev-parse', 'HEAD').trim();
  w(P, 'content/.deploy-ledger.json', '{"/visit/index":{"status":"live"}}\n'); w(P, 'content/.deploy-log.jsonl', '{"path":"/visit/index"}\n');   // deploy-batch.mjs defaults
  const r = pass(P, 'open', '--extend', 'https://src.test/team,https://src.test/about');
  assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /opened x2: stardust\/replica\/extend\/x2/); assert.doesNotMatch(r.out, /older than the delivery/);
  const X = 'stardust/replica/extend/x2';
  assert.equal(rd(P, `${X}/request.txt`), '--extend https://src.test/team,https://src.test/about\n'); assert.equal(rd(P, `${X}/base.txt`), `${head}\n`);
  assert.equal(rd(P, `${X}/opening.paths`), '/index.html\n/visit/index.html\n', 'x1\'s page is an opening document of x2');
  line(P, { phase: 'extract', event: 'start', track: 'x2' }); line(P, { phase: 'extract', event: 'end', track: 'x2' });
  const c = pass(P, 'close', '--detail', '0 new pages found by discovery');
  assert.equal(c.code, 0, c.out + c.err);
  assert.equal(lastReplica(P).detail, '0 new pages found by discovery'); assert.equal(status(P, LEDGER), '');
  const again = pass(P, 'close');
  assert.equal(again.code, 0, 'a repeated close of the pass just closed has nothing left to do'); assert.equal(ledger(P).filter((l) => l.phase === 'extend' && l.event === 'end').length, 2);
});

await check('an edit to the foundation after the delivery stops the opening, committed or not, and writes nothing: no pass directory, no ledger line, the manifest as it was', () => {
  commit(P, 'checkpoint: the pass directory of x2');
  const manifest = rd(P, MANIFEST); const n = ledger(P).length;
  const stopped = (why) => {
    const r = pass(P, 'open', '--extend-next', '1');
    assert.equal(r.code, 1, `${why}: ${r.out}${r.err}`); assert.match(r.err, /changed since the site was delivered/, why); assert.match(r.err, /nothing was written/, why);
    assert.equal(has(P, 'stardust/replica/extend/x3'), false, why); assert.equal(ledger(P).length, n, why); assert.equal(rd(P, MANIFEST), manifest, why);
    return r.err;
  };
  w(P, 'styles/styles.css', 'body { color: red }\n');
  assert.match(stopped('an uncommitted edit'), /^ {2}styles\/styles\.css$/m);
  commit(P, 'an owner edit after the delivery');
  assert.match(stopped('the same edit, committed'), /^ {2}styles\/styles\.css$/m);
  git(P, 'revert', '--no-edit', 'HEAD');
  w(P, 'styles/extra.css', '.new {}\n');
  assert.match(stopped('a new file in a frozen directory'), /^ {2}styles\/extra\.css$/m);
  rmSync(join(P, 'styles', 'extra.css'));
  rmSync(join(P, 'head.html'));
  assert.match(stopped('a deleted foundation file'), /^ {2}head\.html$/m);
  git(P, 'checkout', '-q', '--', 'head.html');
  w(P, 'content/index.html', '<main>an uncommitted content edit</main>\n');
  const c = pass(P, 'open', '--extend-next', '1');
  assert.equal(c.code, 1); assert.match(c.err, /uncommitted changes under content\//); assert.match(c.err, /content\/index\.html/);
  git(P, 'checkout', '-q', '--', 'content/index.html');
  assert.equal(pass(P, 'open', '--extend-next', '1').code, 0, 'with the tree as delivered the pass opens');
  assert.equal(pass(P, 'close', '--detail', 'rejected: a test; 0 pages delivered').code, 0);
});

// A delivered project as replica writes it since the design/ folder: the capture-side spec in stardust/current/design/,
// promoted to design/, the root DESIGN.md and PRODUCT.md as links into it, the module catalog in stardust/migration.json,
// and the tokens generated into styles/tokens.css before the foundation freeze.
function deliveredDesign(name, { tokensCss = true } = {}) {
  const p = join(root, name); mkdirSync(p); git(p, 'init', '-q');
  for (const d of ['stardust/current/design', 'design']) { w(p, `${d}/DESIGN.md`, '# design\n'); w(p, `${d}/PRODUCT.md`, '# product\n'); w(p, `${d}/context.json`, '{"schemaVersion":1}\n'); w(p, `${d}/tokens/tokens.json`, '{}\n'); w(p, `${d}/components/hero.json`, '{}\n'); }
  symlinkSync('design/DESIGN.md', join(p, 'DESIGN.md')); symlinkSync('design/PRODUCT.md', join(p, 'PRODUCT.md'));
  w(p, 'stardust/migration.json', '{"modules":[{"id":"hero"}]}\n');
  w(p, 'styles/styles.css', 'body { color: black }\n'); if (tokensCss) w(p, 'styles/tokens.css', ':root {}\n');
  w(p, 'head.html', '<meta charset="utf-8">\n'); w(p, 'content/index.html', '<main>home</main>\n');
  line(p, { phase: 'handoff', event: 'start' });
  if (tokensCss) assert.equal(node(p, FREEZE, 'freeze', '--paths', 'styles,head.html').code, 0);
  line(p, { phase: 'handoff', event: 'end', detail: '1 page delivered' });
  commit(p, 'replica phase 5 handoff: 1 page delivered');
  return p;
}

await check('a project with the design/ folder: the spec the pass freezes is the capture-side folder, the promoted prose and the module catalog — an extract over the new pages that re-seeds them keeps the pass open; the tokens and block contracts of design/ follow the code, and do not', () => {
  const p = deliveredDesign('design-folder');
  const r = pass(p, 'open', '--extend-next', '1');
  assert.equal(r.code, 0, r.out + r.err);
  const X = 'stardust/replica/extend/x1';
  assert.deepEqual(JSON.parse(rd(p, `${X}/spec-freeze.json`)).paths.sort(), ['DESIGN.md', 'PRODUCT.md', 'design/DESIGN.md', 'design/PRODUCT.md', 'design/context.json', 'stardust/current/design', 'stardust/migration.json']);
  assert.equal(rd(p, `${X}/spec/stardust/current/design/tokens/tokens.json`), '{}\n', 'the folder is copied whole');
  assert.equal(rd(p, `${X}/spec/stardust/migration.json`), '{"modules":[{"id":"hero"}]}\n'); assert.equal(rd(p, `${X}/spec/design/DESIGN.md`), '# design\n');
  assert.equal(readlinkSync(join(p, X, 'spec', 'DESIGN.md')), 'design/DESIGN.md', 'a root link is copied as a link');
  line(p, { phase: 'extract', event: 'start', track: 'x1' }); line(p, { phase: 'extract', event: 'end', track: 'x1' });
  // Phase 5 of the pass builds a new block: its tokens and its contract land in design/ (preserve-direction § 5)
  w(p, 'design/tokens/tokens.json', '{"color":{}}\n'); w(p, 'design/components/teaser.json', '{}\n');
  for (const [file, text, named] of [['stardust/current/design/tokens/tokens.json', '{"reseeded":true}\n', /changed stardust\/current\/design\/tokens\/tokens\.json/], ['stardust/migration.json', '{"modules":[{"id":"hero"},{"id":"candidate-1"}]}\n', /changed stardust\/migration\.json/], ['design/PRODUCT.md', '# product, re-promoted\n', /changed design\/PRODUCT\.md/]]) {
    const before = rd(p, file); w(p, file, text);
    const c = pass(p, 'close', '--detail', '0 new pages found by discovery');
    assert.equal(c.code, 1, `${file}: ${c.out}${c.err}`); assert.match(c.out, named); assert.match(c.err, /the spec changed during pass x1/);
    w(p, file, before);
  }
  w(p, 'stardust/current/design/components/extra.json', '{}\n');
  const added = pass(p, 'close', '--detail', '0 new pages found by discovery');
  assert.equal(added.code, 1); assert.match(added.out, /added stardust\/current\/design\/components\/extra\.json/);
  rmSync(join(p, 'stardust/current/design/components/extra.json'));
  const c = pass(p, 'close', '--detail', '0 new pages found by discovery');
  assert.equal(c.code, 0, c.out + c.err);
});

await check('a design/ project whose tokens are not generated yet (design/tokens without styles/tokens.css): the spec freeze of the opening still runs, and the foundation freeze of an older manifest stops the opening with nothing written', () => {
  const p = deliveredDesign('design-no-tokens-css', { tokensCss: false });
  w(p, 'stardust/rollout/foundation-freeze.json', `${JSON.stringify({ frozenAt: 'x', root: '.', paths: ['styles', 'head.html'], files: {} })}\n`); commit(p, 'a manifest older than the delivery');
  const manifest = rd(p, MANIFEST); const n = ledger(p).length;
  const r = pass(p, 'open', '--extend-next', '1');
  assert.equal(r.code, 1, r.out + r.err); assert.match(r.err, /the foundation manifest was not frozen again/); assert.doesNotMatch(r.out, /opened x1/);
  assert.equal(rd(p, MANIFEST), manifest); assert.equal(has(p, 'stardust/replica'), false); assert.equal(ledger(p).length, n);
  // with a manifest that matches, nothing needs the foundation freeze: the pass opens, and its spec is frozen
  assert.equal(node(p, FREEZE, 'freeze', '--paths-if-present', 'styles,head.html', '--out', MANIFEST).code, 0, 'a freeze of named paths that may be absent is not the foundation freeze');
  commit(p, 'the manifest as delivered');
  const ok = pass(p, 'open', '--extend-next', '1');
  assert.equal(ok.code, 0, ok.out + ok.err); assert.equal(has(p, 'stardust/replica/extend/x1/spec-freeze.json'), true, 'never an opened pass without its spec manifest');
});

await check('a first run that froze again at C-final (the contract now): the opening leaves the delivered manifest as it is', () => {
  const p = delivered('refrozen', { refreeze: true });
  const manifest = rd(p, MANIFEST);
  const r = pass(p, 'open', '--extend-next', '2');
  assert.equal(r.code, 0, r.out + r.err); assert.doesNotMatch(r.out, /older than the delivery/); assert.equal(rd(p, MANIFEST), manifest);
});

await check('a pass closed under the earlier contract — the guard committed, its removal never committed, or the guard still in the tree — does not stop the next opening', () => {
  for (const removed of [true, false]) {
    const p = delivered(removed ? 'old-close-removed' : 'old-close-kept', { refreeze: true });
    line(p, { phase: 'extend', event: 'start', track: 'x1', detail: 'extend-next 1 @ 0' });
    w(p, 'content/.deploy-allow', '# pass x1\n/visit/index\n'); w(p, 'content/visit/index.html', '<main>visit</main>\n');
    line(p, { phase: 'extend', event: 'end', track: 'x1', detail: '1 pages delivered (x1)' });
    commit(p, 'replica x1: the last checkpoint, guard included');
    if (removed) { rmSync(join(p, 'content', '.deploy-allow')); assert.equal(status(p, 'content/'), 'D content/.deploy-allow'); }
    const r = pass(p, 'open', '--extend-next', '1');
    assert.equal(r.code, 0, `${removed}: ${r.out}${r.err}`); assert.match(r.out, /opened x2/);
  }
});

await check('a repeated close finishes a close that was cut short: the closing line on the ledger, the guard still there — it removes the guard and commits both', () => {
  const p = delivered('cut-short', { refreeze: true });
  assert.equal(pass(p, 'open', '--extend-next', '1').code, 0);
  deliver(p, 'x1', 'visit');
  line(p, { phase: 'extend', event: 'end', track: 'x1', detail: '1 pages delivered (x1), 2 live' });
  const r = pass(p, 'close');
  assert.equal(r.code, 0, r.out + r.err); assert.equal(has(p, 'content/.deploy-allow'), false); assert.equal(status(p), '');
  assert.equal(git(p, 'log', '-1', '--format=%s').trim(), 'replica extend x1 end: 1 pages delivered (x1), 2 live');
});

await check('no pass opens on a run that is not delivered, on a ledger with no closing line, or outside a project; close without a pass exits 2', () => {
  const p = delivered('undelivered', { refreeze: true });
  line(p, { phase: 'handoff', event: 'start' }); commit(p, 'the first run resumed');
  const r = pass(p, 'open', '--extend-next', '1');
  assert.equal(r.code, 1, r.out + r.err); assert.match(r.err, /the run is not delivered \(last replica line: handoff start\)/);
  const fp = delivered('first-page', { refreeze: true });
  line(fp, { phase: 'handoff', event: 'end', track: 'first-page' }); commit(fp, 'one page delivered early');
  const f = pass(fp, 'open', '--extend-next', '1');
  assert.equal(f.code, 1, f.out + f.err); assert.match(f.err, /not delivered \(last replica line: handoff end \[first-page\]\)/);
  assert.equal(pass(fp, 'close', '--detail', 'x').code, 2);
  const none = join(root, 'no-project'); mkdirSync(none);
  assert.equal(pass(none, 'open', '--extend-next', '1').code, 1);
  assert.equal(pass(delivered('no-flags', { refreeze: true }), 'open').code, 2, 'nothing to resume and no request');
});

await check('a project with no spec at all — neither the design/ folders nor the files of a project made before them — is no delivered replica run: the opening stops before it writes anything', () => {
  const p = delivered('no-spec', { refreeze: true });
  rmSync(join(p, 'PRODUCT.md')); rmSync(join(p, 'stardust', 'current'), { recursive: true }); commit(p, 'the spec is gone');
  const n = ledger(p).length;
  const r = pass(p, 'open', '--extend-next', '1');
  assert.equal(r.code, 1, r.out + r.err); assert.match(r.err, /no design spec found .*nothing was written/);
  assert.equal(has(p, 'stardust/replica'), false); assert.equal(ledger(p).length, n);
});

await check('a content tree that cannot be read whole — no content/ at all, or a dangling link in it — stops the opening with nothing written: no pass directory, no `extend start`', () => {
  for (const kind of ['absent', 'dangling']) {
    const p = delivered(`content-${kind}`);   // its manifest is older than the delivery: an opening freezes it again
    if (kind === 'absent') rmSync(join(p, 'content'), { recursive: true }); else symlinkSync('nowhere.html', join(p, 'content', 'broken.html'));
    commit(p, `content ${kind}`);
    const n = ledger(p).length; const manifest = rd(p, MANIFEST);
    const r = pass(p, 'open', '--extend-next', '1');
    assert.equal(r.code, 1, `${kind}: ${r.out}${r.err}`); assert.match(r.err, /^extend-pass: /, kind);
    assert.equal(has(p, 'stardust/replica'), false, kind); assert.equal(ledger(p).length, n, kind);
    assert.equal(rd(p, MANIFEST), manifest, `${kind}: the delivered manifest is as it was`); assert.equal(status(p), '', kind);
  }
});

await check('git cannot say what was delivered — a shallow checkout, or a closing line that is not committed — and the manifest differs: the opening stops and says why', () => {
  const old = delivered('older-manifest');
  const shallow = join(root, 'shallow'); git(root, 'clone', '-q', '--depth', '1', pathToFileURL(old).href, shallow);
  const s = pass(shallow, 'open', '--extend-next', '1');
  assert.equal(s.code, 1, s.out + s.err); assert.match(s.err, /git cannot say what was delivered \(the checkout is shallow/); assert.equal(has(shallow, 'stardust/replica'), false);
  const p = delivered('uncommitted-close');
  line(p, { phase: 'handoff', event: 'start' }); line(p, { phase: 'handoff', event: 'end', detail: 'delivered again' });
  const u = pass(p, 'open', '--extend-next', '1');
  assert.equal(u.code, 1, u.out + u.err); assert.match(u.err, /git cannot say what was delivered \(the closing ledger line is not committed/);
});

await check('the project copy (stardust/scripts/<skill>/, as Setup leaves it) opens and closes a pass the same way', () => {
  const p = delivered('project-copy');
  for (const skill of ['replica', 'stardust', 'deploy']) cpSync(join(SKILLS, skill, 'scripts'), join(p, 'stardust', 'scripts', skill), { recursive: true, filter: (src) => !src.includes(`${join('scripts', 'test')}`) });
  commit(p, 'the script copies');
  const copy = 'stardust/scripts/replica/extend-pass.mjs';
  const o = node(p, copy, 'open', '--extend-next', '1');
  assert.equal(o.code, 0, o.out + o.err); assert.match(o.out, /opened x1/); assert.equal(foundationCheck(p), 0);
  const c = node(p, copy, 'close', '--detail', '0 new pages found by discovery');
  assert.equal(c.code, 0, c.out + c.err); assert.equal(status(p, LEDGER), '');
});

rmSync(root, { recursive: true, force: true });
console.log(failed ? `\nextend-pass: ${failed} of ${checks} checks failed` : `\nextend-pass: all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
