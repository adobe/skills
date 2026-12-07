/*
 * probe.mjs: the pure parts always, the browser run against the eval fixture site when
 * Playwright resolves (this skill's folder or personalize's PLAYWRIGHT_CACHE).
 */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  challenge, PAGE_MS, parseArgs, probe, refused, SCROLL, stripIdentity, visitorSpec,
} from '../probe.mjs';
import { PLAYWRIGHT_CACHE } from '../../../personalize/scripts/lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVE = join(HERE, '../../../../evals/detect-personalization/fixtures/serve.mjs');
const devices = { 'iPhone 13': { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true } };
const PROBING = join(HERE, '../../reference/probing.md');
const playwright = [join(HERE, '../../node_modules'), join(PLAYWRIGHT_CACHE, 'node_modules')]
  .some((d) => existsSync(join(d, 'playwright', 'index.mjs')));

/** Starts the fixture server with extra arguments; resolves to its origin and a stop function. */
async function serve(ttl, ...args) {
  const server = spawn(process.execPath, [SERVE, '--port', '0', '--ttl', String(ttl), ...args]);
  const origin = await new Promise((res) => { server.stdout.on('data', (d) => res(String(d).trim())); });
  return { origin, stop: () => server.kill() };
}

describe('probe.mjs', () => {
  it('parses repeatable options', () => {
    const o = parseArgs(['--url', 'https://x.test/', '--block', 'a', '--block', 'b', '--second-view', '--proxy', 'IN=http://p']);
    assert.deepEqual([o.url, o.block, o.secondView, o.proxy], ['https://x.test/', ['a', 'b'], true, ['IN=http://p']]);
  });

  it('builds each visitor', () => {
    assert.equal(visitorSpec('vendor-off', { devices }).off, true);
    assert.equal(visitorSpec('mobile-off', { devices }).context.isMobile, true);
    assert.equal(visitorSpec('campaign', { devices }).query, 'utm_source=newsletter&utm_medium=email&utm_campaign=spring-sale');
    assert.equal(visitorSpec('language', { devices }).context.extraHTTPHeaders['Accept-Language'], 'de-DE,de;q=0.9');
    assert.equal(visitorSpec('geo-in', { devices, proxies: { IN: 'http://p' } }).context.proxy.server, 'http://p');
    assert.throws(() => visitorSpec('geo-us', { devices }), /needs --proxy US/);
    assert.throws(() => visitorSpec('nope', { devices }), /unknown visitor/);
  });

  it('removes identity handles from decisions', () => {
    const out = stripIdentity({
      handle: [{ type: 'identity:result', payload: [{ id: 'x' }] }, { type: 'state:store', payload: [{ value: 'v' }] },
        { type: 'personalization:decisions', payload: [{ scope: '__view__', ECID: '123' }] }],
      tntId: 'abc',
    });
    assert.deepEqual(out, { handle: [{ type: 'personalization:decisions', payload: [{ scope: '__view__' }] }] });
  });

  it('keeps only cookie names in decisions (Dynamic Yield choose)', () => {
    // https://dy.dev/docs/choose: the response returns the visitor and session cookies.
    const out = stripIdentity({
      choices: [{ name: 'Hero test', variations: [{ id: 1, payload: { data: { html: '<p>A</p>' } } }] }],
      cookies: [{ name: '_dyid_server', value: '-123456', maxAge: '31556951' }, { name: '_dyjsession', value: 'abc', maxAge: '1800' }],
      user: { dyid: '-123456', dyid_server: '-123456' },
    });
    assert.deepEqual(out.cookies, [{ name: '_dyid_server' }, { name: '_dyjsession' }]);
    assert.deepEqual(out.user, {});
    assert.doesNotMatch(JSON.stringify(out), /-123456|"abc"/);
    assert.equal(out.choices[0].name, 'Hero test');
    assert.deepEqual(stripIdentity({ setCookie: 'a=1; b=2' }).setCookie, ['a', 'b']);
    assert.deepEqual(stripIdentity({ cookies: { a: '1' } }).cookies, ['a']);
  });

  it('removes the visitor ids in Target response tokens', () => {
    // https://experienceleague.adobe.com/en/docs/target/using/administer/response-tokens
    const ids = ['TNT-1.34_0', 'MCID-55501', 'TP-77701'];
    const responseTokens = {
      'activity.name': 'Hero test',
      'experience.name': 'B',
      'profile.tntId': ids[0],
      'profile.marketingCloudVisitorId': ids[1],
      'profile.thirdPartyId': ids[2],
    };
    const out = JSON.stringify(stripIdentity({
      execute: { pageLoad: { options: [{ content: '<p>B</p>', responseTokens }] } },
      handle: [{ type: 'personalization:decisions', payload: [{ items: [{ meta: { ...responseTokens } }] }] }],
    }));
    ids.forEach((id) => assert.ok(!out.includes(id), `${id} removed`));
    assert.match(out, /"experience\.name":"B"/);
    assert.match(out, /"activity\.name":"Hero test"/);
  });

  it('recognizes documented challenge headers', () => {
    assert.equal(challenge({ 'cf-mitigated': 'challenge' }), 'cf-mitigated: challenge');
    assert.equal(challenge({ 'x-amzn-waf-action': 'captcha' }), 'x-amzn-waf-action: captcha');
    assert.equal(challenge({ 'x-amzn-waf-action': 'challenge' }), 'x-amzn-waf-action: challenge');
    assert.equal(challenge({ 'cf-ray': 'x', server: 'cloudflare' }), null);
    assert.equal(refused({ status: 202, challenge: 'x-amzn-waf-action: challenge' }), true);
    assert.equal(refused({ status: 202 }), false);
  });

  it('treats errors and 403/429/503 as refusals', () => {
    assert.equal(refused({ status: 200 }), false);
    assert.equal(refused({ status: 404 }), false);
    [403, 429, 503].forEach((status) => assert.equal(refused({ status }), true));
    assert.equal(refused({ status: null, error: 'net::ERR_HTTP2_PROTOCOL_ERROR' }), true);
  });

  // [--refuse-after, --refuse-with, the step refused, its status, its challenge]
  [[1, '429', 'reload', 429, undefined],
    [0, 'aws-captcha', 'load', 405, 'x-amzn-waf-action: captcha'],
    [1, 'aws-challenge', 'reload', 202, 'x-amzn-waf-action: challenge']].forEach(([after, wall, step, status, header]) => {
    it(`stops every visitor on a ${wall} at ${step}`, { skip: !playwright && 'Playwright not installed', timeout: 120000 }, async () => {
      const { origin, stop } = await serve(110, '--refuse-after', String(after), '--refuse-with', wall);
      const out = mkdtempSync(join(tmpdir(), 'pznd-refuse-'));
      try {
        const r = await probe({
          url: origin, out, delay: 600, wait: 2000, visitors: 'consent,base', log: () => {},
        });
        assert.deepEqual([r.blocked, r.visitors], [true, []]);
        const meta = JSON.parse(readFileSync(join(r.dir, 'consent-meta.json'), 'utf8'));
        assert.deepEqual([meta.blocked, meta.refusedAt, meta.status, meta.challenge], [true, step, status, header]);
        assert.equal(existsSync(join(r.dir, 'consent.json')), false, 'no evidence from a refused load');
        assert.equal(existsSync(join(r.dir, 'base-meta.json')), false, 'no visitor after a refusal');
      } finally {
        stop();
        rmSync(out, { recursive: true, force: true });
      }
    });
  });

  it('bounds the scroll of a page that keeps growing', { skip: !playwright && 'Playwright not installed', timeout: 120000 }, async () => {
    const { origin, stop } = await serve(110);
    const out = mkdtempSync(join(tmpdir(), 'pznd-scroll-'));
    try {
      const r = await probe({
        url: `${origin}infinite`, out, delay: 600, wait: 2000, visitors: 'base', log: () => {},
      });
      assert.deepEqual([r.blocked, r.visitors], [false, ['base']]);
      const meta = JSON.parse(readFileSync(join(r.dir, 'base-meta.json'), 'utf8'));
      assert.deepEqual(meta.incomplete, [`scroll stopped at ${SCROLL.step * SCROLL.steps} px`]);
    } finally {
      stop();
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('bounds a visitor whose page stops responding', { skip: !playwright && 'Playwright not installed', timeout: 120000 }, async () => {
    const { origin, stop } = await serve(110);
    const out = mkdtempSync(join(tmpdir(), 'pznd-busy-'));
    try {
      const started = Date.now();
      const r = await probe({
        url: `${origin}busy`, out, delay: 600, wait: 2000, visitors: 'consent,returning', log: () => {},
      });
      assert.deepEqual([r.blocked, r.visitors], [false, ['consent', 'returning']], 'the run goes on and closes');
      const meta = JSON.parse(readFileSync(join(r.dir, 'consent-meta.json'), 'utf8'));
      assert.match(meta.incomplete.join(), /stopped responding/);
      assert.ok(Date.now() - started < 2 * (PAGE_MS + 20000), 'each visitor waits on the page once');
    } finally {
      stop();
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('captures the fixture site per visitor', { skip: !playwright && 'Playwright not installed', timeout: 180000 }, async () => {
    const { origin, stop } = await serve(170);
    const out = mkdtempSync(join(tmpdir(), 'pznd-probe-'));
    try {
      const r = await probe({
        url: origin, out, delay: 600, wait: 3000, visitors: 'base,mobile,consent,returning,vendor-off', log: () => {},
      });
      assert.equal(r.blocked, false);
      const text = (v, sel) => JSON.parse(readFileSync(join(r.dir, `${v}.json`), 'utf8')).find((x) => x.selector === sel)?.text;
      assert.match(text('mobile', '#hero'), /Get the app/);
      assert.match(text('returning', '#members'), /Members: free shipping/);
      assert.match(text('returning', '#welcome'), /Welcome back/);
      assert.equal(text('vendor-off', '#promo'), 'Default promo copy');
      assert.equal(text('base', '#promo'), 'Spring offer for engaged shoppers');
      const meta = JSON.parse(readFileSync(join(r.dir, 'base-meta.json'), 'utf8'));
      assert.deepEqual([meta.status, meta.decisions], [200, 1]);
      assert.ok(meta.cookieNames.includes('fx-member') && !JSON.stringify(meta).includes('fx-member=1'), 'cookie names, never values');
      const index = JSON.parse(readFileSync(join(r.dir, 'base-html', 'index.json'), 'utf8'));
      assert.match(readFileSync(join(r.dir, 'base-html', index['#hero']), 'utf8'), /^<div class="hero" id="hero">/);
      assert.equal(meta.incomplete, undefined, 'a page of normal length scrolls to its end');
    } finally {
      stop();
      rmSync(out, { recursive: true, force: true });
    }
  });
});

// The curl recipe in reference/probing.md, run as written: its first bash block up to the
// visitor chain, so the doc and this test can't drift apart.
describe('probing.md curl recipe', () => {
  const tools = ['bash', 'curl', 'perl'].every((t) => spawnSync('sh', ['-c', `command -v ${t}`]).status === 0);
  const recipe = /```bash\n(E=[\s\S]*?\n\}\n)/.exec(readFileSync(PROBING, 'utf8'))?.[1];

  /** Runs the recipe's fetch() followed by `chain` in a temp dir; returns its result and dir. */
  const run = (chain, origin) => {
    const dir = mkdtempSync(join(tmpdir(), 'pznd-curl-'));
    const script = join(dir, 'run.sh');
    writeFileSync(script, `cd "${dir}"\nUA=probe-test\nURL=${origin}\n${recipe}${chain}\n`);
    return { ...spawnSync('bash', [script], { encoding: 'utf8', timeout: 60000 }), E: join(dir, 'personalization-detect/evidence/home'), dir };
  };

  it('is found', () => assert.ok(recipe?.includes('fetch()'), 'the fetch() block in probing.md'));

  it('redacts cookies and drops the jar when curl fails mid-body', { skip: !tools && 'bash, curl or perl missing', timeout: 60000 }, async () => {
    const { origin, stop } = await serve(50);
    const r = run('fetch base "${URL}stall" -c "$E/jar.txt" --max-time 2 && fetch base-2 "$URL"', origin);
    try {
      assert.equal(r.status, 1);
      assert.match(r.stderr, /REFUSED base: curl error 28/);
      const headers = readFileSync(join(r.E, 'base.headers'), 'utf8');
      assert.match(headers, /set-cookie: fx-session=…/i);
      assert.doesNotMatch(headers, /s3cr3t/);
      assert.equal(existsSync(join(r.E, 'jar.txt')), false, 'the jar holds values');
      assert.equal(existsSync(join(r.E, 'base-2.html')), false, 'nothing after a refusal');
    } finally {
      stop();
      rmSync(r.dir, { recursive: true, force: true });
    }
  });

  it('sends one Accept-Language, the language visitor\'s', { skip: !tools && 'bash, curl or perl missing', timeout: 60000 }, async () => {
    // A child process: run() blocks this one. It echoes the Accept-Language headers it got.
    const echo = `require('http').createServer((q, r) => r.end(JSON.stringify(q.rawHeaders.filter((v, i) => i % 2 && /^accept-language$/i.test(q.rawHeaders[i - 1])))))
      .listen(0, '127.0.0.1', function () { console.log(String(this.address().port)); });`;
    const server = spawn(process.execPath, ['-e', echo]);
    const port = await new Promise((res) => { server.stdout.once('data', (d) => res(String(d).trim())); });
    const r = run('fetch base "${URL}base" && AL=\'de-DE,de;q=0.9\' fetch language "${URL}language"', `http://127.0.0.1:${port}/`);
    try {
      assert.equal(r.status, 0, r.stderr);
      const got = (v) => JSON.parse(readFileSync(join(r.E, `${v}.html`), 'utf8'));
      assert.deepEqual([got('base'), got('language')], [['en-US,en;q=0.9'], ['de-DE,de;q=0.9']]);
    } finally {
      server.kill();
      rmSync(r.dir, { recursive: true, force: true });
    }
  });

  [['aws-challenge', /x-amzn-waf-action: challenge/], ['aws-captcha', /HTTP 405|x-amzn-waf-action: captcha/], ['cf-challenge', /cf-mitigated: challenge/]].forEach(([wall, why]) => {
    it(`stops the chain on ${wall}`, { skip: !tools && 'bash, curl or perl missing', timeout: 60000 }, async () => {
      const { origin, stop } = await serve(50, '--refuse-after', '1', '--refuse-with', wall);
      const r = run('fetch base "$URL" -c "$E/jar.txt" && fetch base-2 "$URL" && fetch returning "$URL" -b "$E/jar.txt"', origin);
      try {
        assert.equal(r.status, 1);
        assert.match(r.stderr, /REFUSED base-2: /);
        assert.match(r.stderr, why);
        assert.equal(existsSync(join(r.E, 'returning.html')), false, 'nothing after a refusal');
        assert.equal(existsSync(join(r.E, 'jar.txt')), false, 'the jar holds values');
        assert.doesNotMatch(readFileSync(join(r.E, 'base.headers'), 'utf8'), /fx-member=1/);
      } finally {
        stop();
        rmSync(r.dir, { recursive: true, force: true });
      }
    });
  });
});
