#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** live-tags.mjs and the pure half of tags-check.mjs: what the capture says about tags and consent, the file written from it, and the verdict. No browser.   Run: node <this file> */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeOf, hostsOf, idOf, tagLines, tagsOf } from '../live-tags.mjs';
import { judgeTags, ownerTags, readCode, tagsAsked } from '../tags-check.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const HERE = 'www.example.com'; const GTM = 'https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234'; const OT = 'https://cdn.cookielaw.org/scripttemplates/otSDKStub.js'; const HUB = 'https://cdn.cookiehub.eu/c2/0a1b2c3d.js';
const s = (src, by = HERE, after = null) => ({ src, by: [by], after }); const page = (list, { html = '', answered = false, remembered = false } = {}) => ({ url: `https://${HERE}/`, html, dynamic: { scripts: { list, answered, remembered } } }); const late = { answered: true };

check('the container brings the question along: it loads at once', () => { const t = tagsOf([page([s(GTM, HERE, false), s(HUB, 'www.googletagmanager.com', false)], late)]); assert.equal(t.how, 'container-asks'); assert.deepEqual(t.containers.map((c) => c.id), ['GTM-ABC1234']); assert.equal(t.consent[0].by, 'container'); assert.match(tagLines(t).join(), /GTM-ABC1234, which brings CookieHub along/); });
check('service and container on the page, before the answer: both, in the live order', () => {
  const html = '<script src="x" data-domain-script="0a1b2c3d-1"></script>'; const a = tagsOf([page([s(OT, HERE, false), s(GTM, HERE, false)], { ...late, html })]); assert.equal(a.how, 'service'); assert.equal(a.first, 'consent'); assert.equal(a.consent[0].id, '0a1b2c3d-1');
  assert.equal(tagsOf([page([s(GTM, HERE, false), s(OT, HERE, false)], { ...late, html })]).first, 'container');
});
check('the live page waits with the container for the answer to its own question', () => assert.equal(tagsOf([page([s(GTM, HERE, true)], late)]).how, 'after-yes'));
check('one page loads it before the answer: nobody can say what the answer changes', () => assert.equal(tagsOf([page([s(GTM, HERE, true)], late), page([s(GTM, HERE, false)], late)]).how, 'unknown'));
check('nobody asks: at once. A page that has settings for cookies, and none was answered: unknown', () => { assert.equal(tagsOf([page([s(GTM)])]).how, 'no-question'); assert.equal(tagsOf([page([s(GTM)], { html: '<a>Cookie settings</a>' })]).how, 'unknown'); });
check('an old capture, a container in a frame, a service started by the page\'s own code, a default that is no plain data: unknown, each with its reason', () => {
  const old = tagsOf([{ url: `https://${HERE}/`, html: `<script async src="${GTM}"></script>` }]); assert.equal(old.how, 'unknown'); assert.match(old.why, /older version/); assert.equal(old.containers.length, 1);
  assert.match(tagsOf([page([], { html: '<iframe srcdoc="GTM-FRAME12"></iframe>' })]).why, /GTM-FRAME12 in a frame/);
  assert.match(tagsOf([page([s('https://cc.cdn.civiccomputing.com/9/cookieControl-9.x.min.js', HERE, false), s(GTM, HERE, false)], late)]).why, /Civic is started with settings/);
  assert.match(tagsOf([page([s(GTM)], { html: '<script>gtag("consent","default",{ad_storage: x()})</script>' })]).why, /no plain data/);
});
check('what a container loads is no container of the page, what the page loads beside it is named', () => { const t = tagsOf([page([s(GTM), s('https://www.googletagmanager.com/gtag/js?id=G-1', 'www.googletagmanager.com'), s('https://rum-static.pingdom.net/pa.js')])]); assert.deepEqual(t.containers.map((c) => c.id), ['GTM-ABC1234']); assert.deepEqual(t.brought, ['Google Tag Manager G-1']); assert.deepEqual(t.direct, ['Pingdom']); });
check('no tags at all', () => assert.equal(tagsOf([page([s('https://www.example.com/app.js')])]).how, 'nothing'));
check('the customer\'s hosts and a container\'s id', () => { assert.deepEqual(hostsOf('https://www.example.co.uk/x'), ['example.co.uk', 'www.example.co.uk']); assert.deepEqual(hostsOf('https://example.com'), ['example.com', 'www.example.com']); assert.deepEqual(hostsOf('https://shop.example.com'), ['shop.example.com']); assert.equal(idOf('https://assets.adobedtm.com/a/launch-1.min.js'), 'assets.adobedtm.com/a/launch-1.min.js'); });

const box = { kind: 'container', vendor: 'Google Tag Manager', id: 'GTM-ABC1234' }; const other = { ...box, id: 'GTM-OTHER' }; const ot = { kind: 'consent', vendor: 'OneTrust', id: 'x' }; const code = { 'scripts/martech.js': 'GTM-ABC1234' };
/** Runs the written file on a page of `host`. → what it put into the page. */
const run = (text, host) => { const added = []; const window = { location: { hostname: host } }; const document = { createElement: () => ({ setAttribute(k, v) { this[k] = v; } }), head: { append: (e) => added.push(e) } }; const api = new Function('window', 'document', `${text.replace(/^export /gm, '')}\nreturn { allowTags };`)(window, document); return { added, window, api }; }; // eslint-disable-line no-new-func
check('the written file loads on the customer\'s host only, once, the default for consent before the container', () => {
  const t = tagsOf([page([s(OT, HERE, false), s(GTM, HERE, false)], { ...late, html: '<script data-domain-script="b5"></script><script>gtag("consent", "default", { ad_storage: "denied" });</script>' })]); const text = codeOf(t, hostsOf(`https://${HERE}`));
  assert.equal(run(text, 'main--x--y.aem.page').added.length, 0); const r = run(text, HERE); r.api.allowTags(); assert.deepEqual(r.added.map((e) => e.src), [OT, GTM]); assert.equal(r.added[0]['data-domain-script'], 'b5'); assert.deepEqual([...r.window.dataLayer[0]], ['consent', 'default', { ad_storage: 'denied' }]); assert.equal(r.window.dataLayer[1].event, 'gtm.js');
});
check('the page\'s own name for the data layer and what it told the container, from the capture', () => { const p = page([s(`${GTM}&l=layerX`)]); Object.assign(p.dynamic.scripts, { layer: 'layerX', defaults: [{ ad_storage: 'denied' }, { ad_storage: 'granted', region: ['US'] }], data: ['pageType'] }); const t = tagsOf([p]); const r = run(codeOf(t, [HERE]), HERE); assert.equal(r.window.dataLayer, undefined); assert.equal(r.window.layerX.length, 3); assert.equal(r.window.layerX[2].event, 'gtm.js'); assert.match(judgeTags({ live: t, seen: { here: [], fresh: [box] }, host: HERE, defaults: [{ ad_storage: 'denied' }, { region: ['US'], ad_storage: 'granted' }] }).notes.join(), /tells the container pageType/); });
check('Google\'s tag without a container: every id the page starts in it, with its settings', () => { const p = page([s('https://www.googletagmanager.com/gtag/js?id=G-1')]); p.dynamic.scripts.configs = [['G-1', null], ['AW-2', { send_page_view: false }]]; const t = tagsOf([p]); assert.match(tagLines(t)[0], /G-1, AW-2/); const r = run(codeOf(t, [HERE]), HERE); assert.deepEqual(r.window.dataLayer.map((x) => [...x].slice(0, 3)).slice(1), [['config', 'G-1'], ['config', 'AW-2', { send_page_view: false }]]); });
check('what the page says can close neither a string nor a comment of the written file', () => { const p = page([s("https://www.googletagmanager.com/gtm.js?id=GTM-X*/window.bad=1;/*'")]); p.dynamic.scripts.defaults = [{ "a'b": "x'); window.bad = 1; ('\n" }]; const r = run(codeOf(tagsOf([p]), [HERE]), HERE); assert.equal(r.window.bad, undefined); assert.equal(r.window.dataLayer[0][2]["a'b"], "x'); window.bad = 1; (' "); });
check('after-yes waits for allowTags, unknown stays off whoever calls', () => { const a = run(codeOf(tagsOf([page([s(GTM, HERE, true)], late)]), [HERE]), HERE); assert.equal(a.added.length, 0); a.api.allowTags(); assert.equal(a.added.length, 1); const u = run(codeOf(tagsOf([page([], { html: 'GTM-FRAME12' })]), [HERE]), HERE); u.api.allowTags(); assert.equal(u.added.length, 0); });

const T = { at: tagsOf([page([s(GTM)])]), yes: tagsOf([page([s(GTM, HERE, true)], late)]), un: tagsOf([page([], { html: GTM })]), none: tagsOf([]), service: tagsOf([page([s(OT, HERE, false), s(GTM, HERE, false)], { ...late, html: '<script data-domain-script="b5"></script>' })]), hub: tagsOf([page([s(GTM), s(HUB, 'www.googletagmanager.com')])]) };
const judge = (live, seen, more = {}) => judgeTags({ live, seen: { here: [], fresh: [], yes: null, back: null, no: null, noBack: null, ...seen }, code, host: HERE, ...more });
const fails = (r, re) => { assert.equal(r.pass, false, r.detail); assert.match(r.detail, re); }; const passes = (r, re = /./) => { assert.equal(r.pass, true, r.detail); assert.match(r.detail, re); };
check('at once as on live: right with it, wrong without, on our own address, twice, or with one more', () => {
  passes(judge(T.at, { fresh: [box] }), /GTM-ABC1234.*at once/); fails(judge(T.at, {}), /does not load on www\.example\.com, though the code names it/); fails(judge(T.at, { here: [box], fresh: [box] }), /on our own address/); fails(judge(T.at, { fresh: [box, box] }), /more than once/); fails(judge(T.at, { fresh: [box, other] }), /GTM-OTHER loads, and the live page itself does not/); fails(judge(T.at, { yes: [box], back: [box] }), /at once/);
});
check('after the yes: nothing before, nothing after a no, again for who comes back', () => {
  passes(judge(T.yes, { yes: [box], back: [box], no: [], noBack: [] }), /nothing before the visitor's yes.*nothing after a no/); fails(judge(T.yes, { fresh: [box] }), /before the visitor's answer/); fails(judge(T.yes, { yes: [box], back: [box], no: [box], noBack: [] }), /after the visitor's no/); fails(judge(T.yes, { yes: [box], back: [], no: [] }), /comes back/); fails(judge(T.yes, { yes: [] }), /not even after a yes/); fails(judge(T.yes, {}), /shows no cookie question/);
  passes(judge(T.yes, { yes: [box], back: [box] }, { noButton: false }), /no button for a no/);
});
check('unknown: right when it is off or waits, wrong when it loads or is not written', () => {
  const off = judge(T.un, {}); passes(off, /switched off/); assert.equal(off.off, true); assert.match(ownerTags({ ...off, why: T.un.why }, HERE)[0], /switched OFF.*GTM-ABC1234.*ON = true/); passes(judge(T.un, { yes: [box], back: [box], no: [], noBack: [] }), /nothing before/); fails(judge(T.un, { fresh: [box] }), /nobody can show/); fails(judge(T.un, {}, { code: {} }), /nowhere in the code/);
});
check('the cookie service comes too, in the live order, with the default the live page sets', () => { passes(judge(T.service, { fresh: [ot, box] })); fails(judge(T.service, { fresh: [box, ot] }), /the other way round/); fails(judge(T.service, { fresh: [box] }), /OneTrust does not load/); const d = { ...T.at, setsDefault: ["{ 'ad_storage': 'denied', }"] }; fails(judge(d, { fresh: [box] }), /what holds without an answer.*ours does not/); fails(judge(d, { fresh: [box] }, { defaults: [{ ad_storage: 'granted' }] }), /something else/); passes(judge(d, { fresh: [box] }, { defaults: [{ ad_storage: 'denied' }] })); });
check('a consent-check.js that always says no fails beside tags, and with code that waits for it; alone and empty it is harmless', () => {
  const ph = 'function hasConsent() {\n  const consent = new URLSearchParams(window.location.search).get(\'consent\');\n  if (consent !== null) {\n    return [\'accept\'].includes(consent.toLowerCase());\n  }\n  // default: decline\n  return false;\n}\n'; const c = { 'scripts/consent-check.js': ph, 'scripts/consented.js': '// add functionality here\n' };
  fails(judge(T.at, { fresh: [box] }, { code: { ...code, ...c } }), /always says no/); passes(judge(T.none, {}, { code: c })); fails(judge(T.none, {}, { code: { ...c, 'scripts/consented.js': 'import \'./tags.js\';' } }), /always says no/); assert.equal(readCode({ 'scripts/consent-check.js': ph.replace('return false', 'return localStorage.getItem("ok") === "1"') }).deaf, false);
});
check('a link that calls a cookie service nothing loads fails; not when the container brings it, not in a comment', () => {
  const link = { 'blocks/footer/footer.js': 'a.onclick = () => window.OneTrust?.ToggleInfoDisplay();' }; fails(judge(T.none, {}, { code: link }), /footer\.js calls OneTrust of OneTrust, and nothing loads/); passes(judge(T.service, { fresh: [ot, box] }, { code: { ...code, ...link } })); passes(judge(T.hub, { fresh: [box] }, { code: { ...code, 'blocks/f.js': 'window.cookiehub.openSettings();' } }));
  passes(judge(T.none, {}, { code: { 'blocks/f.js': '// window.OneTrust.x()\n' } })); const civic = judge(tagsOf([page([s('https://cc.cdn.civiccomputing.com/9/cookieControl-9.x.min.js', HERE, false), s(GTM, HERE, false)], late)]), {}); passes(civic); assert.match(civic.notes[0], /Civic is not in that file/); const off = judge(T.un, {}, { code: { ...code, ...link } }); passes(off); assert.match(off.notes.join(), /until it is switched on/);
});
check('the owner reads what starts, what is not carried and what the security rule stops', () => { const r = judge({ ...T.at, direct: ['Pingdom'] }, { fresh: [box] }, { strict: true }); const l = ownerTags({ ...r, why: T.at.why }, HERE); assert.match(l[0], /start by themselves on www\.example\.com.*GTM-ABC1234/); assert.match(l.join('\n'), /also loads Pingdom/); assert.match(l.join('\n'), /unsafe-eval/); });
check('only a loader counts as a tag, not what it sends', () => assert.deepEqual(tagsAsked([{ url: GTM, type: 'script' }, { url: 'https://www.googletagmanager.com/a?id=1', type: 'image' }, { url: OT, type: 'script' }]).map((x) => x.kind), ['container', 'consent']));

const dir = mkdtempSync(join(tmpdir(), 'live-tags-')); const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'live-tags.mjs');
try {
  mkdirSync(join(dir, 'stardust/current/pages'), { recursive: true }); mkdirSync(join(dir, 'scripts')); writeFileSync(join(dir, 'stardust/state.json'), JSON.stringify({ site: { originUrl: `https://${HERE}/` } })); writeFileSync(join(dir, 'stardust/current/pages/index.json'), JSON.stringify(page([s(GTM)]))); const cli = () => spawnSync(process.execPath, [CLI, '--write'], { cwd: dir, encoding: 'utf8' });
  check('--write writes the file once and leaves one that is there', () => { const a = cli(); assert.equal(a.status, 0, a.stderr); assert.match(readFileSync(join(dir, 'scripts/martech.js'), 'utf8'), /const ON = true/); writeFileSync(join(dir, 'scripts/martech.js'), 'mine'); assert.equal(cli().status, 1); assert.equal(readFileSync(join(dir, 'scripts/martech.js'), 'utf8'), 'mine'); });
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(failed ? `${failed} failed` : 'live-tags: all passed'); process.exitCode = failed ? 1 : 0;
