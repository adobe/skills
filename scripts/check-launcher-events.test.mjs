import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLauncherDoc, JCR_EVENTS } from './check-launcher-events.mjs';

test('event constants match the JCR spec', () => {
  assert.deepEqual(JCR_EVENTS, {
    NODE_ADDED: 1,
    NODE_REMOVED: 2,
    PROPERTY_ADDED: 4,
    PROPERTY_REMOVED: 8,
    PROPERTY_CHANGED: 16,
    NODE_MOVED: 32,
    PERSIST: 64,
  });
});

test('flags a value paired with the wrong constant', () => {
  const text = '| `2` | `Event.NODE_MODIFIED` | Node properties changed |';
  const findings = checkLauncherDoc(text, 'a.md');
  assert.ok(findings.some((f) => f.rule === 'stale-constant' && f.line === 1));
});

test('flags NODE_MODIFIED presented as a constant', () => {
  const findings = checkLauncherDoc('NODE_MODIFIED on asset properties', 'b.md');
  assert.ok(findings.some((f) => f.rule === 'node-modified'));
});

test('allows an explicit note that NODE_MODIFIED does not exist', () => {
  const findings = checkLauncherDoc('There is no `NODE_MODIFIED` constant in `javax.jcr.observation.Event`.', 'c.md');
  assert.deepEqual(findings, []);
});

test('accepts the corrected table rows', () => {
  const rows = [
    '| `1` | `Event.NODE_ADDED` | A node was created |',
    '| `2` | `Event.NODE_REMOVED` | A node was deleted |',
    '| `4` | `Event.PROPERTY_ADDED` | A property was added |',
    '| `8` | `Event.PROPERTY_REMOVED` | A property was removed |',
    '| `16` | `Event.PROPERTY_CHANGED` | A property value changed |',
    '| `32` | `Event.NODE_MOVED` | A node was moved |',
    '| `64` | `Event.PERSIST` | A persist-branch event |',
  ];
  assert.deepEqual(checkLauncherDoc(rows.join('\n'), 'd.md'), []);
});

test('checkLauncherDoc flags an XML eventType paired with a wrong constant name', () => {
  const bad = '<cq:EventListener path="." eventType="{Long}2" ignoreExisting="false"> <!-- NODE_MODIFIED -->';
  const findings = checkLauncherDoc(bad, 'x.md');
  assert.ok(findings.some((f) => f.rule === 'stale-constant' && f.detail.includes('value 2 is NODE_REMOVED')), 'expected stale-constant finding');
});

test('checkLauncherDoc accepts a correct XML eventType and constant pair', () => {
  const ok = 'eventType="{Long}16" <!-- PROPERTY_CHANGED -->';
  assert.deepEqual(checkLauncherDoc(ok, 'x.md'), []);
});
test('flags the modification template when eventType disagrees with its marker', () => {
  const xml = [
    '<!-- launcher-event: expect 16 (PROPERTY_CHANGED) -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}2"',
    '    description="Request review whenever site page content is modified"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-template-event' && f.detail.includes('eventType 2')), 'expected launcher-template-event finding');
});

test('accepts the modification template whose eventType matches its marker', () => {
  const xml = [
    '<!-- launcher-event: expect 16 (PROPERTY_CHANGED) -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}16"',
    '    description="Request review whenever site page content is modified"/>',
  ].join('\n');
  assert.deepEqual(checkLauncherDoc(xml, 'launcher.md'), []);
});

test('flags a deletion example whose inline NODE_REMOVED label is paired with 4', () => {
  const xml = 'eventType="{Long}4" <!-- NODE_REMOVED only -->';
  const findings = checkLauncherDoc(xml, 'patterns.md');
  assert.ok(findings.some((f) => f.rule === 'stale-constant' && f.detail.includes('value 4 is PROPERTY_ADDED')));
});


test('flags array-typed runModes documentation and bracketed XML values', () => {
  const findings = checkLauncherDoc(['| runModes | String[] | Restrict run mode |', 'runModes="[author]"'].join('\n'), 'run-modes.md');
  assert.ok(findings.some((f) => f.rule === 'runmodes-type'));
  assert.ok(findings.some((f) => f.rule === 'runmodes-format'));
});

test('flags a deletion launcher template whose eventType disagrees with its marker', () => {
  const xml = [
    '<!-- launcher-event: expect 2 (NODE_REMOVED) -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}16"',
    '    description="Request cleanup whenever a site page is removed"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-template-event' && f.detail.includes('eventType 16')), 'expected launcher-template-event finding');
});

test('accepts separate deletion and modification launcher templates', () => {
  const xml = [
    '<!-- launcher-event: expect 2 (NODE_REMOVED) -->',
    '<jcr:root jcr:primaryType="cq:WorkflowLauncher" eventType="{Long}2" description="Page removed"/>',
    '<!-- launcher-event: expect 16 (PROPERTY_CHANGED) -->',
    '<jcr:root jcr:primaryType="cq:WorkflowLauncher" eventType="{Long}16" description="Page modified"/>',
  ].join('\n');
  assert.deepEqual(checkLauncherDoc(xml, 'launcher.md'), []);
});

test('ignores the free-text description when a template pins its event', () => {
  const xml = [
    '<!-- launcher-event: expect 1 (NODE_ADDED) -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}1"',
    '    description="Start editorial review when an asset is uploaded"/>',
  ].join('\n');
  assert.deepEqual(checkLauncherDoc(xml, 'launcher.md'), []);
});

test('flags a reworded modification template whose eventType slipped to 2', () => {
  const xml = [
    '<!-- launcher-event: expect 16 (PROPERTY_CHANGED) -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}2"',
    '    description="Request review whenever site page content changes"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-template-event'), 'expected launcher-template-event finding');
});

test('flags a launcher template with no event marker', () => {
  const xml = [
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}16"',
    '    description="Request review whenever site page content is modified"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-template-marker'), 'expected launcher-template-marker finding');
});

test('flags a marker whose constant name disagrees with its value', () => {
  const xml = [
    '<!-- launcher-event: expect 2 (PROPERTY_CHANGED) -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}2"',
    '    description="Request cleanup whenever a site page is removed"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'stale-constant' && f.detail.includes('value 2 is NODE_REMOVED')), 'expected stale-constant finding');
});

test('flags a marker value that is not a JCR observation event', () => {
  const xml = [
    '<!-- launcher-event: expect 99 (NODE_ADDED) -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}99"',
    '    description="Start review"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-template-marker' && f.detail.includes('99')), 'expected launcher-template-marker finding');
});

test('flags a marker that does not name the constant', () => {
  const xml = [
    '<!-- launcher-event: expect 16 -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}16"',
    '    description="Request review whenever site page content is modified"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-template-marker'), 'expected launcher-template-marker finding');
});

test('does not associate a marker separated from the template by prose', () => {
  const xml = [
    '<!-- launcher-event: expect 16 (PROPERTY_CHANGED) -->',
    '',
    'Some prose between the marker and the template.',
    '',
    '<jcr:root',
    '    eventType="{Long}16"',
    '    description="Request review"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-template-marker'), 'expected launcher-template-marker finding');
});

test('skips a jcr:root template without an eventType', () => {
  const xml = '<jcr:root jcr:primaryType="cq:WorkflowLauncher" enabled="{Boolean}false"/>';
  assert.deepEqual(checkLauncherDoc(xml, 'guardrails.md'), []);
});

test('flags a delete snippet whose eventType is not a launcher trigger value', () => {
  const xml = 'eventType="{Long}17"    <!-- NODE_REMOVED only -->';
  const findings = checkLauncherDoc(xml, 'patterns.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-event-type' && f.detail.includes('17')), 'expected launcher-event-type finding');
});

test('accepts the three launcher trigger values in attribute form', () => {
  const xml = [
    'eventType="{Long}1"    <!-- NODE_ADDED only -->',
    'eventType="{Long}2"    <!-- NODE_REMOVED only -->',
    'eventType="{Long}16"   <!-- PROPERTY_CHANGED only (edits) -->',
  ].join('\n');
  assert.deepEqual(checkLauncherDoc(xml, 'patterns.md'), []);
});

test('flags a launcher template whose eventType is 4 even when its marker agrees', () => {
  const xml = [
    '<!-- launcher-event: expect 4 (PROPERTY_ADDED) -->',
    '<jcr:root',
    '    jcr:primaryType="cq:WorkflowLauncher"',
    '    eventType="{Long}4"',
    '    description="Notify the editors when a page is created"/>',
  ].join('\n');
  const findings = checkLauncherDoc(xml, 'launcher.md');
  assert.ok(findings.some((f) => f.rule === 'launcher-event-type' && f.detail.includes('4')), 'expected launcher-event-type finding');
  assert.ok(findings.some((f) => f.rule === 'launcher-template-marker' && f.detail.includes('4')), 'expected launcher-template-marker finding for the marker value');
});
