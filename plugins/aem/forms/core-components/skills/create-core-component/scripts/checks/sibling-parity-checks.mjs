import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { destructiveChanges } from '../lib/git-churn.mjs';
import { text, base, JAVA } from '../lib/repo-helpers.mjs';
import { pickSibling, siblingFacts } from '../lib/sibling-lookup.mjs';

const CHURN_FILES = [
  `${JAVA}/internal/form/FormConstants.java`,
  `${JAVA}/internal/form/ReservedProperties.java`,
];

export function checkChurn({ r, root }) {
  const probe = spawnSync('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
  if (probe.status !== 0) return;
  for (const file of CHURN_FILES) {
    const map = destructiveChanges(root, file);
    if (map === null) continue;
    const removed = map.get(file) ?? 0;
    if (removed === 0) r.ok(`Churn: ${base(file)} has additions only`);
    else {
      r.fail(`Churn: ${base(file)} has ${removed} removed/changed line(s). Shared registries take additions only`, {
        file,
        action: `run \`git checkout -p -- ${file}\` and keep only your added lines. Do not run the Maven formatter on this file`,
      });
    }
  }
}

function checkEditorJs({ p, r, root }) {
  const jsDir = join(p.editorDir, 'js');
  if (!existsSync(jsDir)) {
    r.warn('Editor clientlib: no js/ folder. Skip only if the dialog needs no editor script');
    return;
  }
  const js = readdirSync(jsDir).filter((f) => f.endsWith('.js'));
  if (!js.length) return;
  if (js.includes('editDialog.js')) r.ok('Editor clientlib: JS is named editDialog.js');
  else {
    r.fail(`Editor clientlib: JS is named ${js.join(', ')}; every component names it editDialog.js`, {
      file: `${p.editorDir.slice(root.length + 1)}/js`,
      action: `rename ${js[0]} to editDialog.js and update clientlibs/editor/js.txt`,
    });
  }
  const manifest = text(join(p.editorDir, 'js.txt'));
  if (manifest !== null && !manifest.includes('editDialog.js') && js.includes('editDialog.js')) {
    r.fail('Editor clientlib: js.txt does not list editDialog.js', { file: `${p.editorDir.slice(root.length + 1)}/js.txt`, action: 'add editDialog.js under #base=js' });
  }
}

export function checkStructure({ p, r, name, root, sibling: requested, state }) {
  const sibling = pickSibling(name, root, requested);
  if (!sibling) {
    r.warn(requested ? `Sibling '${requested}' not found; sibling checks skipped` : 'No reference sibling found; sibling checks skipped');
    return;
  }
  const f = siblingFacts(root, sibling);
  state.sibling = sibling;
  r.info(`Reference sibling: ${sibling} (${f.dir ? f.dir.slice(root.length + 1) : 'n/a'})`);

  // _cq_template.xml: component and example proxy
  if (f.hasCqTemplate) {
    if (existsSync(p.template)) r.ok('_cq_template.xml: present in component');
    else r.fail('_cq_template.xml: MISSING in component. A dropped component gets no default title or fieldType', { file: p.template.slice(root.length + 1), action: `copy ${sibling}/v1/${sibling}/_cq_template.xml and set jcr:title and fieldType` });
    const sibEx = join(root, 'examples/ui.apps/src/main/content/jcr_root/apps/forms-components-examples/components/form', sibling, '_cq_template.xml');
    if (existsSync(sibEx)) {
      if (existsSync(p.exampleTemplate)) r.ok('_cq_template.xml: present in examples proxy');
      else r.fail('_cq_template.xml: MISSING in examples proxy component', { file: p.exampleTemplate.slice(root.length + 1), action: `copy ${sibEx.slice(root.length + 1)} and adjust` });
    }
  }

  checkEditorJs({ p, r, root });

  // Shared registries: required only where the sibling is registered
  for (const reg of f.registries) {
    if (!reg.present || !reg.hit) continue;
    const content = text(reg.file);
    if (content && reg.pattern(name).test(content)) {
      r.ok(`Registry: ${reg.label} lists '${name}'`);
    } else {
      const msg = `Registry: ${reg.label} has no entry for '${name}' (sibling '${sibling}' is there at line ${reg.hit.line})`;
      const fix = { file: reg.file.slice(root.length + 1), action: reg.hint(name, reg.hit), sibling_line: reg.hit.text };
      if (reg.level === 'fail') r.fail(msg, fix);
      else r.warn(msg, fix);
    }
  }

  // Constraint messages: every ./<x>Message the sibling pairs must be paired here when ./<x> exists
  const dialog = text(p.dialog);
  if (dialog) {
    for (const x of f.messagePairs) {
      if (new RegExp(`name="\\./${x}"`).test(dialog) && !new RegExp(`name="\\./${x}Message"`).test(dialog)) {
        r.warn(`Dialog: ./${x} has no ./${x}Message field (sibling '${sibling}' pairs them)`, {
          file: p.dialog.slice(root.length + 1),
          action: `add a ./${x}Message textfield next to ./${x}, copying the one in ${sibling}'s dialog`,
        });
      }
    }
  }

  // Exporter fixtures: variants the sibling has that are not component-specific names
  const variants = f.exporterFixtures
    .map((n) => n.replace(`exporter-${sibling}`, '').replace(/\.json$/, ''))
    .filter((v) => ['-customized', '-disabled', '-without-fieldtype'].includes(v));
  for (const v of variants) {
    const target = join(p.testDir, `exporter-${name}${v}.json`);
    if (!existsSync(target)) {
      r.warn(`Exporter fixture: exporter-${name}${v}.json missing (sibling '${sibling}' has exporter-${sibling}${v}.json)`, {
        file: target.slice(root.length + 1),
        action: `add a fixture and a test that loads it, modelled on ${sibling}'s ${v.slice(1)} test`,
      });
    }
  }

  // Test depth relative to sibling
  const mine = (text(p.testClass)?.match(/@Test\b/g) ?? []).length;
  if (f.testCount >= 10 && mine > 0 && mine < Math.ceil(f.testCount / 4)) {
    r.warn(`Test depth: ${mine} @Test method(s) vs ${f.testCount} in ${sibling}. Cover defaults, each property, invalid input, readOnly/disabled and exporter variants`);
  } else if (mine > 0) r.ok(`Test depth: ${mine} @Test method(s) (sibling ${f.testCount})`);

  // Optional structure: information only
  const optional = [];
  if (f.hasDesignDialog && !existsSync(join(p.ui, '_cq_design_dialog/.content.xml'))) optional.push('_cq_design_dialog (policy dialog; add only if the component has policy-level options)');
  if (f.hasGroupFiles && !existsSync(join(root, p.ui.slice(root.length + 1).split('/v1/')[0], '.content.xml'))) optional.push('group-level <name>/.content.xml and v1/.content.xml (sibling-style folder node; optional)');
  for (const o of optional) r.info(`Optional, not in this component: ${o}`);
}
