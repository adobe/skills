// Checks the workflow-launcher docs against the JCR observation event constants from
// javax.jcr.observation.Event (JCR 2.0 spec / Sling observation types):
//
//   NODE_ADDED = 1, NODE_REMOVED = 2, PROPERTY_ADDED = 4, PROPERTY_REMOVED = 8,
//   PROPERTY_CHANGED = 16, NODE_MOVED = 32, PERSIST = 64
//
// There is no NODE_MODIFIED constant. Docs that label 2 as "NODE_MODIFIED" or pair a
// wrong constant with a value silently teach launchers that never fire on edits.
//
// Rules:
//   stale-constant  a table row, inline mapping or event marker pairs a value with the wrong constant
//   node-modified   "NODE_MODIFIED" presented as a JCR Event constant (any value)
//   runmodes-type   runModes documented as String[] instead of a single String
//   runmodes-format runModes written as a bracketed array, e.g. runModes="[author]"
//   launcher-template-marker  an event-triggering launcher template lacks a well-formed event marker
//   launcher-template-event   a launcher template's eventType disagrees with its event marker
//   launcher-event-type       a launcher's eventType attribute or marker is outside the values a launcher fires on
//
// A cq:WorkflowLauncher fires only on NODE_ADDED (1), NODE_REMOVED (2) or
// PROPERTY_CHANGED (16); any other value or marker fails launcher-event-type.
//
// An event-triggering launcher template (<jcr:root> with an eventType) pins its event
// with an explicit marker directly above the template, so the check never guesses the
// trigger from the free-text description:
//
//   <!-- launcher-event: expect 16 (PROPERTY_CHANGED) -->
//   <jcr:root ... eventType="{Long}16" ... />
//
// The marker's value must equal the template's eventType and its constant name must be
// the JCR constant for that value. A <jcr:root> without an eventType is a node
// structure example, not an event template, and is skipped.
//
// Run from the repository root: node scripts/check-launcher-events.mjs [base-ref].
// With a base ref (CI passes origin/$BASE_REF) only the workflow-launchers docs the
// change touches are checked, so a PR for one plugin does not fail on another
// plugin's known debt. Without a ref the whole tree is checked. It exits 1 when a
// workflow-launchers doc breaks a rule.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isMain } from './lib/is-main.mjs';

const ROOT = process.cwd();
const SKIP = new Set(['node_modules', '.git']);
export const JCR_EVENTS = {
  NODE_ADDED: 1,
  NODE_REMOVED: 2,
  PROPERTY_ADDED: 4,
  PROPERTY_REMOVED: 8,
  PROPERTY_CHANGED: 16,
  NODE_MOVED: 32,
  PERSIST: 64,
};
const BY_VALUE = new Map(Object.entries(JCR_EVENTS).map(([name, value]) => [value, name]));
// The only JCR observation events a cq:WorkflowLauncher fires on.
const LAUNCHER_EVENT_TYPES = new Set([JCR_EVENTS.NODE_ADDED, JCR_EVENTS.NODE_REMOVED, JCR_EVENTS.PROPERTY_CHANGED]);

function walk(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP.has(entry.name)) continue;
      walk(join(dir, entry.name), found);
    } else if (entry.name.endsWith('.md')) {
      found.push(join(dir, entry.name));
    }
  }
  return found;
}

function launcherDocs(root) {
  const docs = [];
  for (const plugin of ['plugins', 'skills']) {
    const base = join(root, plugin);
    if (!existsSync(base)) continue;
    for (const file of walk(base)) {
      if (/(^|[\\/])workflow-launchers([\\/]|$)/.test(file)) docs.push(file);
    }
  }
  return docs;
}

// Findings: { file, line, rule, detail }.
export function checkLauncherDoc(text, file) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Value paired with a named constant, e.g. "`2` | `Event.NODE_MODIFIED`" or
    // "`2` = NODE_MODIFIED".
    for (const match of line.matchAll(/`([0-9]+)`\s*(?:\||=)\s*(?:`Event\.)?([A-Z_]{2,})`?/g)) {
      const [, valueText, name] = match;
      const expected = BY_VALUE.get(Number(valueText));
      if (expected && expected !== name) {
        findings.push({ file, line: i + 1, rule: 'stale-constant', detail: 'value ' + valueText + ' is ' + expected + ', not ' + name });
      }
    }
    // XML form: eventType="{Long}2" ... <!-- NODE_MODIFIED --> — the value paired with
    // a trailing constant name in the same XML attribute/comment form.
    for (const match of line.matchAll(/eventType\s*=\s*"\{Long\}([0-9]+)"[^<]*<!--\s*(?:Event\.)?([A-Z_]{2,})(?:\s+[^-]*)?-->/g)) {
      const [, valueText, name] = match;
      const expected = BY_VALUE.get(Number(valueText));
      if (expected && expected !== name) {
        findings.push({ file, line: i + 1, rule: 'stale-constant', detail: 'value ' + valueText + ' is ' + expected + ', not ' + name });
      }
    }
    if (/runModes.{0,20}String\[\]/.test(line)) {
      findings.push({ file, line: i + 1, rule: 'runmodes-type', detail: 'runModes is a single String, not String[]' });
    }
    if (/runModes="\[/.test(line)) {
      findings.push({ file, line: i + 1, rule: 'runmodes-format', detail: 'runModes uses one bare run-mode value, for example author or publish' });
    }
    // "NODE_MODIFIED" must never appear as a constant: allowed only when the line
    // explicitly says it does not exist / is not a constant.
    if (/\bNODE_MODIFIED\b/.test(line) && !/no [` ]|not a|doesn.t exist|does not exist/i.test(line)) {
      findings.push({ file, line: i + 1, rule: 'node-modified', detail: 'NODE_MODIFIED is not a JCR Event constant' });
    }
  }
  // Every eventType attribute, in a full template or a bare snippet, must be one of
  // the three values a launcher fires on.
  for (const match of text.matchAll(/eventType\s*=\s*"\{Long\}([0-9]+)"/g)) {
    if (LAUNCHER_EVENT_TYPES.has(Number(match[1]))) continue;
    const line = text.slice(0, match.index || 0).split(/\r?\n/).length;
    findings.push({ file, line, rule: 'launcher-event-type', detail: 'eventType ' + match[1] + ' is not a launcher trigger: a launcher fires only on 1 (NODE_ADDED), 2 (NODE_REMOVED) or 16 (PROPERTY_CHANGED)' });
  }
  // The marker sits directly above the template; prose between the marker and the
  // template breaks the association, so the nearest marker is the template's own.
  // The match assumes a self-closing <jcr:root ... /> template, the form every
  // launcher template in the docs uses; a root with child nodes would need rework.
  const MARKER_RE = /<!--[ \t]*launcher-event:[ \t]*expect[ \t]+([0-9]+)(?:[ \t]*\(([A-Z_]+)\))?[ \t]*-->[ \t\r\n]*$/;
  for (const match of text.matchAll(/<jcr:root\b[\s\S]*?\/>/g)) {
    const template = match[0];
    const event = template.match(/eventType="\{Long\}([0-9]+)"/);
    if (!event) continue;
    const value = Number(event[1]);
    const eventOffset = Math.max(0, template.search(/eventType=/));
    const eventLine = text.slice(0, (match.index || 0) + eventOffset).split(/\r?\n/).length;
    const marker = text.slice(0, match.index || 0).match(MARKER_RE);
    if (!marker) {
      findings.push({ file, line: eventLine, rule: 'launcher-template-marker', detail: 'launcher templates must pin their event: add a <!-- launcher-event: expect <value> (<CONSTANT>) --> marker directly above the template' });
      continue;
    }
    const markerValue = Number(marker[1]);
    if (!BY_VALUE.has(markerValue)) {
      findings.push({ file, line: eventLine, rule: 'launcher-template-marker', detail: 'the marker expects event ' + markerValue + ', which is not a JCR observation event constant' });
      continue;
    }
    if (!LAUNCHER_EVENT_TYPES.has(markerValue)) {
      findings.push({ file, line: eventLine, rule: 'launcher-template-marker', detail: 'the marker expects event ' + markerValue + ' (' + BY_VALUE.get(markerValue) + '), but a launcher fires only on 1 (NODE_ADDED), 2 (NODE_REMOVED) or 16 (PROPERTY_CHANGED)' });
      continue;
    }
    if (!marker[2]) {
      findings.push({ file, line: eventLine, rule: 'launcher-template-marker', detail: 'the launcher-event marker must name the JCR constant, for example (' + BY_VALUE.get(markerValue) + ')' });
      continue;
    }
    if (BY_VALUE.get(markerValue) !== marker[2]) {
      findings.push({ file, line: eventLine, rule: 'stale-constant', detail: 'value ' + markerValue + ' is ' + BY_VALUE.get(markerValue) + ', not ' + marker[2] });
      continue;
    }
    if (markerValue !== value) {
      findings.push({ file, line: eventLine, rule: 'launcher-template-event', detail: 'launcher template uses eventType ' + value + ' but its marker expects ' + markerValue + ' (' + BY_VALUE.get(markerValue) + ')' });
    }
  }
  return findings;
}

export function checkLauncherEvents(root = ROOT, base = null) {
  let docs = launcherDocs(root);
  if (base) {
    const changed = execFileSync('git', ['diff', '--name-only', base + '...HEAD', '--', '*.md'],
      { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    const touched = new Set(changed.map((f) => relative(root, join(root, f))));
    docs = docs.filter((file) => touched.has(relative(root, file)));
  }
  const findings = [];
  for (const file of docs.sort()) {
    findings.push(...checkLauncherDoc(readFileSync(file, 'utf8'), relative(root, file)));
  }
  return findings;
}

if (isMain(import.meta.url)) {
  const base = process.argv[2] || null;
  const findings = checkLauncherEvents(ROOT, base);
  if (findings.length === 0) {
    console.log('check-launcher-events: OK — workflow-launcher docs match the JCR event constants' + (base ? ' (changed vs ' + base + ')' : ''));
  } else {
    for (const f of findings) console.error(f.file + ':' + f.line + ': [' + f.rule + '] ' + f.detail);
    console.error('check-launcher-events: ' + findings.length + ' finding(s)');
    process.exit(1);
  }
}
