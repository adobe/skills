#!/usr/bin/env node
/*
 * Eval fixture server for detect-personalization (not part of the skill).
 * Serves the fixture site on 127.0.0.1:<port> (default: a free port, printed):
 *   /                 client-side personalization (device, returning, campaign,
 *                     locale, a random rotator, a Web SDK style #promo decision)
 *                     plus one SERVER-side region: #members is rendered by the
 *                     server from the fx-member cookie it sets (Vary: Cookie)
 *   /about            nothing personalized
 *   /ee/v1/interact   the Edge Network decision mock
 *   /robots.txt, /sitemap.xml
 *   /stall            sends Set-Cookie with a value, then never finishes the body
 *   /infinite         a page that appends content whenever it is scrolled near its end
 *   /busy             a page whose script holds the main thread from shortly after load
 * Usage: node serve.mjs [--port 0] [--ttl <seconds>] [--refuse-after <n>] [--refuse-with <kind>]
 *   --ttl: stop after that long; --refuse-after: refuse page requests after the first n (a bot
 *   wall, for the probe's refusal tests), with --refuse-with 429 (default), aws-challenge (202,
 *   x-amzn-waf-action: challenge), aws-captcha (405, captcha) or cf-challenge (cf-mitigated)
 */

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = join(dirname(fileURLToPath(import.meta.url)), 'site');
const portArg = process.argv.indexOf('--port');
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 0;
const refuseArg = process.argv.indexOf('--refuse-after');
const refuseAfter = refuseArg > 0 ? Number(process.argv[refuseArg + 1]) : Infinity;
const withArg = process.argv.indexOf('--refuse-with');
const WALLS = {
  429: [429, {}],
  'aws-challenge': [202, { 'x-amzn-waf-action': 'challenge' }],
  'aws-captcha': [405, { 'x-amzn-waf-action': 'captcha' }],
  'cf-challenge': [200, { 'cf-mitigated': 'challenge' }],
};
const [wallStatus, wallHeaders] = WALLS[withArg > 0 ? process.argv[withArg + 1] : 429];
let pages = 0;
const INFINITE = `<!doctype html><html><body><main><h1>Feed</h1><div id="feed"></div></main><script>
const feed = document.getElementById('feed');
const more = () => { for (let i = 0; i < 3; i += 1) { const d = document.createElement('div'); d.style.height = '900px'; d.textContent = 'item'; feed.append(d); } };
more();
addEventListener('scroll', () => { if (scrollY + innerHeight > document.body.scrollHeight - 1200) more(); });
</script></body></html>`;
const BUSY = `<!doctype html><html><body><main><h1>Busy</h1></main><script>
addEventListener('load', () => setTimeout(() => { for (;;) { /* holds the main thread */ } }, 200));
</script></body></html>`;

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const send = (status, type, body, headers = {}) => {
    res.writeHead(status, { 'content-type': type, ...headers });
    res.end(body);
  };
  if (pathname === '/ee/v1/interact') return send(200, 'application/json', readFileSync(join(SITE, 'interact.json')));
  if (pathname === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\nDisallow: /private\n');
  if (pathname === '/sitemap.xml') {
    const origin = `http://${req.headers.host}`;
    return send(200, 'application/xml', `<urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/about</loc></url><url><loc>${origin}/private/x</loc></url></urlset>`);
  }
  if (pathname === '/stall') {
    res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'fx-session=s3cr3t-value; Path=/' });
    return res.write('<!doctype html><html><body>');
  }
  if (pathname === '/infinite') return send(200, 'text/html', INFINITE);
  if (pathname === '/busy') return send(200, 'text/html', BUSY);
  if ((pathname === '/' || pathname === '/about') && ++pages > refuseAfter) return send(wallStatus, 'text/plain', 'Checking your browser', wallHeaders);
  if (pathname === '/') {
    const member = /(?:^|;\s*)fx-member=1/.test(req.headers.cookie || '');
    const html = readFileSync(join(SITE, 'index.html'), 'utf8').replace(
      '<!--MEMBERS-->',
      member ? '<p>Members: free shipping on every order</p>' : '<p>Join and get free shipping</p>',
    );
    return send(200, 'text/html', html, {
      vary: 'Accept-Encoding, Cookie', 'cache-control': 'private, max-age=0', 'set-cookie': 'fx-member=1; Max-Age=86400; Path=/',
    });
  }
  if (pathname === '/about') return send(200, 'text/html', readFileSync(join(SITE, 'about.html')));
  return send(404, 'text/plain', 'not found');
});

server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/`));

const ttlArg = process.argv.indexOf('--ttl');
if (ttlArg > 0) setTimeout(() => process.exit(0), Number(process.argv[ttlArg + 1]) * 1000).unref();
