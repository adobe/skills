#!/usr/bin/env node
/*
 * Step 2 helper: shows what to copy and where to register, from a real sibling component.
 * Prints the sibling's file tree, every file outside its folder that mentions it (the shared
 * registries), and the facts the validator will later compare against.
 *
 * Exit codes: 0 = ok, 2 = usage / no sibling found.
 */
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickSibling, siblingFacts, mentionedOutside } from './lib/sibling-lookup.mjs';

const USAGE = `find-sibling.mjs — show the sibling to copy and every place it is registered

Usage:
  node find-sibling.mjs <new-component-name> [--sibling <name>] [--root <checkout>] [--json]`;

export function main(argv) {
  const opts = { name: null, sibling: null, root: process.cwd(), json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--sibling') { opts.sibling = argv[i + 1]; i += 1; }
    else if (a === '--root') { opts.root = argv[i + 1]; i += 1; }
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') { console.log(USAGE); return 0; }
    else if (a.startsWith('-')) { console.error(`Unknown option: ${a}\n\n${USAGE}`); return 2; }
    else opts.name = a.toLowerCase();
  }
  if (!opts.name) { console.error(USAGE); return 2; }
  const root = resolve(opts.root);
  if (!existsSync(join(root, 'bundles/af-core'))) { console.error(`'${root}' is not an aem-core-forms-components checkout`); return 2; }

  const sibling = pickSibling(opts.name, root, opts.sibling?.toLowerCase() ?? null);
  if (!sibling) { console.error('No reference sibling found. Pass --sibling <name>.'); return 2; }
  const facts = siblingFacts(root, sibling);
  const outside = mentionedOutside(root, sibling);
  const outsideList = outside ? [...outside.entries()].map(([file, hits]) => ({ file, hits })) : [];

  if (opts.json) {
    console.log(JSON.stringify({ sibling, facts, outside: outsideList }, null, 2));
    return 0;
  }
  console.log(`Sibling to copy: ${sibling}  (${facts.dir?.slice(root.length + 1)})\n`);
  console.log('Files in the sibling component folder:');
  facts.tree.forEach((f) => console.log(`  ${f}`));
  console.log(`\nSibling facts: _cq_template.xml=${facts.hasCqTemplate}, _cq_design_dialog=${facts.hasDesignDialog}, group files=${facts.hasGroupFiles},`
    + ` @Test count=${facts.testCount}, constraint message fields=[${facts.messagePairs.join(', ') || 'none'}]`);
  console.log(`Exporter fixtures: ${facts.exporterFixtures.join(', ') || 'none'}`);
  console.log(`\nFiles OUTSIDE its folder that mention '${sibling}' (shared registries and neighbours). Register '${opts.name}' where the sibling is listed:`);
  if (!outsideList.length) console.log('  (git grep found nothing; is this a git checkout?)');
  for (const { file, hits } of outsideList) {
    console.log(`  ${file}`);
    hits.slice(0, 2).forEach((h) => console.log(`    ${h.line}: ${h.text}`));
  }
  console.log('\nNext: copy the sibling tree, rename, edit what differs, add the registry lines (additions only, no formatter on shared files), then run validate-component.mjs.');
  return 0;
}

if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
