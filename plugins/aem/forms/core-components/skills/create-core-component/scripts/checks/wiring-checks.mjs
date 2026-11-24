import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { escapeRe, text, RUNTIME_ALL } from '../lib/repo-helpers.mjs';

export function checkExamples({ p, r, name }) {
  r.exists(p.exampleProxy, 'Example proxy component');
  r.exists(p.exampleContent, 'Example content page');
  const proxyText = text(p.exampleProxy);
  if (proxyText !== null) {
    if (proxyText.includes(`core/fd/components/form/${name}/`)) r.ok('Example proxy: sling:resourceSuperType points to correct component');
    else r.fail(`Example proxy: sling:resourceSuperType doesn't reference '${name}'`);
    r.contains(proxyText, 'componentGroup="Core Components Examples', 'Example proxy: correct componentGroup');
  }
  const exampleText = text(p.exampleContent);
  if (exampleText !== null) {
    if (exampleText.includes('fd:version')) {
      if (exampleText.includes('xmlns:fd')) r.ok('Example content: fd namespace declared and fd:version used');
      else r.fail('Example content: fd:version used WITHOUT xmlns:fd namespace — invalid XML');
    } else r.warn('Example content: no fd:version attribute — may be needed for form container');
    r.contains(exampleText, 'guideContainer', 'Example content: guideContainer present');
  }
}

export function checkTests({ p, r, name, root, t }) {
  const testText = text(p.testClass);
  r.contains(testText, '@ExtendWith(AemContextExtension.class)', 'Test: @ExtendWith(AemContextExtension)');
  r.contains(testText, 'FormsCoreComponentTestContext.newAemContext()', 'Test: uses FormsCoreComponentTestContext');
  r.contains(testText, 'testFieldType', 'Test: tests getFieldType()', {
    file: p.testClass.slice(root.length + 1),
    action: 'add a testFieldType() method asserting getFieldType(), as in the sibling test',
  });
  r.contains(testText, 'testJSONExport', 'Test: tests JSON export');
  const contentText = text(join(p.testDir, 'test-content.json'));
  if (contentText !== null) {
    if (contentText.includes(`core/fd/components/form/${name}/`)) r.ok('Test content JSON: sling:resourceType matches component');
    else r.fail(`Test content JSON: sling:resourceType doesn't reference '${name}'`);
    r.contains(contentText, '"fieldType"', 'Test content JSON: fieldType property present');
  }
  t.testText = testText;
}

export function checkWiring({ p, r, name, root, t }) {
  const pomText = text(join(root, 'ui.af.apps/pom.xml'));
  if (pomText === null) r.warn('ui.af.apps/pom.xml not found — wiring check skipped');
  else if (new RegExp(`<replace[^>]*form/${escapeRe(name)}/[^>]*token="\\.core-adaptiveform"`).test(pomText)) r.ok('pom.xml: component group token replace present');
  else {
    r.fail(`pom.xml: no <replace token=".core-adaptiveform"> line for form/${name}/ in ui.af.apps/pom.xml`, {
      file: 'ui.af.apps/pom.xml',
      action: `add <replace file="target/jcr_root/libs/core/fd/components/form/${name}/v1/${name}/.content.xml" token=".core-adaptiveform" value="Core Adaptive Form" /> next to the existing ones`,
    });
  }

  const runtimeText = text(join(root, RUNTIME_ALL));
  const category = t.clientlibText?.match(/categories="\[([^\]]+)\]"/)?.[1].split(',')[0].trim();
  if (runtimeText === null) r.warn('core-forms-components-runtime-all/.content.xml not found — wiring check skipped');
  else if (category) {
    if (runtimeText.includes(category)) r.ok(`runtime-all: embed contains '${category}'`);
    else {
      r.fail(`runtime-all: '${category}' missing from the embed list of core-forms-components-runtime-all`, {
        file: RUNTIME_ALL,
        action: `append '${category}' to the embed="[...]" list`,
      });
    }
  }
  r.exists(join(p.ui, 'README.md'), 'Component README.md', {
    file: join(p.ui, 'README.md').slice(root.length + 1),
    action: 'copy the sibling README.md and adapt: properties, BEM block, version, extending the component',
  });
  const specs = join(root, `ui.tests/test-module/specs/${name}`);
  if (existsSync(specs) && readdirSync(specs).some((f) => f.endsWith('.cy.js'))) r.ok('Cypress spec present');
  else r.fail(`Cypress spec: expected ui.tests/test-module/specs/${name}/*.cy.js`);
}
