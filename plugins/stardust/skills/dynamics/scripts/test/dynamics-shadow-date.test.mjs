#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * What a visitor reads and presses inside an open shadow root counts for every check type; what is hidden there, or never changes, does not. And a list
 * that moves on with the calendar is used by moving the clock. Real browser, one local host.   node test/dynamics-shadow-date.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { judgeByDate, replay } from '../dynamics-check.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const day = { at: '2027-03-02', gone: 'Closed 1 January', comes: 'Open 4 March' }; const t = (text, controls = 0) => ({ text, controls });
check('by-date: both entries are needed, and each on its own side of the date', () => {
  const now = t('Closed 1 January\nOpen 2 January'); const then = t('Open 4 March'); assert.equal(judgeByDate(now, then, day).pass, true);
  assert.match(judgeByDate(now, now, day).detail, /"Closed 1 January" is still shown on 2027-03-02; "Open 4 March" is not shown/); assert.match(judgeByDate(then, then, day).detail, /is not shown on today; "Open 4 March" is shown on today already/);
  assert.match(judgeByDate(now, then, { at: day.at }).detail, /gone and comes are missing/); assert.equal(judgeByDate(null, then, day).pass, false);
});
check('by-date is no way round a control: a list with a button needs a check that uses it too', () => { const now = t('Closed 1 January', 1); const then = t('Open 4 March', 1); assert.match(judgeByDate(now, then, day).detail, /1 control\(s\): a check has to use them too/); assert.equal(judgeByDate(now, then, day, true).pass, true); });

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  the replay (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }
// the widget: a list, a button, a search result, a dialog and a form, all inside one open shadow root; "deaf" shows none of it
const widget = (deaf) => `<x-finder></x-finder><script>customElements.define('x-finder', class extends HTMLElement { async connectedCallback() { const r = this.attachShadow({ mode: 'open' });
  r.innerHTML = '<style>.off{display:none}</style><button class="more">More</button><button class="ask">Ask</button><ul></ul><p class="hint off">secret</p><div role="dialog" hidden><h2>Ask us</h2><input></div><form novalidate><input name="mail"><p class="status"></p><button class="send">Send</button></form>';
  const l = r.querySelector('ul'); const rows = (await (await fetch('/list.json')).json()).data; const add = (x) => { const li = document.createElement('li'); li.innerHTML = '<a href="' + x.path + '"><h3>' + x.title + '</h3></a>'; ${deaf ? "li.className = 'off';" : ''} l.append(li); }; rows.forEach(add);
  r.querySelector('.more').onclick = () => { ${deaf ? '' : "add({ path: '/c', title: 'Third' });"} }; const d = r.querySelector('[role=dialog]'); r.querySelector('.ask').onclick = () => { d.hidden = false; d.tabIndex = 0; d.focus(); }; r.addEventListener('keydown', (e) => { if (e.key === 'Escape') d.hidden = true; });
  r.querySelector('form').onsubmit = (e) => { e.preventDefault(); const s = r.querySelector('.status'); if (!r.querySelector('[name=mail]').value) { s.textContent = 'Fill this in'; return; } fetch('/in', { method: 'POST', body: 'x' }).then(() => { s.textContent = 'Thank you'; }); }; } });</script>`;
const events = `<ul class="days"></ul><script>for (const [d, t] of [['2027-01-01', 'Closed 1 January'], ['2027-01-02', 'Open 2 January'], ['2027-03-04', 'Open 4 March']]) if (new Date(d) >= new Date(new Date().toISOString().slice(0, 10)) && (new Date(d) - new Date()) / 864e5 < 30) { const li = document.createElement('li'); li.textContent = t; document.querySelector('.days').append(li); }</script>`;
const pages = { '/w': widget(false), '/deaf': widget(true), '/days': events, '/typed': '<ul class="days"><li>Closed 1 January</li></ul>' };
const s = createServer((q, r) => { const p = pages[q.url.split('?')[0]]; r.setHeader('content-type', p ? 'text/html' : 'application/json'); r.end(p ? `<!doctype html><title>x</title>${p}` : JSON.stringify({ data: [{ path: '/a', title: 'First' }, { path: '/b', title: 'Second' }] })); });
await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
const more = (path) => ({ type: 'click-changes', path, trigger: 'x-finder .more', watch: 'x-finder ul', minAdded: 1 }); const entry = (path) => ({ type: 'new-entry', path, index: '/list.json', within: 'x-finder' }); const date = (path) => ({ type: 'by-date', path, watch: '.days', from: '2026-12-28T12:00:00Z', ...day, at: '2027-03-02T12:00:00Z' });
const checks = [entry('/w'), entry('/deaf'), more('/w'), more('/deaf'), { type: 'dom-count', path: '/w', selector: 'x-finder li', min: 2 }, { type: 'search-query', path: '/w', term: 'x', resultSelector: 'x-finder li', expectCount: 2, expectTitles: ['First', 'Second'] },
  { type: 'click-dialog', path: '/w', trigger: '.ask', headingIncludes: 'ask us' }, { type: 'form-flow', path: '/w', form: 'x-finder form', submit: '.send', fill: { mail: 'a@example.com' }, endpointPattern: '/in', successIncludes: 'thank you' }, date('/days'), date('/typed')];
const out = await replay({ origin: `http://127.0.0.1:${s.address().port}`, parity: { features: [{ id: 'f', feature: 'finder', status: 'done', checks }] } }); s.closeAllConnections(); s.close();
const [seen, hidden, pressed, dead, count, search, dialog, form, moves, typed] = out; const is = (r, pass) => assert.equal(r.pass, pass, `${r.type}: ${r.detail}`);
check('new-entry: a made-up entry shown in a shadow root is seen; one that is only hidden there is not', () => { is(seen, true); is(hidden, false); assert.match(hidden.detail, /does not show up/); });
check('click-changes: button and list in a shadow root; a button that does nothing fails', () => { is(pressed, true); assert.match(pressed.detail, /\+1 children/); is(dead, false); });
check('dom-count, search-query, click-dialog and form-flow read the same way', () => { for (const r of [count, search, dialog, form]) is(r, true); });
check('by-date in the page: the list moves on; a typed one does not', () => { is(moves, true); is(typed, false); assert.match(typed.detail, /still shown/); });
console.log(failed ? `\ndynamics-shadow-date: ${failed} check(s) failed` : '\ndynamics-shadow-date: all checks passed'); process.exit(failed ? 1 : 0);
