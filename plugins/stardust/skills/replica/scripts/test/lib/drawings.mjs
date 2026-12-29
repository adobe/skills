/* eslint-disable max-len */
/** The drawings of the check-once-moves tests: wave(options) → a canvas with its script; drawings(name, pages, more) → the fixture for them (check-fixture.mjs, more = its other options), pages = { slug: [live, ours] }. */
import { siteFixture } from './check-fixture.mjs';

export const wave = (o) => `<canvas width="320" height="240"></canvas><script>(() => { const o = ${JSON.stringify({ colour: [90, 60, 200], speed: 2, part: 320, ...o })}; const c = document.currentScript.previousElementSibling; const g = c.getContext('2d'); const less = matchMedia('(prefers-reduced-motion: reduce)').matches; const colour = less && o.less ? o.less : o.colour; const first = o.first ?? Math.random() * 1000;
  const draw = (t) => { g.clearRect(0, 0, 320, 240); if (less && o.empty) return; for (let y = 0; y < 240; y += 8) for (let x = 0; x < 320; x += 8) { const v = 0.75 + 0.25 * Math.sin((x + y) / 30 + (x < o.part && y < o.part ? t : 0) * o.speed); g.fillStyle = 'rgb(' + colour.map((k) => Math.round(k * v)).join(',') + ')'; g.fillRect(x, y, 8, 8); } };
  if (less || o.still) { draw(0); return; } const step = (now) => { draw(first + now / 1000); requestAnimationFrame(step); }; requestAnimationFrame(step); })();</script>`;
export const bar = '<div class="bar"></div>';
export const drawings = (name, pages, more = {}) => siteFixture(name, { ...more, slugs: Object.keys(pages), css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{padding:20px}canvas{display:block;margin:0 0 20px}.bar{height:80px;margin:0 0 20px;background:#246}body:not(.build.barstill) .bar{animation:run 3s linear infinite}@keyframes run{50%{background:#357}}@media (prefers-reduced-motion:reduce){.live .bar{animation:none!important}}',
  body: (p, side) => `<main><h1>Page ${p}</h1>${pages[p][side === 'live' ? 0 : 1]}${Array.from({ length: 40 }, (_, i) => `<p>Line ${i} of ${p}</p>`).join('')}</main>`, env: { STARDUST_MOMENT_MS: '4000' } });
