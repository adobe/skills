// The live site answers one page with a CAPTCHA while its pages are captured: that is said in one line, nothing of it is pressed,
// and nothing of the site is loaded any more, not by the capture that runs beside it, not by the pages that are left, not by a
// freeze that is started again. The live side is this machine's own network address: no request leaves it.
// Run: node plugins/stardust/skills/replica/scripts/test/check-once-blocked.test.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const liveHost = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
if (!liveHost) { console.log('skip  check-once-blocked (this machine has no network address of its own)'); process.exit(0); }
let pressed = 0; const CAPTCHA = '<p>Enter the characters seen in the image below:</p><img alt="CAPTCHA image challenge" width="220" height="120" src="data:,"><img role="button" tabindex="0" aria-label="Play audio CAPTCHA" width="24" height="24" src="data:," onclick="location.href=\'/pressed\'"><a tabindex="0" role="button" onclick="location.href=\'/pressed\'">Download audio CAPTCHA</a><form><label for="a">Answer</label><input id="a" name="answer" type="text"><button>Submit</button></form>';
const text = (p) => `<header><button aria-expanded="false" onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">Menu</button><nav hidden><a href="/home">Home</a></nav></header><main><h1>${p}</h1><p>${'A page of the site with its own words. '.repeat(12)}</p></main>`;
const s = await siteFixture('check-once-blocked', { slugs: ['home', 'walled', 'third', 'fourth', 'pressed'], width: '360,1440', liveHost, css: 'body{margin:0;font:16px/1.5 Arial}main{padding:20px}[hidden]{display:none}',
  body: (p, side) => { if (p === 'pressed' && side === 'live') pressed += 1; return p === 'walled' && side === 'live' ? CAPTCHA : text(p); } });
if (s) {
  const only = ['--only', 'home,walled,third,fourth'];
  await s.check('the first block page ends all loads of the site and is said in one line', async () => {
    const r = await s.freeze(...only); assert.equal(r.code, 2, r.out + r.err); const lines = r.out.split('\n').filter((l) => /STOPPED/.test(l));
    assert.equal(lines.length, 1, r.out); assert.match(lines[0], /^NOW: STOPPED: \S+ answered with a block page at http\S+\/walled \(.*CAPTCHA page/); assert.equal(pressed, 0);
    // home at both widths, the walled page once, and what was on its way at that moment
    assert.ok(s.loads.live <= 5, `${s.loads.live} loads`); assert.equal(existsSync(join(s.cwd, 'stardust/replica/gates/all-360/fourth/baseline.json')), false); assert.equal(existsSync(join(s.cwd, 'stardust/replica/gates/all-360/walled/baseline.json')), false);
  });
  await s.check('a freeze that is started again loads nothing and says why', async () => {
    const before = s.loads.live; const r = await s.freeze(...only); assert.equal(r.code, 2, r.out + r.err); assert.equal(s.loads.live, before, r.out); assert.equal(r.out.split('\n').filter((l) => /STOPPED/.test(l)).length, 1, r.out);
  });
  await s.end();
}
