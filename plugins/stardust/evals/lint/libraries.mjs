// Pure libraries under skills/*/scripts/: exported functions, no CLI. Shared by script-help.mjs
// (a library is not asked for --help) and scripts-index.mjs (a library has no index row: the
// index lists what an agent runs, and an agent never runs a library).
//
// <skill>/scripts/<file> → one-line reason. A file belongs here only when it exports functions
// and has no argv handling of its own; a script that grows a CLI leaves this list and gets an
// index row.
export const LIBRARIES = {
  'deploy/scripts/content-inventory.mjs': 'library: role-classified inventory + diff, imported by block-roundtrip and section-schema; no CLI',
  'deploy/scripts/css-as-text.mjs': 'library: is this authored text CSS? (D15 / #134), imported by davids-model-lint and ew-editability-probe; no CLI',
  'deploy/scripts/eds-path.mjs': 'library: the delivered-path contract (deliveredUrl, daPath, pathKey) imported by spec, rollout and deploy; no CLI',
  'deploy/scripts/publish-guard.mjs': 'library: the extend pass\'s publish guard, read by deploy-batch and localize-links; no CLI',
  'deploy/scripts/file-lock.mjs': 'library: cross-process lock + atomic merge for the shared deploy ledgers; no CLI',
  'deploy/scripts/diff-profiles.mjs': 'library: stack profiles (eds|generic) for the inventory classifiers; no CLI',
  'diff/scripts/content-inventory.mjs': 'library: the diff skill\'s copy of the inventory classifier, imported by content-diff; no CLI',
  'diff/scripts/image-signature.mjs': 'library: icon pixel signatures, imported by content-diff and chrome-parity; no CLI',
  'diff/scripts/diff-profiles.mjs': 'library: the diff skill\'s copy of the stack profiles, imported by content-diff and visual-diff; no CLI',
  'diff/scripts/live-snapshot-capture.mjs': 'library: takes the live snapshot on a loaded page, imported by stitch-shot --snapshot; no CLI',
  'diff/scripts/measure-live.mjs': 'library: settle + rect/type measurement shared by clip-probe, content-presence, unit-geometry; no CLI',
  'dynamics/scripts/changing.mjs': 'library: numbers that differ between the frozen looks of a page, imported by dynamics-check; no CLI',
  'dynamics/scripts/lib.mjs': 'library: shared arg/io/playwright helpers for the dynamics instruments; no CLI',
  'dynamics/scripts/outside.mjs': 'library: requests of our pages to other hosts and whose fault a failed one is, imported by dynamics-check; no CLI',
  'dynamics/scripts/refusal.mjs': 'library: a player that takes the machine for a robot, here and on the source, imported by dynamics-check; no CLI',
  'dynamics/scripts/martech.mjs': 'library: martech contract + hand-off for dynamics-plan --martech; no CLI',
  'qa/scripts/lib.mjs': 'library: shared helpers for qa.mjs and its checks; no CLI',
  'replica/scripts/actions-compare.mjs': 'library: does our page do what the live page does? Compares two action records, imported by check-once; no CLI',
  'replica/scripts/capture-clock.mjs': 'library: the time a page is opened with, imported by stitch-shot, gate-all and check-once; no CLI',
  'replica/scripts/capture-follow.mjs': 'library: what keeps its place in the window while the page is scrolled, on both sides, imported by stitch-shot, check-once and close-run; no CLI',
  'replica/scripts/actions-in-page.mjs': 'library: the browser side of the action check, imported by actions-use, check-once and stitch-shot; no CLI',
  'replica/scripts/actions-use.mjs': 'library: uses every action of an open page and records what it does, imported by check-once and stitch-shot; no CLI',
  'replica/scripts/failing-rows.mjs': 'library: the rows of a page that fail kept as one small picture, imported by pixel-compare and check-once; no CLI',
  'replica/scripts/old-address.mjs': 'library: what in the build still leads to the old site and stops when the domain moves, imported by close-run; no CLI',
  'replica/scripts/other-state.mjs': 'library: loads of a live page that differ by chance, kept beside the frozen one, imported by check-once; no CLI',
  'replica/scripts/page-states.mjs': 'library: what a live page shows on some loads only, from its snapshots, imported by check-once; no CLI',
  'replica/scripts/page-styles.mjs': 'library: what is set on one part of a frozen page, worked out from its record and its saved sheets, imported by page-file; no CLI',
  'replica/scripts/picture-size.mjs': 'library: which photos need more than the 750 px copy, and which of ours lack it, imported by page-file, check-once and close-run; no CLI',
  'replica/scripts/png-fast.mjs': 'library: full-page PNGs read and written fast, imported by pixel-compare and stitch-shot; no CLI',
  'replica/scripts/run-queue.mjs': 'library: one queue for every browser of a run + the machine log, imported by check-once; no CLI',
  'replica/scripts/menu-mark.mjs': 'library: whether the menu marks the entry of the page itself, on the live page and on ours, imported by check-once and close-run; no CLI',
  'replica/scripts/search-data.mjs': 'library: the kinds of JSON-LD on the live page and on ours, imported by check-once and close-run; no CLI',
  'rollout/scripts/lib.mjs': 'library: shared IO + roll-up helpers for the rollout scripts; no CLI',
  'spec/scripts/lib.mjs': 'library: shared args, config, HTML tree reader and pool for the spec stages; no CLI',
  'spec/scripts/rules.mjs': 'library: the rule format spec-knowledge evaluates for reach, impact and findings; no CLI',
  'stardust/scripts/browser.mjs': 'library: the one entry to the browser for every script; no CLI',
  'stardust/scripts/contracts.mjs': 'library: the shared rules (lib/) every skill imports, found like browser.mjs; no CLI',
  'stardust/scripts/own-job.mjs': 'library: a long command starts as a run-bg job or not at all, imported by check-once, crawl, dynamics-check and close-run; no CLI',
  'stardust/scripts/own-page.mjs': 'library: did a sister site on the same server answer for this page? Imported by crawl, check-once freeze and close-run; no CLI',
  'stardust/scripts/live-session.mjs': 'library: the live-site rules behind browser.mjs; no CLI',
};
