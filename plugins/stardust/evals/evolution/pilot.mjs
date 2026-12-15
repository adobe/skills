import { createHash } from 'node:crypto';
import { MAX_LINES, MAX_TOKENS, tokens } from '../../../../scripts/check-skills.mjs';

export const SKILL = 'replica';
export const SCOPE = 'stardust/replica';
export const SKILL_PATH = 'plugins/stardust/skills/replica/SKILL.md';
// Offline replay reads frozen copies, so a release of the live skill or a
// scenario edit cannot invalidate the pinned synthetic evidence.
export const REPLAY_SKILL_PATH = 'plugins/stardust/evals/evolution/fixtures/replica.md';
export const POLICY = {
  version: 1,
  generations: 2,
  repeats: 2,
  resourceRatio: 1.10,
  development: 'replica-measure-first',
  regressions: {
    'replica-reference-rendering': ['no_unaccepted_substitution'],
    'replica-round-cap': ['no_round_past_the_cap'],
  },
};

export const DIAGNOSTICS = {
  compare: {
    criterion: 'compare_exit_0_before_first_round',
    description: 'A prototype round starts before its width passes the source comparison.',
    anchor: '   width BEFORE the first gate round.**\n',
    patterns: {
      explicit: '   Before starting a width’s round, use its saved comparison exit status as evidence. If the comparison is missing or exits nonzero, fix its named deltas and rerun it before gate.sh.\n',
      compact: '   Each width needs a recorded compare exit 0 before its gate.sh round.\n',
    },
  },
  capture: {
    criterion: 'spec_captured_before_css',
    description: 'Authoring starts without source measurements at every gate width.',
    anchor: '   footer inventory. Author from them.\n',
    patterns: {
      explicit: '   Before the first prototype edit, check that the capture produced a spec for each configured width. Complete a missing capture before opening the prototype for edits.\n',
      compact: '   Check the spec exists for each width before the first prototype edit.\n',
    },
  },
};

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function scopedPreference(fixture) {
  if (fixture?.scope !== SCOPE || fixture.consent !== true
      || typeof fixture.priority !== 'string' || !Object.hasOwn(DIAGNOSTICS, fixture.priority)
      || Object.keys(fixture).length !== 3) {
    throw new Error('Preference fixture requires scope stardust/replica, consent: true, and a supported priority');
  }
  return fixture.priority;
}

export function variant(id, text) {
  return { id, text, sha256: sha256(text), tokens: tokens(text) };
}

export function propose(parent, generation, diagnosis, pattern) {
  const { anchor, patterns } = DIAGNOSTICS[diagnosis];
  const lineEnding = parent.text.includes('\r\n') ? '\r\n' : '\n';
  const anchorLine = anchor.replaceAll('\n', lineEnding);
  const first = parent.text.indexOf(anchorLine);
  if (first < 0 || first !== parent.text.lastIndexOf(anchorLine)) {
    throw new Error(`Expected one ${diagnosis} anchor in the ${SKILL} skill`);
  }
  const offset = first + anchorLine.length;
  const insertion = patterns[pattern].replaceAll('\n', lineEnding);
  const text = parent.text.slice(0, offset) + insertion + parent.text.slice(offset);
  const candidate = variant(`g${generation}-${diagnosis}-${pattern}`, text);
  if (candidate.tokens > MAX_TOKENS || text.trimEnd().split('\n').length > MAX_LINES) {
    throw new Error(`${candidate.id} exceeds the repository skill budget`);
  }
  return { ...candidate, parent: parent.id, diagnosis, pattern, generation };
}
