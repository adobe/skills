#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * A form in another company's frame ends every run the same way: its fields and its button are seen there, nothing is sent, and the report asks one person to send it once.
 * A frame without a form, and a film's frame, are none.   node test/dynamics-foreign-form.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { framedForm, notOperated, personPart } from '../dynamics-check.mjs';
import { formsOfOthers, lookAtPages } from '../outside.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
const entry = (id, host, more = {}) => ({ id, feature: id, class: 'form', status: 'done', checks: [{ type: 'dom-count', path: '/n', selector: 'iframe', min: 1 }], outside: [{ host, kind: 'embedded', owner: 'x' }], ...more });
check('one row for a feature, passed, whatever class the run gave it; none where the frame shows no form, nor for a film', () => {
  const seen = [{ page: '/n', host: 'forms.test', fields: 3, button: 1 }, { page: '/m', host: 'forms.test', fields: 3, button: 1 }]; const [r, ...more] = formsOfOthers([entry('news', 'forms.test'), entry('map', 'maps.test'), entry('film', 'forms.test', { checks: [{ type: 'video-plays', path: '/n' }] })], seen);
  assert.equal(more.length, 0); assert.equal(r.pass, true); assert.equal(r.sendOnce, '/n'); assert.match(r.detail, /on \/n, \/m is forms\.test's own page in a frame: its 3 field\(s\) and its button are there, nobody has filled it in or sent it\. One person sends it once/); assert.equal(formsOfOthers([entry('embed', 'forms.test', { class: 'M' })], seen).length, 1);
  assert.match(personPart([r]).join('\n'), /## A person has to send once\n\n- \*\*news\*\*: the form on/); assert.deepEqual(personPart([{ pass: true }]), []);
});
check('while pages are judged it is no unused feature; a form of our own is', () => { const own = entry('own', 'x', { outside: [] }); assert.equal(framedForm(entry('news', 'forms.test')), true); assert.equal(framedForm(own), false); assert.equal(notOperated([own]).length, 1); });
try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  the look at the pages (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }
const got = []; const servers = []; const host = (answer) => new Promise((ok) => { const s = createServer((q, r) => { if (q.method !== 'GET') got.push(q.url); r.setHeader('content-type', 'text/html'); r.end(answer(q.url)); }); servers.push(s); s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`)); });
const forms = await host((u) => (u === '/form' ? '<form method="post"><input type="text" name="mail"><textarea></textarea><input type="hidden"><button>Send</button></form>' : '<p>a map</p><button>+</button>'));
const site = await host((u) => (u === '/n' ? `<h1>News</h1><iframe src="${forms}/form"></iframe>` : `<iframe src="${forms}/map"></iframe><form><input><button>Go</button></form>`));
try {
  const { host: own } = new URL(site); const look = await lookAtPages({ origin: site, paths: ['/n', '/p'], ours: [own] });
  check('the frame of another host with fields and a button is a form; one without, and a form of our own, are not. Nothing is sent', () => { assert.deepEqual(look.forms, [{ page: '/n', host: new URL(forms).host, fields: 2, button: 1 }]); assert.deepEqual(got, []); });
} finally { for (const s of servers) { s.closeAllConnections(); s.close(); } }
console.log(failed ? `\ndynamics-foreign-form: ${failed} check(s) failed` : '\ndynamics-foreign-form: all checks passed'); process.exit(failed ? 1 : 0);
