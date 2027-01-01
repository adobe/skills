// A live page that asks an outside feedback service for its survey box: freeze and check see the page without it. Two pages that differ by that service alone give the same picture, height,
// words and controls, and ours passes without the box. A button of the site that only opens the service's window did nothing there: whatever ours does is no fault, and a form of the site's own stays.
// The service is never asked: its requests are answered in the browser. Run: node plugins/stardust/skills/replica/scripts/test/check-once-survey.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const page = (more = '', give = "window.hj && hj('open')") => `<main><h1>Training</h1><p>${'Words of the page. '.repeat(30)}</p><button onclick="${give}">Give feedback</button><form action="/feedback"><label>Was this page useful? <textarea name="comment"></textarea></label><button>Send</button></form></main>${more}`;
const TAG = '<script>window.hj = window.hj || function () { (hj.q = hj.q || []).push(arguments); };</script><script async src="http://static.hotjar.com/c/hotjar-1.js?sv=7"></script>';
const s = await siteFixture('check-once-survey', { slugs: ['home', 'asks', 'plain'], width: '360,1440', css: 'body{margin:0;font:16px/1.5 Arial}main{padding:20px}', body: (p, side) => page(side === 'live' && p === 'asks' ? TAG : '', side === 'build' ? "this.nextElementSibling.insertAdjacentHTML('beforebegin','<p>Thank you</p>')" : undefined) });
if (s) {
  const dir = (p, w) => join(s.cwd, `stardust/replica/gates/all-${w}/${p}`); const json = (p, w, f) => JSON.parse(readFileSync(join(dir(p, w), f), 'utf8'));
  await s.check('freeze: both pages alike at both widths, and the record says which service was kept away', async () => {
    const r = await s.freeze(); assert.equal(r.code, 0, r.out);
    for (const w of [360, 1440]) {
      assert.deepEqual(json('asks', w, 'baseline.json').feedback, ['hotjar.com']); assert.equal(json('plain', w, 'baseline.json').feedback, undefined); assert.equal(json('asks', w, 'baseline.json').height, json('plain', w, 'baseline.json').height); assert.ok(readFileSync(join(dir('asks', w), 'baseline.png')).equals(readFileSync(join(dir('plain', w), 'baseline.png'))), `${w}: another picture`);
      const names = (p) => json(p, w, 'actions/record.json').controls.map((c) => c.text || c.says); assert.deepEqual(names('asks'), names('plain')); assert.ok(names('asks').includes('Give feedback') && names('asks').includes('Send'), names('asks').join()); assert.ok(json('asks', w, 'actions/record.json').controls.find((c) => c.text === 'Give feedback').did.none);
    }
  });
  await s.check('check: ours passes, and that its button does something is no fault', async () => { const r = await s.run(); assert.equal(r.code, 0, r.out); for (const p of ['asks', 'plain']) for (const w of [360, 1440]) assert.equal(s.file(p).widths[w].pass, true, r.out); });
  await s.end();
}
