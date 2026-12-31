#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/hard-spaces.test.mjs — which hard spaces that only one side has are worth a word, and how a page's line says it. No browser.
 *   node test/hard-spaces.test.mjs
 */
import assert from 'node:assert/strict';
import { blankEnds, hardSpaces, spacesApart, spacesLine, textOf } from '../hard-spaces.mjs';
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
check('a text that ends with an empty line: a break and a hard space, or two breaks; not one break alone, not a box without a word, not an empty line before more text', () => {
  const br = ['br', null, 1]; const li = (...kids) => ['li', null, 1, ...kids]; const of = (...kids) => blankEnds(page(...kids)).map((x) => [x.says, x.blank]);
  assert.deepEqual(of(['ul', null, 1, li(['span', null, 2, 'First team']), li(['span', null, 2, 'Last team (4)'], br, H)]), [['Last team (4)', 1]]); assert.deepEqual(of(p('Two', br, br), p('Three', br, H, br, `\n${H}`)), [['Two', 1], ['Three', 2]]);
  assert.deepEqual(of(p('One', br), p(br, H), p(H), p('A', br, H, br, 'B'), p('C', H), p('D', br, ' \n '), p('- ', br, 'E', br)), []); assert.deepEqual(of(['div', null, 1, p('In it'), br, H]), [], 'after a box: no text of its own'); assert.deepEqual(of(['div', null, 1, p('In it'), 'Last', br, H]), [['Last', 1]]);
});
check('an empty line at the end: told where the picture differs there or none shows it, quiet where ours has the room', () => {
  const tree = page(p('Last team', ['br', null, 1], H)); const ours = (h) => ({ text: 'Last team', exact: [box('Last team', 100, h)] }); const at = live(tree, [box('Last team', 100, 48)]);
  assert.deepEqual(hardSpaces(at, ours(48), []), []); assert.deepEqual(hardSpaces(at, ours(24), []), [{ says: 'Last team', blank: 1 }]); assert.deepEqual(hardSpaces(at, ours(48), [{ x: 0, y: 170, w: 90, h: 8 }]), [{ says: 'Last team', blank: 1, at: [0, 170] }]); assert.deepEqual(hardSpaces(live(tree), ours(24), []), [{ says: 'Last team', blank: 1, closed: true }]);
  assert.equal(spacesLine('a', { 360: { spaces: [{ says: 'x', blank: 2, closed: true }] }, 768: { spaces: [{ says: 'b&nbsp;c' }] } }), 'a: hard spaces (&nbsp;) differ, a line can break elsewhere: 1 only on the live page: "b&nbsp;c". 1 text(s) end with an empty line on the live page, which does not come through the platform: "x", 2 lines (in a part that no picture shows): give them that room by style, unless they have it (padding-bottom: 1lh on that very line). That the platform drops it is no reason to leave it, in a closed answer neither');
});
check('a record that cannot be read says nothing', () => { assert.deepEqual(hardSpaces({ tree: () => { throw new Error('x'); } }, {}, null), []); assert.deepEqual(hardSpaces(live(undefined), { text: 'a b' }, undefined), []); });
check('one line for a page, however many: those where the picture differs first, four written out', () => {
  assert.equal(spacesLine('a', { 360: { pass: true } }), null); const l = (n) => Array.from({ length: n }, (_, i) => ({ says: `w${i}&nbsp;x` }));
  const line = spacesLine('a', { 360: { spaces: l(6) }, 1440: { spaces: [{ says: 'w5&nbsp;x', at: [8, 90] }, { says: 'b&nbsp;c', here: true }] } });
  const end = (o) => spacesLine('a', { 768: { spaces: [{ says: 'data for?&nbsp;', ...o }] } }); assert.match(end({}), /"data for\?&nbsp;"; at the end of a text it does not come through the platform: ::after \{ content: "\\a0" \}/); assert.doesNotMatch(end({ here: true }), /::after/);
  assert.equal(line, 'a: hard spaces (&nbsp;) differ, a line can break elsewhere: 6 only on the live page: "w5&nbsp;x" (the picture differs there at 1440 px: x 8, y 90), "w0&nbsp;x", "w1&nbsp;x", "w2&nbsp;x", … (all: check/pages/a.json, "spaces"); 1 only here: "b&nbsp;c"');
});
check('it fails nothing: the width passes with it, its record keeps it, and the summary says it', () => {
  const r = widthResult({ pass: true, pct: 0.1 }, { overflow: 0, missing: [], content: [], spaces: [{ says: 'a&nbsp;b' }] }); assert.equal(r.pass, true); assert.deepEqual(r.reasons, []); assert.deepEqual(r.spaces, [{ says: 'a&nbsp;b' }]);
  const text = formatSummary({ _provenance: { widths: [360], stage: 'published', threshold: 1, writtenAt: 'now' }, totals: { pass: 1, pages: 1, owed: 0 }, rows: [{ slug: 'a', pass: true, pct: 0.1, reasons: [], widths: { 360: r } }] });
  assert.match(text, /Hint, fails nothing: a: hard spaces \(&nbsp;\) differ, a line can break elsewhere: 1 only on the live page: "a&nbsp;b"/);
});
console.log(failed ? `\nhard-spaces: ${failed} check(s) failed` : '\nhard-spaces: all checks passed'); process.exit(failed ? 1 : 0);
