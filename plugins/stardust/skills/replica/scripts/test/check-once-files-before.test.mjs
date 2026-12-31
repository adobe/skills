#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs freeze, with a real Chrome: the customer's files behind links take long, and the live page has more controls than one load has time for. Its other loads begin when the files are here, never beside them,
 * and the page is held from the moment its first records are there, so that no check judges it in between.
 *   node test/check-once-files-before.test.mjs
 */
import assert from 'node:assert/strict';
import { missingOf } from '../actions-use.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const list = Array.from({ length: 12 }, (_, i) => `<div><button>Place ${i + 1}</button><p hidden>Open on day ${i + 1}</p></div>`).join('') + "<script>document.querySelectorAll('button').forEach((b)=>{b.onclick=()=>{const p=b.nextElementSibling;if(p.hidden)setTimeout(()=>{p.hidden=false},700);else p.hidden=true}})</script>";
const t = await siteFixture('check-once-files-before', { slugs: ['home', 'many'], files: { 'docs/plan.pdf': Buffer.from('%PDF-1.4\nplan') }, slow: { 'docs/plan.pdf': 45000 }, env: { STARDUST_ACTION_LIMIT_MS: '8000', STARDUST_LIVE_PACE_MS: '0' }, css: 'body{margin:0;font:16px/24px sans-serif}main{padding-bottom:900px}p{margin:0}button{width:90px;height:30px;padding:0}\n', body: (p) => `<main><h1>Page ${p}</h1><a href="/docs/plan.pdf">The plan</a>${p === 'many' ? list : ''}</main>` });
if (!t) process.exit(0);
const { site } = JSON.parse(t.get('stardust/state.json')); t.put('stardust/current/pages/many.json', JSON.stringify({ slug: 'many', url: `${site.originUrl}/many`, links: ['/docs/plan.pdf'], media: { imgs: [] } }));
const record = () => { try { return JSON.parse(t.get('stardust/replica/gates/all-360/many/actions/record.json')); } catch { return null; } }; const held = () => { try { return Object.keys(JSON.parse(t.get('stardust/replica/gates/check/freeze.json')).held || {}); } catch { return []; } }; const seen = [];
const look = setInterval(() => { const r = record(); seen.push({ at: Date.now(), first: !!r && !r.more && missingOf(r.controls).length > 0, held: held() }); }, 200);
const r = await t.freeze(); clearInterval(look); const file = t.asked.find((x) => x.side === 'file'); const loads = t.asked.filter((x) => x.side === 'live' && x.page === 'many');
await t.check('the other loads begin after the file, and bring something: how much depends on the machine (check-once-more-time)', () => { assert.equal(r.code, 0, r.out); assert.ok(file, r.out); assert.ok(loads.length > 1, r.out); assert.ok(loads[0].at < file.at && loads.slice(1).every((x) => x.at >= file.at), JSON.stringify([file, loads])); assert.ok(record().more.joined > 0, `${JSON.stringify(record().more)}\n${r.out}`); assert.match(r.out, /1 taken/); });
await t.check('the page is held while the file is on its way, no other is, and none at the end', () => { const between = seen.filter((x) => x.first && x.at < file.at); assert.ok(between.length > 20, `${between.length}`); const last = between.slice(-15); assert.ok(last.every((x) => x.held.join() === 'many'), JSON.stringify(last.at(-1))); assert.deepEqual(held(), []); });
await t.end();
