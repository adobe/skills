/*
 * probe.mjs: the pure parts always, the browser run against the eval fixture site when
 * Playwright resolves (this skill's folder or ~/.cache/aem-eds-personalization/playwright).
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  parseArgs, probe, refused, stripIdentity, visitorSpec,
} from '../probe.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVE = join(HERE, '../../../../evals/detect-personalization/fixtures/serve.mjs');
const devices = { 'iPhone 13': { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true } };
const playwright = [join(HERE, '../../node_modules'), join(homedir(), '.cache/aem-eds-personalization/playwright/node_modules')]
  .some((d) => existsSync(join(d, 'playwright', 'index.mjs')));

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

  it('treats errors and 403/429/503 as refusals', () => {
    assert.equal(refused({ status: 200 }), false);
    assert.equal(refused({ status: 404 }), false);
    [403, 429, 503].forEach((status) => assert.equal(refused({ status }), true));
    assert.equal(refused({ status: null, error: 'net::ERR_HTTP2_PROTOCOL_ERROR' }), true);
  });

  it('stops every visitor when a reload is refused', { skip: !playwright && 'Playwright not installed', timeout: 120000 }, async () => {
    // The first page request passes; consent's reload gets 429.
    const server = spawn(process.execPath, [SERVE, '--port', '0', '--ttl', '110', '--refuse-after', '1']);
    const origin = await new Promise((res) => { server.stdout.on('data', (d) => res(String(d).trim())); });
    const out = mkdtempSync(join(tmpdir(), 'pznd-refuse-'));
    try {
      const r = await probe({
        url: origin, out, delay: 600, wait: 2000, visitors: 'consent,base', log: () => {},
      });
      assert.deepEqual([r.blocked, r.visitors], [true, []]);
      const meta = JSON.parse(readFileSync(join(r.dir, 'consent-meta.json'), 'utf8'));
      assert.deepEqual([meta.blocked, meta.refusedAt, meta.status], [true, 'reload', 429]);
      assert.equal(existsSync(join(r.dir, 'consent.json')), false, 'no evidence from a refused load');
      assert.equal(existsSync(join(r.dir, 'base-meta.json')), false, 'no visitor after a refusal');
    } finally {
      server.kill();
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('captures the fixture site per visitor', { skip: !playwright && 'Playwright not installed', timeout: 180000 }, async () => {
    const server = spawn(process.execPath, [SERVE, '--port', '0', '--ttl', '170']);
    const origin = await new Promise((res) => { server.stdout.on('data', (d) => res(String(d).trim())); });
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
    } finally {
      server.kill();
      rmSync(out, { recursive: true, force: true });
    }
  });
});
