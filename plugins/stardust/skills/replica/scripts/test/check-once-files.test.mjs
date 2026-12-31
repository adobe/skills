#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: the customer's own files behind links. `freeze` takes them once, beside the pictures; a page of ours that still links to one on
 * the old site does not pass and says where the file is; with the link changed it passes, though the live page's link leads elsewhere; the closing check looks at every document.
 *   node test/check-once-files.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { finalNow } from '../check-once.mjs';
import { leftLine } from '../site-files.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

let ours = '/docs/Plan_2026.pdf'; const LINK = (to) => `<main><h1>The plan</h1><p>All that is planned</p><p><a href="${to}">Read the whole plan</a></p></main>`;
const t = await siteFixture('check-once-files', { slugs: ['plan'], files: { 'docs/Plan_2026.pdf': Buffer.from('%PDF-1.4\nplan') }, css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:600px;background:#e8eef7}h1{margin:0}p{margin:0}\n', body: (p, side) => LINK(side === 'live' ? '/docs/Plan_2026.pdf' : ours) });
if (!t) process.exit(0);
const state = JSON.parse(t.get('stardust/state.json')); const live = state.site.originUrl; const page = (to) => t.put('content/plan.html', `<body><main><div><h1>The plan</h1><p><a href="${to}">Read the whole plan</a></p></div></main></body>`);
t.put('stardust/current/pages/plan.json', JSON.stringify({ slug: 'plan', url: `${live}/plan`, links: ['/docs/Plan_2026.pdf', '/docs/lost.pdf', 'https://other.example.org/a.pdf'], media: { imgs: [] } })); page(`${live}/docs/Plan_2026.pdf`);
let r = await t.freeze(); const record = () => JSON.parse(t.get('stardust/replica/site-files.json')).files;
await t.check('freeze takes the files of the site, says how many, and how the PDFs are uploaded', () => {
  assert.equal(r.code, 0, r.out); assert.deepEqual(record().map((f) => [new URL(f.address).pathname, f.state, f.ours]), [['/docs/Plan_2026.pdf', 'taken', '/media/files/plan-2026.pdf'], ['/docs/lost.pdf', 'gone', undefined]]);
  assert.equal(readFileSync(join(t.cwd, 'stardust/current/files/plan-2026.pdf'), 'utf8'), '%PDF-1.4\nplan'); assert.match(r.out, /^site-files: 2 file\(s\) behind links, .* s each: 1 taken, 1 gone/m); assert.match(r.out, /--scope files --dir stardust\/current\/files/); assert.match(r.out, /1 row\(s\) for stardust\/redirects\.tsv.*\n\/docs\/Plan_2026\.pdf\t\/media\/files\/plan-2026\.pdf/);
});
await t.check('a link of ours to the file on the old site: the page does not pass, and the line says where the file is', async () => {
  ours = `${live}/docs/Plan_2026.pdf`; r = await t.run(); assert.equal(r.code, 2, r.out); assert.match(t.record('plan').reasons.join('; '), /^1 link to a file on the old site, .*Plan_2026\.pdf, it is here as \/media\/files\/plan-2026\.pdf$/);
});
await t.check('the link changed: it passes, the file is not asked for again', async () => {
  ours = '/media/files/plan-2026.pdf'; page(ours); r = await t.run(); assert.equal(r.code, 0, r.out + t.record('plan').reasons.join('; ')); const was = t.get('stardust/replica/site-files.json');
  r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.equal(t.get('stardust/replica/site-files.json'), was); assert.ok(existsSync(join(t.cwd, 'stardust/current/files/plan-2026.pdf')));
});
await t.check('without a record a link to the old site is no pass either: it says that nobody has asked for the file', async () => {
  const was = t.get('stardust/replica/site-files.json'); rmSync(join(t.cwd, 'stardust/replica/site-files.json')); ours = `${live}/docs/Plan_2026.pdf`; page(ours); r = await t.run(); assert.equal(r.code, 2, r.out); assert.match(t.record('plan').reasons.join('; '), /^1 link to a file on the old site, .*Plan_2026\.pdf \(nobody has asked for it yet: site-files\.mjs\)$/); t.put('stardust/replica/site-files.json', was);
});
await t.check('no second look at the live page changes such a line: it is said at once', () => { const l = leftLine([{ address: 'https://www.example.com/a.pdf', ours: '/media/files/a.pdf' }]); const x = finalNow({ 360: { pass: false, pct: 0.2, reasons: [l, 'pixel 3 %'] } }, [360]); assert.deepEqual(x.now.map((r) => r.what), [l]); assert.deepEqual(x.again.map((r) => r.what), ['pixel 3 %']); });
t.end();
