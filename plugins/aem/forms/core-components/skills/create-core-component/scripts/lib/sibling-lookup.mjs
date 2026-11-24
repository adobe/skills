import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  COMPONENTS, JAVA, RUNTIME_ALL, RUNTIME_ALL_XFA, EXAMPLE_COMPONENTS, EXAMPLE_LIBRARY,
  FORMS_CONSTANTS_JS, TEST_RESOURCES, TEST_JAVA, escapeRe, text, pascalName,
} from './repo-helpers.mjs';

export const SIBLING_PREFERENCE = ['numberinput', 'textinput', 'datepicker', 'emailinput', 'telephoneinput', 'dropdown', 'checkboxgroup', 'panelcontainer', 'text'];

const extendsOf = (src) => src?.match(/\binterface\s+\w+\s+extends\s+([\w.]+)/)?.[1] ?? null;

export function siblingExists(root, name) {
  return existsSync(join(root, COMPONENTS, `${name}/v1/${name}/.content.xml`))
    || existsSync(join(root, COMPONENTS, `${name}/v2/${name}/.content.xml`));
}

export function siblingVersionDir(root, name) {
  for (const v of ['v1', 'v2', 'v3']) {
    const dir = join(root, COMPONENTS, `${name}/${v}/${name}`);
    if (existsSync(join(dir, '.content.xml'))) return dir;
  }
  return null;
}

export function pickSibling(name, root, requested = null) {
  if (requested) return siblingExists(root, requested) ? requested : null;
  const mine = extendsOf(text(join(root, JAVA, `models/form/${pascalName(name, root)}.java`)));
  const candidates = SIBLING_PREFERENCE.filter((s) => s !== name && siblingExists(root, s));
  if (mine) {
    const same = candidates.find((s) => extendsOf(text(join(root, JAVA, `models/form/${pascalName(s, root)}.java`))) === mine);
    if (same) return same;
  }
  return candidates[0] ?? null;
}

const listFiles = (dir) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
    ? listFiles(join(dir, e.name)).map((f) => `${e.name}/${f}`)
    : [e.name]));
};

export function lineOf(content, needle) {
  const lines = content.split('\n');
  const idx = lines.findIndex((l) => (needle instanceof RegExp ? needle.test(l) : l.includes(needle)));
  return idx < 0 ? null : { line: idx + 1, text: lines[idx].trim() };
}

// Registries that list components. Matched on the sibling, so a registry the sibling is not in is never demanded.
export function registries(root) {
  return [
    {
      id: 'formsConstants', file: join(root, FORMS_CONSTANTS_JS), level: 'fail', label: 'ui.tests formsConstants.js',
      pattern: (n) => new RegExp(`"form${escapeRe(n)}"\\s*:`),
      hint: (n, sib) => `add a line next to the '${sib.text}' entry, same shape, for 'form${n}' -> '/apps/forms-components-examples/components/form/${n}'`,
    },
    {
      id: 'examplesIndex', file: join(root, EXAMPLE_LIBRARY, '.content.xml'), level: 'fail', label: 'examples library index',
      pattern: (n) => new RegExp(`<${escapeRe(n)}\\s*/>`),
      hint: (n) => `add '<${n}/>' next to its siblings in the examples library index`,
    },
    {
      id: 'runtimeAllXfa', file: join(root, RUNTIME_ALL_XFA), level: 'warn', label: 'runtime-all-xfa embed',
      pattern: (n) => new RegExp(`core\\.forms\\.components\\.${escapeRe(n)}\\.v\\d+\\.runtime`, 'i'),
      hint: (n) => `if the component should work in XFA forms, add 'core.forms.components.${n}.v1.runtime' to the embed list (the sibling is there)`,
    },
  ];
}

export function mentionedOutside(root, sibling) {
  const ownDirs = [
    `${COMPONENTS}/${sibling}/`, `${EXAMPLE_COMPONENTS}/${sibling}/`, `${EXAMPLE_LIBRARY}/${sibling}/`,
    `${TEST_RESOURCES}/${sibling}/`, `ui.tests/test-module/specs/${sibling}/`,
  ];
  const own = (f) => ownDirs.some((d) => f.startsWith(d)) || f.toLowerCase().includes(`${sibling}impl`) || f.toLowerCase().endsWith(`/${sibling}.java`);
  const run = spawnSync('git', ['-C', root, 'grep', '-n', '-i', '-I', '-F', sibling, '--', '.', ':!*.json', ':!package-lock.json', ':!*.lock'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0 && !run.stdout) return null;
  const byFile = new Map();
  for (const row of run.stdout.split('\n').filter(Boolean)) {
    const m = row.match(/^([^:]+):(\d+):(.*)$/);
    if (!m || own(m[1])) continue;
    if (!byFile.has(m[1])) byFile.set(m[1], []);
    byFile.get(m[1]).push({ line: +m[2], text: m[3].trim().slice(0, 160) });
  }
  return byFile;
}

export function siblingFacts(root, sibling) {
  const dir = siblingVersionDir(root, sibling);
  const pascal = pascalName(sibling, root);
  const testsDir = join(root, TEST_RESOURCES, sibling);
  const implTest = text(join(root, TEST_JAVA, `${pascal}ImplTest.java`));
  const dialog = dir ? text(join(dir, '_cq_dialog/.content.xml')) : null;
  return {
    sibling,
    dir,
    tree: dir ? listFiles(dir) : [],
    hasCqTemplate: !!dir && existsSync(join(dir, '_cq_template.xml')),
    hasDesignDialog: !!dir && existsSync(join(dir, '_cq_design_dialog/.content.xml')),
    hasGroupFiles: existsSync(join(root, COMPONENTS, `${sibling}/.content.xml`)),
    exporterFixtures: existsSync(testsDir) ? readdirSync(testsDir).filter((f) => /^exporter-.*\.json$/.test(f)) : [],
    testCount: implTest ? (implTest.match(/@Test\b/g) ?? []).length : 0,
    messagePairs: dialog ? [...dialog.matchAll(/name="\.\/(\w+)Message"/g)].map((m) => m[1]) : [],
    registries: registries(root).map((r) => {
      const content = text(r.file);
      return { ...r, hit: content ? lineOf(content, r.pattern(sibling)) : null, present: content !== null };
    }),
    embedsInRuntimeAll: (text(join(root, RUNTIME_ALL)) ?? '').toLowerCase().includes(`core.forms.components.${sibling}.`),
  };
}
