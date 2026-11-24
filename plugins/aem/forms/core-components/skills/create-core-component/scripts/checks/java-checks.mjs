import { join } from 'node:path';
import { escapeRe, text } from '../lib/repo-helpers.mjs';

export function checkJava({ p, r, name }) {
  r.exists(p.iface, 'Java interface');
  r.exists(p.impl, 'Java implementation');

  const constantsText = text(p.constants);
  if (constantsText !== null) {
    if (new RegExp(`RT_FD_FORM_\\w+\\s*=\\s*.*"${escapeRe(name)}/v\\d+/${escapeRe(name)}"`).test(constantsText)) {
      r.ok('FormConstants: resource type constant registered');
    } else {
      r.fail(`FormConstants: no constant found matching resource type pattern '${name}/vN/${name}'`);
    }
  }

  const ifaceText = text(p.iface);
  r.contains(ifaceText, '@ConsumerType', 'Interface: @ConsumerType annotation');
  r.contains(ifaceText, 'extends', 'Interface: extends a base interface');
  r.contains(ifaceText, 'Copyright', 'Interface: copyright header');

  const implText = text(p.impl);
  r.contains(implText, '@Model', 'Impl: @Model annotation');
  r.contains(implText, '@Exporter', 'Impl: @Exporter annotation');
  r.contains(implText, 'SlingHttpServletRequest.class', 'Impl: SlingHttpServletRequest adaptable');
  r.contains(implText, 'Resource.class', 'Impl: Resource adaptable');
  r.contains(implText, 'ComponentExporter.class', 'Impl: ComponentExporter adapter');
  r.contains(implText, 'getFieldType', 'Impl: getFieldType() override');
  r.contains(implText, 'Copyright', 'Impl: copyright header');
  if (implText?.includes('@ValueMapValue')) {
    if (implText.includes('OPTIONAL')) r.ok('Impl: @ValueMapValue uses OPTIONAL injection strategy');
    else r.warn('Impl: @ValueMapValue found without explicit OPTIONAL injection strategy');
  }
  if (implText && /@PostConstruct/.test(implText) && /throw\s+new\s/.test(implText)) {
    r.warn('Impl: `throw new` in a model with @PostConstruct. A bad authored value must not stop the component from rendering; parse leniently (e.g. ComponentUtils.parseNumber), return null or the default');
  }
}

export function checkTestFiles({ p, r, name }) {
  r.exists(p.testClass, 'Unit test class');
  r.exists(join(p.testDir, 'test-content.json'), 'Test content JSON');
  r.exists(join(p.testDir, `exporter-${name}.json`), 'Exporter JSON');
}
