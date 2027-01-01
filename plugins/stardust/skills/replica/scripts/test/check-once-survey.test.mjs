// A live page that asks an outside feedback service for its survey box: freeze and check see the page without it. Two pages that differ by that service alone give the same picture, height,
// words and controls, and ours passes without the box. A button of the site that only opens the service's window did nothing there: whatever ours does is no fault, and a form of the site's own stays.
// A survey the page has put into its text as a frame: with its words on the live page, and empty on ours, for nothing of ours may reach the service. That is no fault: its place, size and address count.
// No real service is ever asked: the script's requests are answered in the browser, and the frame's service is a server here, whose name the project's copy of the list knows. Run: node plugins/stardust/skills/replica/scripts/test/check-once-survey.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const page = (more = '', give = "window.hj && hj('open')") => `<main><h1>Training</h1><p>${'Words of the page. '.repeat(30)}</p><button onclick="${give}">Give feedback</button><form action="/feedback"><label>Was this page useful? <textarea name="comment"></textarea></label><button>Send</button></form></main>${more}`;
const TAG = '<script>window.hj = window.hj || function () { (hj.q = hj.q || []).push(arguments); };</script><script async src="http://static.hotjar.com/c/hotjar-1.js?sv=7"></script>';
const hits = []; const service = createServer((q, r) => { hits.push(q.url); r.setHeader('content-type', q.url === '/its.js' ? 'text/javascript' : 'text/html'); r.end(q.url === '/its.js' ? "document.getElementById('w').textContent = 'How did you find us?'" : '<p id="w"></p><button>Next question</button><script src="/its.js"></script>'); });
await new Promise((ok) => { service.listen(0, '127.0.0.1', ok); }); const FRAME = `<iframe src="http://ask.survey.localhost:${service.address().port}/form" title="Survey" width="300" height="200"></iframe>`;
const s = await siteFixture('check-once-survey', { slugs: ['home', 'asks', 'plain', 'inside'], width: '360,1440', css: 'body{margin:0;font:16px/1.5 Arial}main{padding:20px}', body: (p, side) => page(p === 'inside' ? FRAME : side === 'live' && p === 'asks' ? TAG : '', side === 'build' ? "this.nextElementSibling.insertAdjacentHTML('beforebegin','<p>Thank you</p>')" : undefined) });
if (s) {
  const LIST = 'stardust/scripts/stardust/live-session.mjs'; const was = s.get(LIST); s.put(LIST, was.replace('FEEDBACK_HOSTS = `', 'FEEDBACK_HOSTS = `survey.localhost ')); assert.notEqual(s.get(LIST), was);
  const dir = (p, w) => join(s.cwd, `stardust/replica/gates/all-${w}/${p}`); const json = (p, w, f) => JSON.parse(readFileSync(join(dir(p, w), f), 'utf8'));
  await s.check('freeze: both pages alike at both widths, and the record says which service was kept away', async () => {
    const r = await s.freeze(); assert.equal(r.code, 0, r.out);
    for (const w of [360, 1440]) {
      assert.deepEqual(json('asks', w, 'baseline.json').feedback, ['hotjar.com']); assert.equal(json('plain', w, 'baseline.json').feedback, undefined); assert.equal(json('asks', w, 'baseline.json').height, json('plain', w, 'baseline.json').height); assert.ok(readFileSync(join(dir('asks', w), 'baseline.png')).equals(readFileSync(join(dir('plain', w), 'baseline.png'))), `${w}: another picture`);
      const names = (p) => json(p, w, 'actions/record.json').controls.map((c) => c.text || c.says); assert.deepEqual(names('asks'), names('plain')); assert.ok(names('asks').includes('Give feedback') && names('asks').includes('Send'), names('asks').join()); assert.ok(json('asks', w, 'actions/record.json').controls.find((c) => c.text === 'Give feedback').did.none);
    }
  });
  await s.check('a survey in the text, as a frame: whole on the live page; on ours nothing reaches the service, and ours passes', async () => {
    assert.ok(hits.includes('/form') && hits.includes('/its.js'), hits.join()); const before = hits.length; const r = await s.run('--only', 'inside'); assert.equal(hits.length, before, 'ours reached the service'); for (const w of [360, 1440]) assert.equal(s.file('inside').widths[w].pass, true, r.out);
    assert.ok(json('inside', 1440, 'baseline.json').embeds.some((e) => e.src.endsWith('/form')));
  });
  await s.check('check: ours passes, and that its button does something is no fault', async () => { const r = await s.run(); assert.equal(r.code, 0, r.out); for (const p of ['asks', 'plain']) for (const w of [360, 1440]) assert.equal(s.file(p).widths[w].pass, true, r.out); });
  service.close(); service.closeAllConnections(); await s.end();
} else service.close();
