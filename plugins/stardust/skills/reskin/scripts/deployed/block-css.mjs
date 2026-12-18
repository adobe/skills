// skills/reskin/scripts/deployed/block-css.mjs — the `block css` row of `inherited`: the project's block stylesheets read
// as code, since a computed-style probe sees only the elements a page happens to hold. Two rules, per
// blocks/<name>/<name>.css (header and footer are the foundation's, held by chrome parity, and left out):
//   - no literal font-weight (or a weight in the font shorthand): a weight is a var(--…) token, so the type ramp has one
//     source; inherit, initial, unset, revert and revert-layer pass
//   - every selector stays in its block: outside parentheses each comma branch names .<name> or .<name>-wrapper, or ends
//     on .<name>-container (the section itself). `body:has(main .links) h3` styles every h3 of a page holding a links block.
// @media, @supports, @container and @layer are read through; @keyframes, @font-face, @page and @property are skipped.
//   cssProblems(css, name)  → [{ line, what }]  pure
//   blockCssProblems(root)  → ['blocks/<name>/<name>.css:<line>: <what>']  reads <root>/blocks
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const CHROME = new Set(['header', 'footer']);
const GROUP = /^@(media|supports|container|layer|document)\b/i;
const WEIGHT_KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const SHORTHAND_WEIGHT = /^(?:bold|bolder|lighter|[1-9]00)$/i;

// The CSS with comments blanked (newlines kept, so offsets keep their line).
const uncomment = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

// The index of the "}" closing the "{" at open, strings skipped.
function closing(css, open) {
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    const ch = css[i];
    if (ch === '"' || ch === "'") { const end = css.indexOf(ch, i + 1); i = end < 0 ? css.length : end; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}' && --depth === 0) return i;
  }
  return css.length;
}

// Text at depth 0 of parentheses and brackets, split at depth-0 commas.
function branches(selector) {
  const out = [''];
  let depth = 0;
  for (const ch of selector) {
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (ch === ',' && depth === 0) out.push('');
    else if (depth === 0) out[out.length - 1] += ch;
  }
  return out.map((b) => b.trim()).filter(Boolean);
}

const classesOf = (text) => [...text.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]);

export function inBlock(selector, name) {
  return branches(selector).every((top) => {
    const classes = classesOf(top);
    if (classes.includes(name) || classes.includes(`${name}-wrapper`)) return true;
    const last = top.split(/[\s>+~]+/).filter(Boolean).pop() ?? '';
    return classesOf(last).includes(`${name}-container`);
  });
}

function weightProblem(body) {
  for (const [, prop, raw] of body.matchAll(/(?:^|[;{\s])(font-weight|font)\s*:\s*([^;}]+)/gi)) {
    const value = raw.replace(/!important/i, '').trim();
    if (/^var\(/i.test(value)) continue;
    if (prop.toLowerCase() === 'font-weight') {
      if (!WEIGHT_KEYWORDS.has(value.toLowerCase())) return `font-weight: ${value} is a literal: use a var(--…-font-weight) token`;
    } else if (value.replace(/\([^)]*\)/g, ' ').split(/\s+/).some((t) => SHORTHAND_WEIGHT.test(t))) {
      return `font: ${value} sets a literal weight: use font-weight: var(--…-font-weight)`;
    }
  }
  return null;
}

export function cssProblems(css, name) {
  const text = uncomment(String(css ?? ''));
  const lineAt = (i) => text.slice(0, i).split('\n').length;
  const problems = [];
  const walk = (from, to) => {
    let start = from;
    for (let i = from; i < to; i += 1) {
      const ch = text[i];
      if (ch === ';' || ch === '}') { start = i + 1; continue; }
      if (ch !== '{') continue;
      const end = closing(text, i);
      const prelude = text.slice(start, i).trim();
      const at = start + (text.slice(start, i).length - text.slice(start, i).trimStart().length);
      if (GROUP.test(prelude)) walk(i + 1, end);
      else if (!prelude.startsWith('@')) {
        if (!inBlock(prelude, name)) problems.push({ line: lineAt(at), what: `${prelude.replace(/\s+/g, ' ')} reaches outside .${name}: scope it under .${name}` });
        const weight = weightProblem(text.slice(i + 1, end));
        if (weight) problems.push({ line: lineAt(at), what: weight });
      }
      i = end;
      start = end + 1;
    }
  };
  walk(0, text.length);
  return problems;
}

export function blockCssProblems(root) {
  const blocks = join(root, 'blocks');
  if (!existsSync(blocks)) return [];
  const out = [];
  for (const name of readdirSync(blocks).sort()) {
    const file = join(blocks, name, `${name}.css`);
    if (CHROME.has(name) || !existsSync(file)) continue;
    for (const p of cssProblems(readFileSync(file, 'utf8'), name)) out.push(`blocks/${name}/${name}.css:${p.line}: ${p.what}`);
  }
  return out;
}
