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
//   stale-constant  a table row or inline mapping pairs a value with the wrong constant
//   node-modified   "NODE_MODIFIED" presented as a JCR Event constant (any value)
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
    // "NODE_MODIFIED" must never appear as a constant: allowed only when the line
    // explicitly says it does not exist / is not a constant.
    if (/runModes.{0,20}String\[\]/.test(line)) {
      findings.push({ file, line: i + 1, rule: 'runmodes-type', detail: 'runModes is a single String, not String[]' });
    }
    if (/runModes="\[/.test(line)) {
      findings.push({ file, line: i + 1, rule: 'runmodes-format', detail: 'runModes uses one bare run-mode value, for example author or publish' });
    }
    if (/\bNODE_MODIFIED\b/.test(line) && !/no [` ]|not a|doesn.t exist|does not exist/i.test(line)) {
      findings.push({ file, line: i + 1, rule: 'node-modified', detail: 'NODE_MODIFIED is not a JCR Event constant' });
    }
  }
  for (const match of text.matchAll(/<jcr:root\b[\s\S]*?\/>/g)) {
    const template = match[0];
    if (!/description="[^"]*(?:modif|edit)/i.test(template)) continue;
    const event = template.match(/eventType="\{Long\}([0-9]+)"/);
    if (!event || Number(event[1]) !== JCR_EVENTS.PROPERTY_CHANGED) {
      const eventOffset = Math.max(0, template.search(/eventType=/));
      const eventLine = text.slice(0, (match.index || 0) + eventOffset).split(/\r?\n/).length;
      findings.push({ file, line: eventLine, rule: 'launcher-template-event', detail: 'modification launcher templates must use eventType 16 (PROPERTY_CHANGED)' });
    }
  }
  for (const match of text.matchAll(/<jcr:root\b[\s\S]*?\/>/g)) {
    const template = match[0];
    if (!/description="[^"]*(?:delet|remov)/i.test(template)) continue;
    const event = template.match(/eventType="\{Long\}([0-9]+)"/);
    if (!event || Number(event[1]) !== JCR_EVENTS.NODE_REMOVED) {
      const eventOffset = Math.max(0, template.search(/eventType=/));
      const eventLine = text.slice(0, (match.index || 0) + eventOffset).split(/\r?\n/).length;
      findings.push({ file, line: eventLine, rule: 'launcher-template-event', detail: 'deletion launcher templates must use eventType 2 (NODE_REMOVED)' });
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
