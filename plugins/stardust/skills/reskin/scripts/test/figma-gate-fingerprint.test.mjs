#!/usr/bin/env node
// skills/reskin/scripts/test/figma-gate-fingerprint.test.mjs — which content a per-slot Figma input was written for
// (figma-gate/fingerprint.mjs): a slot's fingerprint, the type CSS's recorded slots, the checks file's stamp (stale
// only when a section is unchanged while its slot's content changed), and prepare's stampChecks / typeCssCurrent on a
// temp project. Pure but for the temp dir. Run: node <this file>.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkChecks, cssFingerprints, slotFingerprints, slotsComment, staleList, staleSlots, stampPath } from '../figma-gate/fingerprint.mjs';
import { stampChecks, typeCssCurrent } from '../figma-gate/prepare.mjs';
import { typeCssPath } from '../figma-gate/type-css.mjs';

let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

// The AstraZeneca r-d page before and after a re-scope: s09 held "Putting patients first", now "Our catalysts".
const before = { sections: [{ slot: 's01', headings: [{ level: 'h1', text: 'Helping redefine the future of medicines' }] }, { slot: 's09', headings: [{ level: 'h2', text: 'Putting patients first in R&D' }] }] };
const after = { sections: [{ slot: 's01', headings: [{ level: 'h1', text: 'Helping redefine the future of medicines' }] }, { slot: 's09', headings: [{ level: 'h2', text: 'Our catalysts for innovation' }] }] };
const checks = { version: 1, page: 'r-d-html', sections: { s01: { type: [{ id: 't1', selector: ':scope h1', node: '1:1' }] }, s09: { type: [{ id: 't1', selector: ':scope :is(h1,h2,h3)', node: '9:1' }] } } };

check('slotFingerprints: a slot\'s first heading, normalised; no heading → the start of its visible text; nothing → ""', () => {
  assert.deepEqual(slotFingerprints({ sections: [
    { slot: 's01', headings: [{ level: 'h1', text: '  Helping   Redefine ' }], visibleText: 'x' },
    { slot: 's02', headings: [], visibleText: 'Home / AstraZeneca R&D' },
    { slot: 's03', headings: ['Plain string heading'] },
    { slot: 's04' },
  ] }), { s01: 'helping redefine', s02: 'home / astrazeneca r&d', s03: 'plain string heading', s04: '' });
});

check('type CSS: the fingerprints comment round-trips; a CSS written before fingerprints records none (null)', () => {
  const fp = slotFingerprints(after);
  const css = `/* stardust:figma-type r-d-html: … */\n${slotsComment(fp)}\nmain section[data-slot="s09"] h2 { font-size: 60px; }\n`;
  assert.deepEqual(cssFingerprints(css), fp);
  assert.equal(cssFingerprints('/* stardust:figma-type r-d-html: … */\nh2 {}'), null);
  assert.deepEqual(staleSlots(slotFingerprints(before), fp), [{ slot: 's09', was: 'putting patients first in r&d', now: 'our catalysts for innovation' }]);
  assert.deepEqual(staleSlots({ s14: 'gone' }, fp), [{ slot: 's14', was: 'gone', now: null }], 'a slot no longer in the model is stale too');
  assert.match(staleList(staleSlots(slotFingerprints(before), fp)), /^s09 \(written for "putting patients first in r&d", now "our catalysts for innovation"\)$/);
});

check('checks stamp: no stamp yet is nothing stale; an unchanged section whose slot now holds other content is stale (no new stamp); a changed section is the agent\'s new pairing, stamped again', () => {
  const first = checkChecks(checks, null, slotFingerprints(before));
  assert.deepEqual(first.stale, []);
  assert.equal(first.stamp.sections.s09.fingerprint, 'putting patients first in r&d');
  const stale = checkChecks(checks, first.stamp, slotFingerprints(after));
  assert.deepEqual(stale.stale.map((s) => s.slot), ['s09']);
  assert.equal(stale.stamp, null, 'a stale file is never blessed');
  const rewritten = { ...checks, sections: { ...checks.sections, s09: { type: [{ id: 't1', selector: ':scope .tile h3', node: '9:7' }] } } };
  const fresh = checkChecks(rewritten, first.stamp, slotFingerprints(after));
  assert.deepEqual(fresh.stale, []);
  assert.equal(fresh.stamp.sections.s09.fingerprint, 'our catalysts for innovation');
  assert.deepEqual(checkChecks(checks, first.stamp, slotFingerprints(before)).stale, [], 'same content: not stale');
});

const tmp = mkdtempSync(join(tmpdir(), 'figma-fingerprint-'));
const dir = join(tmp, 'stardust');
mkdirSync(join(dir, 'reskin', 'figma-checks'), { recursive: true });
mkdirSync(join(dir, 'reskin', 'figma-type'), { recursive: true });

check('stampChecks: the first validation writes <slug>.slots.json (new); after a re-scope the same checks are a usage error naming the slot and the stamp is kept as it was', () => {
  assert.equal(stampChecks({ dir, slug: 'r-d-html', inputs: { checks, contentModel: before } }), 'new');
  const written = readFileSync(stampPath(dir, 'r-d-html'), 'utf8');
  assert.equal(stampChecks({ dir, slug: 'r-d-html', inputs: { checks, contentModel: before } }), 'kept');
  assert.throws(() => stampChecks({ dir, slug: 'r-d-html', inputs: { checks, contentModel: after } }), /figma-checks\/r-d-html\.json was written for other content: s09 \(written for "putting patients first in r&d", now "our catalysts for innovation"\) — .*regenerate the checks file/);
  assert.equal(readFileSync(stampPath(dir, 'r-d-html'), 'utf8'), written, 'a refused file leaves the stamp alone');
  assert.equal(stampChecks({ dir, slug: 'other', inputs: { checks } }), null, 'no content model: nothing to fingerprint');
  assert.equal(existsSync(stampPath(dir, 'other')), false);
});

check('typeCssCurrent: a type CSS for the current slots is current; for slots that now hold other content a usage error naming them; one without fingerprints unverified; no file null', () => {
  assert.equal(typeCssCurrent({ dir, slug: 'r-d-html', model: after }), null);
  writeFileSync(typeCssPath(dir, 'r-d-html'), `/* stardust:figma-type r-d-html */\n${slotsComment(slotFingerprints(before))}\nh2 {}\n`);
  assert.throws(() => typeCssCurrent({ dir, slug: 'r-d-html', model: after }), /r-d-html\.css styles slots that now hold other content: s09 .* re-run figma-gate\.mjs type-css --page r-d-html/);
  assert.equal(typeCssCurrent({ dir, slug: 'r-d-html', model: before }), 'current');
  writeFileSync(typeCssPath(dir, 'r-d-html'), '/* stardust:figma-type r-d-html */\nh2 {}\n');
  assert.equal(typeCssCurrent({ dir, slug: 'r-d-html', model: after }), 'unverified');
});

rmSync(tmp, { recursive: true, force: true });
if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
