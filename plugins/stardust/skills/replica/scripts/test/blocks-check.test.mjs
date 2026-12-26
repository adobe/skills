#!/usr/bin/env node
// skills/replica/scripts/test/blocks-check.test.mjs — a build that follows stardust/blocks.md passes; an unplanned block,
// variant or folder, a planned block or variant nobody uses and a missing plan each fail and are named; the platform's own
// tables, the header, the footer and a block the code builds are left out; --draft prints a plan that passes; --help.
// Run: node plugins/stardust/skills/replica/scripts/test/blocks-check.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'blocks-check.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const PLAN = `# Blocks\n\n| Pattern on the source | Choice | Block | Variants | Reason |\n|---|---|---|---|---|\n| Plain text | plain | - | - | needs none |\n| Row of cards | existing | \`cards\` | wide, dark | |\n| Questions | existing | accordion | - | |\n\n| Dynamic feature | What updates it on the source | here |\n|---|---|---|\n| News | an editor | the index |\n`;
const doc = (...blocks) => `<body><header></header><main>${blocks.map((b) => `<div><p>Text</p><div class="${b}"><div><div>a</div></div></div></div>`).join('')}<div><div class="metadata"><div><div>Title</div><div>x</div></div></div></div></main><footer></footer></body>`;
function build(change = () => {}) {
  const d = mkdtempSync(join(tmpdir(), 'blocks-')); const put = (f, t) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), t); };
  put('stardust/blocks.md', PLAN); put('content/index.html', doc('cards wide', 'accordion')); put('content/news/a.html', doc('cards dark')); for (const b of ['cards', 'accordion', 'header', 'footer', 'crumbs']) put(`blocks/${b}/${b}.js`, 'export default () => {};'); put('scripts/scripts.js', "main.prepend(buildBlock('crumbs', []));");
  change(put, d); return d;
}
const run = (d, ...a) => { try { const r = spawnSync(process.execPath, [SCRIPT, ...a], { cwd: d, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; } finally { if (!a.includes('--draft')) rmSync(d, { recursive: true, force: true }); } };
const fails = (name, re, change) => check(name, () => { const r = run(build(change)); assert.equal(r.code, 2, r.out); assert.match(r.out, re); assert.match(r.out, / 1 problems/); });

check('a build that follows its plan passes', () => { const r = run(build()); assert.equal(r.code, 0, r.out); });
fails('a block that is not planned', /not planned: block teaser/, (put) => put('content/b.html', doc('teaser')));
fails('a variant that is not planned, with the page that has it', /not planned: variant accordion open \(b\.html\)/, (put) => put('content/b.html', doc('accordion open')));
fails('a folder that is not planned', /not planned: folder blocks\/extra/, (put) => put('blocks/extra/extra.js', ''));
fails('a planned block nobody uses', /never used: block accordion/, (put) => put('content/index.html', doc('cards wide')));
fails('a planned variant nobody uses', /never used: variant cards dark/, (put) => put('content/news/a.html', doc('cards wide')));
fails('no plan', /no plan/, (put, d) => rmSync(join(d, 'stardust', 'blocks.md')));
check('--draft prints a plan the same build passes', () => {
  const d = build((put, x) => rmSync(join(x, 'stardust', 'blocks.md'))); const r = run(d, '--draft'); assert.equal(r.code, 0, r.out); writeFileSync(join(d, 'stardust', 'blocks.md'), r.out); const again = run(d); assert.equal(again.code, 0, again.out);
});
check('--json, --help', () => { const j = run(build(), '--json'); assert.deepEqual(JSON.parse(j.out).problems, []); const h = run(build(), '--help'); assert.equal(h.code, 0); assert.match(h.out, /Usage: node blocks-check/); });
if (failed) { console.log(`${failed} failed`); process.exit(1); }
