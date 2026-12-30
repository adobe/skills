#!/usr/bin/env node
/**
 * check-once.mjs: which loads of the live page count as a second state of it (other-state.mjs), and what no state hides. A card that changes by itself
 * stands on another design in each load: ours has to change it too, whichever design it shows. A load of a sister site, or one that did not come up
 * whole, is no state. Real Chrome, local servers. Run: node <this file>
 */
/* eslint-disable no-console, max-len, object-curly-newline */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { swap } from '../other-state.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const two = mkdtempSync(join(tmpdir(), 'two-loads-')); const load = (d, timers) => { mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'baseline.png'), ''); writeFileSync(join(d, 'live-snapshot.json'), '{}'); writeFileSync(join(d, 'baseline.json'), JSON.stringify({ capturedAt: d, timers })); };
load(two, { held: 1, turns: [{ every: 3000, at: 'div.pile', y: 72 }] }); load(join(two, 'states/1'), { held: 0 }); swap(two, join(two, 'states/1'), () => ({ pct: 1, bands: [], heightDelta: 0 })); const is = JSON.parse(readFileSync(join(two, 'baseline.json'), 'utf8'));
assert.ok(is.capturedAt.endsWith('states/1') && is.timers.held === 0); assert.equal(is.timers.turns[0].every, 3000); rmSync(two, { recursive: true, force: true }); console.log('✓ what turns in one load turns in the other too, whichever is compared');

const slugs = ['card', 'turner', 'visit', 'mail', 'half']; const n = {}; const edit = {}; const CARD = { card: 3000, turner: 3000, visit: 0 };
const CSS = 'body{margin:0;font:16px/24px sans-serif}main{height:1500px;padding-left:200px}.pile{position:relative;width:400px;height:240px}.pile div{position:absolute;inset:0;opacity:0}.pile div.on{opacity:1}\n';
const pile = (first, every) => `<div class="pile">${['#111', '#06f', '#f50'].map((c, i) => `<div class="design-${i}${i === first ? ' on' : ''}" style="background:${c}"></div>`).join('')}</div>${every ? `<script>let at = ${first}; setInterval(() => { const all = document.querySelectorAll('.pile div'); all[at].classList.remove('on'); at = (at + 1) % 3; all[at].classList.add('on'); }, ${every});</script>` : ''}`;
const t = await siteFixture('check-once-other-state-kept', { slugs, css: CSS, width: 1440, body: (p, side) => {
  const live = side === 'live'; if (live) n[p] = (n[p] || 0) + 1; const second = !live || n[p] > 1; // ours is what the second load shows
  const body = p in CARD ? pile(second ? 1 : 0, live || p === 'turner' ? CARD[p] : 0) : p === 'mail' ? `<p>Write to ${second ? 'shop@example.net' : 'help@example.com'}</p>${pile(second ? 1 : 0, 0)}` : [...Array(second ? 5 : 20)].map((_, i) => `<p>Paragraph number ${i} of this page.</p>`).join('');
  return `<main><h1>Page ${p}</h1>${body}<!-- ${side === 'build' ? edit[p] || 0 : ''} --></main>`;
} });
if (!t) process.exit(0);
const G = 'stardust/replica/gates/all-1440'; const states = (slug) => existsSync(join(t.cwd, G, slug, 'states/1')); const base = (slug) => JSON.parse(readFileSync(join(t.cwd, G, slug, 'baseline.json'), 'utf8'));
let turn = 0; const round = async () => { turn += 1; for (const s of slugs) { edit[s] = turn; t.put(`content/${s}.html`, `<main><div>${s} ${turn}</div></main>`); } return t.run('--only', slugs.join(',')); };
let r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.ok(base('card').timers.turns.length, `what turns is in the record: ${JSON.stringify(base('card').timers)}`); r = await round(); r = await round(); const said = t.get('stardust/replica/gates/check/summary.md');
await t.check('a card that changes by itself, still on ours: right against the design it shows, and it fails for standing still', () => {
  const x = t.record('card'); assert.ok(states('card'), r.out); assert.ok(base('card').other, 'compared with the load that shows the same design'); assert.equal(x.pass, false, r.out); assert.ok(x.reasons.some((y) => /turns by itself every 3 s on the live page, ours never does/.test(y)), JSON.stringify(x.reasons)); assert.equal(x.pixelPass, true);
});
await t.check('ours changes it too: it passes, whichever design is seen', () => assert.equal(t.record('turner').pass, true, r.out));
await t.check('another design at every visit, and nothing that changes it: ours is right against the load that shows its design, a line says to look, and it passes once somebody has read the script', async () => {
  const x = t.record('visit'); assert.equal(x.pixelPass, true, r.out); assert.equal(x.reasons.length, 1, x.reasons.join('\n')); assert.match(x.reasons[0], /it stood still.*not-seen\.mjs --page visit/); assert.doesNotMatch(r.out, /visit fails again\. The live page is looked at again for:[^\n]*stood still/);
  assert.match(said, /REPAIR visit — [^\n]*another of its 3 designs in the other load/); assert.match(said, /visit: 1440: compared with a second state[^\n]*\(the load of [\d :-]+ UTC, not the one of/);
  t.put('live.txt', 'the server chooses the design'); execFileSync(process.execPath, ['stardust/scripts/replica/not-seen.mjs', '--page', 'visit', '--name', x.unseen[0].name, '--script', 'live.txt', '--words', 'the server chooses', '--why', 'one design for each visit'], { cwd: t.cwd }); const again = await t.run('--only', 'visit'); assert.equal(t.record('visit').pass, true, again.out);
});
await t.check('a load with the words of another site is no state', () => { assert.ok(!states('mail'), r.out); assert.equal(t.record('mail').pass, false); });
await t.check('a load that did not come up whole is no state', () => { assert.ok(!states('half'), r.out); assert.equal(t.record('half').pass, false); });
t.end();
