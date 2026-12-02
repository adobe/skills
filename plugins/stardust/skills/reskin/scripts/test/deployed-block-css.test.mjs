// Tests for deployed/block-css.mjs: the block stylesheet lint `inherited` runs. Run: node <this file>.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blockCssProblems, cssProblems, inBlock } from '../deployed/block-css.mjs';

let failed = 0;
function check(name, fn) {
  try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); }
}

check('inBlock: a branch naming .<name> or .<name>-wrapper stays in, as does one ending on .<name>-container; a name only inside :has() or a sibling block does not', () => {
  for (const s of ['.links', 'main .links h3', '.links-wrapper > div', '.section.links-container', '.links a, .links li', '.links:not(.dark) h3', '.links[data-x="a,b"] h3']) assert.ok(inBlock(s, 'links'), s);
  for (const s of ['body:has(main .links) h3', '.links-container h3', '.cards h3', 'h3', ':root', '.links a, h3', '.linksx h3']) assert.ok(!inBlock(s, 'links'), s);
});

check('cssProblems: literal weights and leaving selectors, with their line; tokens, keywords, comments, @media and @keyframes are read as such', () => {
  const css = [
    '/* .x { font-weight: 700 } */',
    '.links h3 { font-weight: var(--type-h3-font-weight); }',
    '.links p { font-weight: inherit !important; }',
    '@media (width >= 900px) {',
    '  body:has(main .links) h3 { color: red; }',
    '  .links strong { font-weight: 600; }',
    '}',
    '@keyframes fade { from { opacity: 0 } to { opacity: 1 } }',
    '.links em { font: italic bold 16px/1.5 var(--type-body-font-family); }',
    '.links a::after { content: "}"; }',
    '.links small { font: var(--type-small); }',
  ].join('\n');
  assert.deepEqual(cssProblems(css, 'links'), [
    { line: 5, what: 'body:has(main .links) h3 reaches outside .links: scope it under .links' },
    { line: 6, what: 'font-weight: 600 is a literal: use a var(--…-font-weight) token' },
    { line: 9, what: 'font: italic bold 16px/1.5 var(--type-body-font-family) sets a literal weight: use font-weight: var(--…-font-weight)' },
  ]);
});

check('blockCssProblems: every block\'s own stylesheet, header and footer left to the foundation; no blocks/ is none', () => {
  const root = mkdtempSync(join(tmpdir(), 'block-css-'));
  try {
    assert.deepEqual(blockCssProblems(root), []);
    for (const [name, css] of [['cards', '.cards h3 { font-weight: 700; }'], ['header', 'header nav { font-weight: 700; }'], ['links', '.links a { color: red; }']]) {
      mkdirSync(join(root, 'blocks', name), { recursive: true });
      writeFileSync(join(root, 'blocks', name, `${name}.css`), css);
    }
    assert.deepEqual(blockCssProblems(root), ['blocks/cards/cards.css:1: font-weight: 700 is a literal: use a var(--…-font-weight) token']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
