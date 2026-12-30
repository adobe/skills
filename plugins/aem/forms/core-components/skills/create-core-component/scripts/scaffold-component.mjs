#!/usr/bin/env node
/*
 * Step 2 helper: creates the content-free boilerplate of a new component from a sibling and
 * registers it where the sibling is registered. Dry run unless --write is given.
 *
 * Copies (with the sibling name replaced): clientlibs/.content.xml, clientlibs/editor/.content.xml,
 * clientlibs/editor/js.txt, clientlibs/site/.content.xml, _cq_template.xml (component and examples proxy).
 * Registers (one line added after the sibling's own line, nothing else touched): ui.af.apps/pom.xml,
 * core-forms-components-runtime-all embed, ui.tests formsConstants.js, examples library index.
 * It never rewrites Java, HTL, JS, dialog or test content: that is the component's real work.
 * Existing files are left alone. Review the result, then run validate-component.mjs.
 *
 * Exit codes: 0 = ok, 2 = usage / no sibling.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths, text, escapeRe, RUNTIME_ALL, FORMS_CONSTANTS_JS, EXAMPLE_LIBRARY } from './lib/repo-helpers.mjs';
import { pickSibling, siblingVersionDir } from './lib/sibling-lookup.mjs';

const USAGE = 'Usage: node scaffold-component.mjs <name> [--sibling <name>] [--title "Display Title"] [--root <checkout>] [--write]';

const swap = (content, sib, name, title, sibTitle) => content
  .replaceAll(sib, name)
  .replaceAll(sibTitle, title);

const retitle = (xml, title) => xml.replace(/jcr:title="[^"]*"/, `jcr:title="${title}"`).replace(/fieldType="[^"]*"/, 'fieldType="TODO-set-field-type"');

function insertAfter(file, finder, build) {
  const content = text(file);
  if (content === null) return { skipped: 'file not found' };
  const lines = content.split('\n');
  const idx = lines.findIndex((l) => finder.test(l));
  if (idx < 0) return { skipped: 'sibling line not found' };
  const added = build(lines[idx]);
  if (content.includes(added.trim())) return { skipped: 'already present' };
  lines.splice(idx + 1, 0, added);
  return { content: lines.join('\n'), added: added.trim() };
}

export function main(argv) {
  const o = { name: null, sibling: null, title: null, root: process.cwd(), write: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--sibling') { o.sibling = argv[i + 1]; i += 1; }
    else if (a === '--title') { o.title = argv[i + 1]; i += 1; }
    else if (a === '--root') { o.root = argv[i + 1]; i += 1; }
    else if (a === '--write') o.write = true;
    else if (a.startsWith('-')) { console.error(USAGE); return 2; }
    else o.name = a.toLowerCase();
  }
  if (!o.name) { console.error(USAGE); return 2; }
  const root = resolve(o.root);
  if (!existsSync(join(root, 'bundles/af-core'))) { console.error(`'${root}' is not an aem-core-forms-components checkout`); return 2; }
  const sib = pickSibling(o.name, root, o.sibling?.toLowerCase() ?? null);
  const sibDir = sib && siblingVersionDir(root, sib);
  if (!sibDir) { console.error('No reference sibling found. Pass --sibling <name>.'); return 2; }

  const { name } = o;
  const title = o.title ?? name[0].toUpperCase() + name.slice(1);
  const sibTitle = sib[0].toUpperCase() + sib.slice(1);
  const p = paths(name, root);
  const plan = [];

  for (const rel of ['clientlibs/.content.xml', 'clientlibs/editor/.content.xml', 'clientlibs/editor/js.txt', 'clientlibs/site/.content.xml', '_cq_template.xml']) {
    const src = text(join(sibDir, rel));
    if (src === null) continue;
    let content = swap(src, sib, name, title, sibTitle);
    if (rel === '_cq_template.xml') content = retitle(content, title);
    plan.push({ kind: 'create', file: join(p.ui, rel), content });
  }
  const sibEx = join(root, 'examples/ui.apps/src/main/content/jcr_root/apps/forms-components-examples/components/form', sib, '_cq_template.xml');
  if (existsSync(sibEx)) plan.push({ kind: 'create', file: p.exampleTemplate, content: retitle(swap(readFileSync(sibEx, 'utf8'), sib, name, title, sibTitle), title) });

  const edits = [
    { file: join(root, 'ui.af.apps/pom.xml'), finder: new RegExp(`<replace[^>]*form/${escapeRe(sib)}/`), build: (l) => l.replaceAll(sib, name) },
    { file: join(root, FORMS_CONSTANTS_JS), finder: new RegExp(`"form${escapeRe(sib)}"\\s*:`), build: (l) => l.replaceAll(sib, name) },
    { file: join(root, EXAMPLE_LIBRARY, '.content.xml'), finder: new RegExp(`<${escapeRe(sib)}\\s*/>`), build: (l) => l.replaceAll(sib, name) },
  ];
  for (const e of edits) plan.push({ kind: 'edit', ...e, result: insertAfter(e.file, e.finder, e.build) });

  const runtime = join(root, RUNTIME_ALL);
  const rt = text(runtime);
  const cat = rt?.match(new RegExp(`core\\.forms\\.components\\.${escapeRe(sib)}\\.v\\d+\\.runtime`, 'i'))?.[0];
  if (cat) {
    const mine = cat.replace(new RegExp(escapeRe(sib), 'i'), name);
    plan.push({ kind: 'edit', file: runtime, result: rt.includes(mine) ? { skipped: 'already present' } : { content: rt.replace(cat, `${cat},${mine}`), added: mine } });
  }

  console.log(`${o.write ? 'Writing' : 'DRY RUN (add --write to apply)'}: ${name} from sibling ${sib}`);
  for (const step of plan) {
    const rel = step.file.slice(root.length + 1);
    if (step.kind === 'create') {
      if (existsSync(step.file)) { console.log(`  skip   ${rel} (exists)`); continue; }
      console.log(`  create ${rel}`);
      if (o.write) { mkdirSync(dirname(step.file), { recursive: true }); writeFileSync(step.file, step.content); }
    } else if (step.result.skipped) console.log(`  skip   ${rel} (${step.result.skipped})`);
    else {
      console.log(`  add    ${rel}: ${step.result.added.slice(0, 110)}`);
      if (o.write) writeFileSync(step.file, step.result.content);
    }
  }
  console.log('\nNot generated (your work): Java interface/Impl, HTL, dialog, view JS, styles, tests, fixtures, README, Cypress specs, examples content.');
  console.log('Replace fieldType="TODO-set-field-type" in both _cq_template.xml files. Then run validate-component.mjs.');
  return 0;
}

if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
