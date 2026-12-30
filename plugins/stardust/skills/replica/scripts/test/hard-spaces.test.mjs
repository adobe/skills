#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/hard-spaces.test.mjs — which hard spaces that only one side has are worth a word, and how a page's line says it. No browser.
 *   node test/hard-spaces.test.mjs
 */
import assert from 'node:assert/strict';
import { hardSpaces, spacesApart, spacesLine, textOf } from '../hard-spaces.mjs';
import { formatSummary, widthResult } from '../check-once.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const H = '\u00a0'; const p = (...kids) => ['p', null, 1, ...kids]; const page = (...kids) => ['html', null, 0, ['head', null, 0, ['title', null, 0, `A${H}page`]], ['body', null, 0, ...kids]];
const apart = (tree, ours) => spacesApart(textOf(tree), ours).map((x) => [x.says, x.end, x.here]);
const live = (tree, boxes = []) => ({ tree: () => tree, exact: () => boxes }); const box = (text, y, h) => ({ key: `text ${text.toLowerCase()}`, kind: 'text', text, box: [y, h, y, h] });

check('between two words, also across a link: named with the words around it; the same on both sides says nothing', () => {
  const tree = page(p(`Grown in the United${H}States today`), p(`For more, please visit${H}`, ['a', null, 2, 'our shop']));
  assert.deepEqual(apart(tree, '\nGrown in the United States today\n\nFor more, please visit our shop\n'), [['in the United&nbsp;States', false, false], ['more, please visit&nbsp;our', false, false]]);
  assert.deepEqual(apart(tree, `\nGrown in the United${H}States today\n\nFor more, please visit${H}our shop\n`), []); assert.deepEqual(apart(page(p('One two three')), `One two${H}three`), [['One two&nbsp;three', false, true]]);
});
check('no difference: words ours does not have, words that stand with and without it, a box with no word in it, the page title and scripts', () => {
  assert.deepEqual(apart(page(p(`Only${H}there`), p(`A${H}b`), p('A b'), p(H), ['script', null, 0, `x${H}y`]), 'A b\nx y\nA page'), []);
});
check('at the end of a text only where the picture differs there, or its box has another height', () => {
  const tree = page(p(`It rains today.${H}`)); const at = (y, h) => live(tree, [box('It rains today.', y, h)]); const ours = (h) => ({ text: 'It rains today.', exact: [box('It rains today.', 100, h)] });
  assert.deepEqual(hardSpaces(at(100, 24), ours(24), [{ x: 5, y: 400, w: 8, h: 8 }]), []); assert.deepEqual(hardSpaces(at(100, 24), ours(24), [{ x: 5, y: 110, w: 8, h: 8 }]), [{ says: 'It rains today.&nbsp;', at: [5, 110] }]);
  assert.deepEqual(hardSpaces(at(100, 48), ours(24), []), [{ says: 'It rains today.&nbsp;' }]);
});
check('a record that cannot be read says nothing', () => { assert.deepEqual(hardSpaces({ tree: () => { throw new Error('x'); } }, {}, null), []); assert.deepEqual(hardSpaces(live(undefined), { text: 'a b' }, undefined), []); });
check('one line for a page, however many: those where the picture differs first, four written out', () => {
  assert.equal(spacesLine('a', { 360: { pass: true } }), null); const l = (n) => Array.from({ length: n }, (_, i) => ({ says: `w${i}&nbsp;x` }));
  const line = spacesLine('a', { 360: { spaces: l(6) }, 1440: { spaces: [{ says: 'w5&nbsp;x', at: [8, 90] }, { says: 'b&nbsp;c', here: true }] } });
  assert.equal(line, 'a: hard spaces (&nbsp;) differ, a line can break elsewhere: 6 only on the live page: "w5&nbsp;x" (the picture differs there at 1440 px: x 8, y 90), "w0&nbsp;x", "w1&nbsp;x", "w2&nbsp;x", … (all: check/pages/a.json, "spaces"); 1 only here: "b&nbsp;c"');
});
check('it fails nothing: the width passes with it, its record keeps it, and the summary says it', () => {
  const r = widthResult({ pass: true, pct: 0.1 }, { overflow: 0, missing: [], content: [], spaces: [{ says: 'a&nbsp;b' }] }); assert.equal(r.pass, true); assert.deepEqual(r.reasons, []); assert.deepEqual(r.spaces, [{ says: 'a&nbsp;b' }]);
  const text = formatSummary({ _provenance: { widths: [360], stage: 'published', threshold: 1, writtenAt: 'now' }, totals: { pass: 1, pages: 1, owed: 0 }, rows: [{ slug: 'a', pass: true, pct: 0.1, reasons: [], widths: { 360: r } }] });
  assert.match(text, /Hint, fails nothing: a: hard spaces \(&nbsp;\) differ, a line can break elsewhere: 1 only on the live page: "a&nbsp;b"/);
});
console.log(failed ? `\nhard-spaces: ${failed} check(s) failed` : '\nhard-spaces: all checks passed'); process.exit(failed ? 1 : 0);
