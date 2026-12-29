#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop */
/**
 * check-once.mjs: the first check after which a page of every type is judged begins with what to compare by hand meanwhile, once in a run, and names what blocks-check.mjs
 * finds with the other repairs. Not a check that leaves a type out. Real Chrome, local servers. Run: node check-once-by-hand.test.mjs
 */
import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteFixture } from './lib/check-fixture.mjs';
import { byHandLine } from '../check-once.mjs';

const types = { index: 'home', one: 'article', two: 'article', contact: 'contact' };
const t = await siteFixture('check-once-by-hand', { slugs: Object.keys(types), css: 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n', body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && p === 'one' ? '<section style="height:60px;background:#f7ede8"></section>' : ''}</main>` });
if (!t) process.exit(0);
const state = JSON.parse(t.get('stardust/state.json')); for (const p of state.pages) p.type = types[p.slug]; t.put('stardust/state.json', JSON.stringify(state));
cpSync(join(dirname(fileURLToPath(import.meta.url)), '../../../spec/scripts'), join(t.cwd, 'stardust/scripts/spec'), { recursive: true, filter: (f) => !/\/test$/.test(f) }); t.put('stardust/blocks.md', '| Block | Variants |\n|---|---|\n| prices | - |\n');
const lines = (r) => r.out.split('\n').filter((l) => l === byHandLine).length; let r; assert.match(byHandLine, /^NOW: /);
await t.check('a check that leaves a type out says nothing, and does not look at the blocks', async () => {
  r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run('--only', 'index'); assert.equal(lines(r), 0); r = await t.run('--only', 'one,index'); assert.equal(lines(r), 0); assert.doesNotMatch(r.out, /REPAIR blocks/); assert.equal(t.steps('by hand').length, 0);
});
await t.check('the check with the last type says it before any result, also where it judges that type alone; an unused block stands with the repairs', async () => {
  r = await t.run('--only', 'contact'); assert.equal(lines(r), 1); assert.ok(r.out.indexOf(byHandLine) < r.out.search(/^(✗|check: )/m)); assert.match(r.out, /^REPAIR blocks, never used: block prices$/m); assert.equal(t.steps('by hand').length, 1); assert.equal(t.record('contact').pass, true);
});
await t.check('once in a run', async () => { t.put('content/one.html', '<main><div>one 2</div></main>'); r = await t.run(); assert.equal(lines(r), 0); assert.doesNotMatch(r.out, /REPAIR blocks/); assert.equal(t.steps('by hand').length, 1); assert.match(r.out, /^by hand, fails nothing: not compared yet: pointer/m); });
t.end();
