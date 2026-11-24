import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const JAVA = 'bundles/af-core/src/main/java/com/adobe/cq/forms/core/components';
export const COMPONENTS = 'ui.af.apps/src/main/content/jcr_root/apps/core/fd/components/form';
export const RUNTIME_ALL = 'ui.af.apps/src/main/content/jcr_root/apps/core/fd/af-clientlibs/core-forms-components-runtime-all/.content.xml';
export const RUNTIME_ALL_XFA = 'ui.af.apps/src/main/content/jcr_root/apps/core/fd/af-clientlibs/core-forms-components-runtime-all-xfa/.content.xml';
export const EXAMPLE_COMPONENTS = 'examples/ui.apps/src/main/content/jcr_root/apps/forms-components-examples/components/form';
export const EXAMPLE_LIBRARY = 'examples/ui.content/src/main/content/jcr_root/content/core-components-examples/library/adaptive-form';
export const FORMS_CONSTANTS_JS = 'ui.tests/test-module/libs/commons/formsConstants.js';
export const TEST_RESOURCES = 'bundles/af-core/src/test/resources/form';
export const TEST_JAVA = 'bundles/af-core/src/test/java/com/adobe/cq/forms/core/components/internal/models/v1/form';

export const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const text = (file) => (file && existsSync(file) ? readFileSync(file, 'utf8') : null);
export const base = (file) => file.split('/').pop();

export function pascalName(name, root) {
  const dir = join(root, JAVA, 'models/form');
  if (existsSync(dir)) {
    const hit = readdirSync(dir).find((f) => f.endsWith('.java') && f.slice(0, -5).toLowerCase() === name);
    if (hit) return hit.slice(0, -5);
  }
  return name[0].toUpperCase() + name.slice(1);
}

export function paths(name, root) {
  const pascal = pascalName(name, root);
  const ui = join(root, COMPONENTS, `${name}/v1/${name}`);
  return {
    name,
    root,
    pascal,
    bem: `cmp-adaptiveform-${name}`,
    iface: join(root, JAVA, `models/form/${pascal}.java`),
    impl: join(root, JAVA, `internal/models/v1/form/${pascal}Impl.java`),
    constants: join(root, JAVA, 'internal/form/FormConstants.java'),
    testClass: join(root, TEST_JAVA, `${pascal}ImplTest.java`),
    testDir: join(root, TEST_RESOURCES, name),
    ui,
    htl: join(ui, `${name}.html`),
    renderer: join(ui, `${name}.js`),
    componentXml: join(ui, '.content.xml'),
    dialog: join(ui, '_cq_dialog/.content.xml'),
    template: join(ui, '_cq_template.xml'),
    siteClientlib: join(ui, 'clientlibs/site/.content.xml'),
    jsTxt: join(ui, 'clientlibs/site/js.txt'),
    cssTxt: join(ui, 'clientlibs/site/css.txt'),
    viewJs: join(ui, `clientlibs/site/js/${name}view.js`),
    less: join(ui, `clientlibs/site/css/${name}.less`),
    css: join(ui, `clientlibs/site/css/${name}view.css`),
    editorDir: join(ui, 'clientlibs/editor'),
    exampleProxy: join(root, EXAMPLE_COMPONENTS, `${name}/.content.xml`),
    exampleTemplate: join(root, EXAMPLE_COMPONENTS, `${name}/_cq_template.xml`),
    exampleContent: join(root, EXAMPLE_LIBRARY, `${name}/.content.xml`),
  };
}
