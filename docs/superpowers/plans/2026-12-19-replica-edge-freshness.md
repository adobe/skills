# Replica edge freshness implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans for these steps.
> Check each box as you finish its task.

**Goal:** Do not count a published measurement or close a page on old EDS code.

**Architecture:** Both gates check block files on the build host. The screenshot records what the
browser received. Only repeat measurements with matching proof can save a round.

**Tech Stack:** Node 22, built-in fetch and crypto, Bash, the existing screenshot tool and tests.

**Spec:** `docs/superpowers/specs/2026-12-19-replica-edge-freshness-design.md`

## Global Constraints

Paths below start at `plugins/stardust/`. Run test commands from the repository root.
Set `R=plugins/stardust/skills/replica/scripts` and `O=plugins/stardust/skills/rollout/scripts`.
Keep the frozen source, local gates, disk budget and normal resumes. No dependency or remote write.

## Review Focus

1. A status of 200 can hide old CSS. A different host cannot prove freshness.
2. A browser can receive older bytes than the first check.
3. Both a saved pass and a failed screenshot can outlive a deploy.
4. An override or an offline comparison must not turn a stale result into a pass.
5. Different pixels, probes, hosts and widths can share the same percentage.

### Task 1: Check the edge and the capture

**Files:** `$R/{edge-freshness.mjs,gate.sh,gate-all.mjs,stitch-shot.mjs}` and their tests under
`$R/test/`. Include the helper in the test copies and in `skills/stardust/reference/scripts-index.md`.

**Interfaces:** `checkEdge(url, options)` returns a map of CSS paths to hashes or null outside EDS.
`--expect-css` passes the map to the build shot. Its record includes a hash of the new image.

- [ ] Test stale and current bodies, timeouts, redirects, host selection and a browser mismatch.
      For an old file assert `shots().length === 0` and no new round, pass or override.
- [ ] Run `node $R/test/edge-freshness.test.mjs` and the gate tests. Expect a missing guard.
- [ ] Check CSS for delivered blocks on the preview or live host before reuse or capture.
      Share requests per URL. Stop after three minutes. Check browser responses before saving the PNG.
- [ ] Run `node $R/test/edge-freshness.test.mjs` and each changed script test. Expect exit 0.
- [ ] Commit the guard and its tests.

### Task 2: Protect EDS reuse and delivery

**Files:** `$R/{edge-freshness,gate-all,gate-evidence}.mjs`, `$O/done-check.mjs` and their tests.

**Interfaces:** Compare the build URL, input digest and deployment records with `eds.json`.
A freshness error has no percentage. It blocks completion until the next valid measurement.

- [ ] Test passes and failed shots across edits, host changes and a new deploy of the same bytes.
      Check `row.pct === null` on refusal, no browser for offline comparison and reuse elsewhere.
- [ ] Run `node $R/test/gate-all.test.mjs`. Expect reuse of an old shot.
- [ ] Require `--recapture-eds` for affected pages. Keep the source and unaffected pages reusable.
      Check delivery timestamps in coverage and deployment ledgers. Keep blocked pages open.
- [ ] Run `node $R/test/gate-all.test.mjs && node $R/test/gate-evidence.test.mjs && node $O/test/done-check.test.mjs`.
      Expect exit 0.
- [ ] Commit the reuse and delivery checks.

### Task 3: Recognize verified repeats

**Files:** `$R/{gate.sh,gate-all.mjs,rounds.mjs}` and their tests.

**Interfaces:** Supply the ledger with a digest of the verified image, target and measurement.
Keep the verdict. A matching result can report `unchanged` without a new charge.

- [ ] Test two equal failures, a fresh pass and a rounded tie with different pixels.
      Vary probes, width and host. Rebuild the ledger. Only a repeat keeps `tally(ledger, stage).counted === 1`.
- [ ] Run `node $R/test/rounds.test.mjs`. Expect the second failure to cost a round.
- [ ] Compare consecutive verified measurements within a stage. Preserve overflow and the cap.
- [ ] Run `node $R/test/rounds.test.mjs && node $R/test/gate.test.mjs && node $R/test/gate-all.test.mjs`.
      Expect exit 0.
- [ ] Commit the ledger change.

### Task 4: Make the handoff match the gates

**Files:** `skills/replica/SKILL.md`, its `reference/{source-fidelity-gate,handoff-contract,extend-pass}.md`,
`skills/rollout/SKILL.md` and `evals/rollout-block-regate/{task.md,criteria.json}`.

**Interfaces:** Use the new check and the existing `--only`, `--skip-existing` and `--recapture-eds` flags.

- [ ] Test the existing scenario against an old pass under deadline pressure. Expect a missing recapture.
- [ ] Put the rule at the published gate. Point affected commands there. Cut the duplicate advice.
- [ ] Check the scenario, run `npm run lint:stardust` and check skill budgets. Expect no new failures.
- [ ] Commit the skill and eval.

## Final verification

Run the test for each changed script and the browser checks from a project copy.
Run `npm ci && npm run validate && node scripts/check-release-configs.mjs && npm test && npm run lint:stardust`.
Check the diff and local branch. Stop before push or PR.
