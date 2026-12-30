#!/usr/bin/env node
// Guard: what is pressed on a customer's live page changes nothing there.
//
// Why: a script that opens the source's page and presses a control can put something in a basket, vote, or send a form to
// the customer's own systems. stardust/scripts/live-lock.mjs answers both questions once: `mayPress` (may this control be
// pressed?) and `lockChanges` (stop every request that isn't a read). A script that presses without it is a finding.
//
// Files: every .mjs and .js under skills/, any depth, without test/ folders. Lines that start with `//` or `*` are skipped.
// A file that presses either calls mayPress (or whyNot, its pure part) and lockChanges, or stands in EXEMPT with its number
// of presses and the reason: one press more, and the lint asks again.
//
// Usage: node plugins/stardust/evals/lint/live-press.mjs   (exit 1 on findings)
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PRESS = /\.(?:click|dblclick|tap|requestSubmit|submit)\(|\.mouse\.(?:down|up)\(|\.keyboard\.(?:type|press\((?!\s*['"`](?:Escape|Tab)))|\.press\(\s*['"`](?:Enter|Space| )|\.(?:selectOption|setChecked)\(|\.fill\([^)]*,\s*[^)]*timeout|new (?:Mouse|Pointer|Submit)Event\(\s*['"`](?:click|mousedown|pointerdown|submit)/g;
const EXEMPT = {
  'dynamics/scripts/dynamics-check.mjs': [7, 'uses the features on our own page only (--origin)'],
  'dynamics/scripts/press.mjs': [1, 'a trial press on our own page: nothing is pressed'],
  'dynamics/scripts/lib.mjs': [1, 'the cookie question'],
  'dynamics/scripts/tags-check.mjs': [1, 'our own page under the customer\'s address, in a browser that reaches nobody'],
  'extract/scripts/crawl.mjs': [3, 'the cookie question'],
  'extract/scripts/style-census.mjs': [1, 'the cookie question'],
  'replica/scripts/card-links.mjs': [1, 'one press on our own page, after which every request is stopped'],
  'stardust/scripts/live-session.mjs': [4, 'the cookie question, and what closes a note that opened by itself'],
};

/** What is wrong with one file: [] = nothing. Pure. */
export function judge(name, text, exempt = EXEMPT) {
  const lines = text.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => !/^\s*(\/\/|\*|\/\*)/.test(l)); const presses = lines.flatMap(([n, l]) => [...l.matchAll(PRESS)].map((m) => `${n}: ${l.slice(Math.max(0, m.index - 30), m.index + 40).trim()}`));
  if (!presses.length) return exempt[name] ? [`${name} presses nothing any more: take it out of EXEMPT`] : [];
  if (exempt[name]) return presses.length === exempt[name][0] ? [] : [`${name} has ${presses.length} presses, EXEMPT knows ${exempt[name][0]} (${exempt[name][1]}). Is the new one for a live page? Then mayPress and lockChanges; else correct the number:\n  ${presses.join('\n  ')}`];
  const code = lines.map(([, l]) => l).join('\n'); const lacks = [['mayPress', /\b(mayPress|whyNot)\(/], ['lockChanges', /\blockChanges\(/]].filter(([, re]) => !re.test(code)).map(([w]) => w);
  return lacks.length ? [`${name} presses without ${lacks.join(', ')} (stardust/scripts/live-lock.mjs):\n  ${presses.join('\n  ')}`] : [];
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) { console.log(readFileSync(import.meta.filename, 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }
  const root = join(import.meta.dirname, '..', '..', 'skills'); const files = readdirSync(root, { recursive: true }).map((f) => f.split(sep).join('/')).filter((f) => /\.m?js$/.test(f) && !/(^|\/)(test|node_modules)\//.test(f) && !/\.min\.js$/.test(f));
  const found = files.flatMap((f) => judge(f, readFileSync(join(root, f), 'utf8'))); found.push(...Object.keys(EXEMPT).filter((f) => !files.includes(f)).map((f) => `${f} is in EXEMPT and not here`));
  if (found.length) console.log(found.join('\n')); console.log(`live-press lint: ${files.length} files, ${found.length} findings`); process.exit(found.length ? 1 : 0);
}
