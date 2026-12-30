import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from '../lib/repo-helpers.mjs';

export function checkMarkup({ p, r, t }) {
  r.exists(p.componentXml, 'Component definition (.content.xml)');
  r.exists(p.htl, 'HTL template');
  r.exists(p.renderer, 'Renderer JS');
  r.exists(p.dialog, 'Author dialog');

  const { htlText, bem } = t;
  if (htlText !== null) {
    for (const attr of ['is', 'visible', 'enabled', 'required', 'readonly', 'data-layer', 'adaptiveformcontainer-path']) {
      r.contains(htlText, `data-cmp-${attr}=`, `HTL: data-cmp-${attr} attribute`);
    }
    const shared = htlText + (text(p.renderer) ?? '');
    for (const [label, file] of [['label', 'label.html'], ['errorMessage', 'errorMessage.html'],
      ['shortDescription', 'shortDescription.html'], ['longDescription', 'longDescription.html'],
      ['questionMark', 'questionMark.html']]) {
      if (shared.includes(file)) r.ok(`HTL/JS: uses shared ${label} template`);
      else r.fail(`HTL/JS: missing shared ${label} template reference`);
    }
    if (htlText.includes(bem)) r.ok(`HTL: uses BEM block '${bem}'`);
    else r.fail(`HTL: missing BEM block '${bem}'`);
    if (htlText.includes('widget') && (htlText.includes('format=') || htlText.includes('-widget'))) r.ok('HTL: widget ID convention (componentId-widget)');
    else r.warn("HTL: could not verify widget ID convention '{componentId}-widget'");
    r.contains(htlText, 'FormStructureParser', 'HTL: uses FormStructureParser for container path');

    if (/for=|componentId=|aria-label/.test(htlText)) r.ok('A11y: widget has label linkage (label[for] or aria-label)');
    else r.fail('A11y: no label linkage found — need <label for=...> or aria-label on widget');
    if (htlText.includes(`${bem}__errormessage`) || htlText.includes('errorMessage')) r.ok('A11y: error message container present');
    else r.fail('A11y: missing error message container');
  }

  const xml = text(p.componentXml);
  if (xml !== null) {
    r.contains(xml, 'jcr:primaryType="cq:Component"', 'Component XML: jcr:primaryType=cq:Component');
    r.contains(xml, 'sling:resourceSuperType=', 'Component XML: sling:resourceSuperType defined');
    if (xml.includes('sling:resourceSuperType="core/fd/components/form/base/')) r.ok('Component XML: extends base component');
    else r.warn('Component XML: does not directly extend base — verify inheritance chain');
    r.contains(xml, 'componentGroup=', 'Component XML: componentGroup defined');
  }

  const dialogText = text(p.dialog);
  if (dialogText !== null) {
    r.contains(dialogText, 'sling:resourceType="cq/gui/components/authoring/dialog"', 'Dialog: correct resourceType');
    r.contains(dialogText, 'trackingFeature=', 'Dialog: trackingFeature defined', {
      file: '_cq_dialog/.content.xml',
      action: `add trackingFeature="core-components:adaptiveform-${p.name}:v1" on the dialog root node (copy the form from the sibling dialog)`,
    });
    if (dialogText.includes('extraClientlibs=')) r.ok('Dialog: extraClientlibs defined for editor JS');
    else r.warn("Dialog: no extraClientlibs — editor-specific JS won't load");
    if (dialogText.includes('core/fd/components/form/base/')) r.ok('Dialog: includes base dialog fields');
    else r.warn('Dialog: no base dialog includes found — verify help/accessibility tabs');
  }
}

export function checkClientlibs({ p, r, t }) {
  const { bem, viewText, clientlibText } = t;
  r.exists(p.siteClientlib, 'Site clientlib definition');
  r.exists(p.jsTxt, 'js.txt manifest');
  r.exists(p.cssTxt, 'css.txt manifest');
  r.exists(p.viewJs, 'Client-side view JS');
  if (t.style) r.ok(`Stylesheet: ${t.style.split('/').pop()}`);
  else r.fail(`Stylesheet: MISSING — expected ${p.name}.less or ${p.name}view.css`);
  r.exists(join(p.editorDir, '.content.xml'), 'Editor clientlib definition');

  if (viewText !== null) {
    for (const method of ['getWidget', 'getLabel', 'getErrorDiv', 'getDescription', 'getTooltipDiv', 'getQuestionMarkDiv']) {
      if (viewText.includes(method)) r.ok(`A11y JS: ${method}() implemented`);
      else r.fail(`A11y JS: ${method}() MISSING — required by all view classes`);
    }
    if (viewText.includes('setActive') && viewText.includes('setInactive')) r.ok('A11y JS: setActive()/setInactive() focus management');
    else r.warn('A11y JS: setActive()/setInactive() not found — verify focus management in setModel()');
    if (viewText.includes('setModelValue') || viewText.includes('updateValue')) r.ok('A11y JS: value synchronization (setModelValue/updateValue)');
    else r.warn('A11y JS: no value sync found (setModelValue or updateValue)');
    if (/throw\s+new\s+Error/.test(viewText)) {
      r.warn('View JS: `throw new Error` in view code. An exception here breaks form initialisation; log with console.warn and fall back to a safe value');
    }
  }
  const styleText = t.style ? text(t.style) : null;
  if (styleText !== null) {
    if (styleText.includes(':focus')) r.ok('A11y CSS: :focus styles defined');
    else r.warn('A11y CSS: no :focus styles — ensure visible focus indicator (WCAG 2.4.7)');
    if (styleText.includes('aria-invalid')) r.ok('A11y CSS: aria-invalid error styling');
    else r.warn('A11y CSS: no [aria-invalid] styling — consider adding error state styles');
  }

  if (clientlibText !== null) {
    if (clientlibText.toLowerCase().includes(`core.forms.components.${p.name}`)) r.ok('Site clientlib: category follows naming convention');
    else r.fail(`Site clientlib: expected category containing 'core.forms.components.${p.name}'`);
    if (clientlibText.includes('core.forms.components.runtime.base')) r.ok('Site clientlib: depends on runtime.base');
    else r.warn('Site clientlib: missing dependency on core.forms.components.runtime.base');
    r.contains(clientlibText, 'allowProxy="{Boolean}true"', 'Site clientlib: allowProxy enabled');
  }
  r.contains(text(p.jsTxt), '#base=js', 'js.txt: has #base=js directive');
  r.contains(text(p.cssTxt), '#base=css', 'css.txt: has #base=css directive');
  if (viewText !== null) {
    r.contains(viewText, 'FormView.Utils.setupField', 'View JS: registers via FormView.Utils.setupField');
    r.contains(viewText, /static\s+IS\s+=/, 'View JS: static IS property defined');
    r.contains(viewText, /static\s+bemBlock\s+=/, 'View JS: static bemBlock property defined');
    r.contains(viewText, /static\s+selectors\s+=/, 'View JS: static selectors defined', {
      file: `${p.name}view.js`,
      action: "add `static selectors = { self: \"[data-\" + this.NS + '-is=\"' + this.IS + '\"]' };` as in the sibling view class",
    });
    if (viewText.includes(`'${bem}'`) || viewText.includes(`"${bem}"`)) r.ok(`View JS: BEM block matches '${bem}'`);
    else r.fail(`View JS: BEM block mismatch — expected '${bem}'`);
  }

  const bemFiles = [p.htl, p.viewJs, t.style, join(p.ui, '_cq_styleConfig/.content.xml'), p.renderer]
    .filter((f) => f && existsSync(f))
    .map((f) => [f.split('/').pop(), readFileSync(f, 'utf8')]);
  for (const el of ['__widget', '__label', '__errormessage', '__shortdescription', '__longdescription', '__questionmark', '__label-container']) {
    const full = `${bem}${el}`;
    const found = bemFiles.filter(([, c]) => c.includes(full) || (c.includes(el) && c.includes(bem))).map(([n]) => n);
    if (found.length) r.ok(`BEM: '${full}' found in ${found.join(', ')}`);
    else if (['__widget', '__label', '__errormessage'].includes(el)) r.fail(`BEM: '${full}' not found in any file — required element`);
    else r.warn(`BEM: '${full}' not found — may be handled by shared templates`);
  }
}
