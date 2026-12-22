#!/usr/bin/env node
// skills/qa/scripts/test/parity-gates.test.mjs - unit tests for mobile emulation context options,
// heading-skip detection, mobile tap-target checks, and 404.html accessibility checks.
// Run: node plugins/stardust/skills/qa/scripts/test/parity-gates.test.mjs
import assert from 'node:assert/strict';
import {
  VIEWPORTS, contextOptionsFor, checkHeadingSkips, checkTapTargets,
} from '../checks/browse.mjs';
import { check404Html } from '../checks/routing.mjs';

let failed = 0;
const check = (name, fn) => {
  try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); }
};

check('VIEWPORTS mobile enables real mobile touch emulation', () => {
  const desktop = VIEWPORTS.find((v) => v.name === 'desktop');
  const mobile = VIEWPORTS.find((v) => v.name === 'mobile');
  assert.deepEqual(contextOptionsFor(desktop), { viewport: { width: 1440, height: 900 } });
  assert.deepEqual(contextOptionsFor(mobile), {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
});

check('checkHeadingSkips flags h1->h3 and h2->h4 but allows sequential or upward steps', () => {
  assert.deepEqual(checkHeadingSkips([
    { level: 1, text: 'Title' },
    { level: 2, text: 'Section' },
    { level: 3, text: 'Sub' },
    { level: 2, text: 'Next' },
  ]), []);
  const skips = checkHeadingSkips([
    { level: 1, text: 'Title' },
    { level: 3, text: 'Jumped' },
    { level: 5, text: 'Jumped again' },
  ]);
  assert.equal(skips.length, 2);
  assert.deepEqual(skips.map((s) => `${s.from}->${s.to}`), ['1->3', '3->5']);
});

check('checkTapTargets flags controls smaller than 44x44px and ignores compliant or 0-size controls', () => {
  const bad = checkTapTargets([
    { tag: 'button', cls: 'nav-hamburger', w: 20, h: 22 },
    { tag: 'button', cls: 'ok-btn', w: 44, h: 44 },
    { tag: 'a', cls: 'short-link', w: 120, h: 32 },
    { tag: 'button', cls: 'hidden', w: 0, h: 0 },
  ]);
  assert.deepEqual(bad.map((c) => c.cls), ['nav-hamburger', 'short-link']);
});

check('check404Html catches missing lang, data-lang, and commented h1 while accepting unquoted lang', () => {
  const boilerplate = '<!DOCTYPE html><html><head></head><body><h2 class="error-message">Page Not Found</h2></body></html>';
  assert.deepEqual(check404Html(boilerplate).map((i) => i.id), ['404-missing-lang', '404-missing-h1']);
  const tricked = '<!DOCTYPE html><html data-lang="en"><body><!-- <h1>Not real</h1> --><h2>Oops</h2></body></html>';
  assert.deepEqual(check404Html(tricked).map((i) => i.id), ['404-missing-lang', '404-missing-h1']);
  const fixed = '<!DOCTYPE html><html lang=en><head></head><body><h1 class="error-message">Page Not Found</h1></body></html>';
  assert.deepEqual(check404Html(fixed), []);
});

process.exit(failed ? 1 : 0);
