# Replica skill evolution pilot

This developer utility proposes instruction changes for Stardust’s `replica`
skill. The development scenario scores source measurement and comparison
before the first prototype gate. Two separately maintained scenarios check
reference substitution and the limit on prototype rounds. Candidate patches
are for human review and are written to a fresh temporary directory.

## Offline replay

Run from the repository root with Node.js 22 or later and Git.

```sh
node plugins/stardust/evals/evolution/evolve.mjs
node --test plugins/stardust/evals/evolution/evolve.test.mjs
```

The command prints the directory containing the baseline snapshot, numbered
candidate snapshots and Git patches, and `report.md` and `report.json`. Reports
include candidate hashes, scenario versions, failed criteria, the proposal
strategy in each generation, and score and resource comparisons.

The replay uses synthetic results for two simulated models and two trials per
scenario. It reads frozen copies of the skill, tasks, and rubrics in
[`fixtures/`](fixtures) and `replay.json` pins their hashes, so a `replica`
release or a scenario edit leaves the replay and its test unchanged. Replay
patches target the fixture copy. The replay exercises the optimization loop
and regression gate. Its report names the candidate the gate would pick from
the synthetic numbers, which is not a recommendation. Use live evidence to
measure whether a candidate changes agent behavior.

## Optimization and review

The first generation diagnoses repeated failures from the weighted
checklist in `replica-measure-first` and tries two wording patterns. The next
generation uses the gains from those trials to pick a pattern and address a
remaining failure. Wording comes from a small catalog of edits to two fixed
locations in `replica`. Each edit preserves the original text and must fit the
repository’s line and token budgets.

The search uses development results. Once the proposals are finished, the
toolkit checks each against the same original baseline. The review gate
requires a higher development score, stable completion rates and
per-model development scores, and stable pass counts for every criterion
in the held-out suite. Both approval-sensitive criteria must pass in all
trials. Mean fresh input plus output tokens, tool calls, and reported session
cost must each stay within 110% of baseline for each scenario and model.

A developer can supply a consented preference fixture with
`--preferences <file>`. It breaks ties between diagnoses with the same failure
count in this pilot. The accepted fields are shown below.

```json
{ "scope": "stardust/replica", "consent": true, "priority": "capture" }
```

Use `capture` for measurement before authoring or `compare` for verification
before gate execution. Use synthetic or explicitly authorized local evidence.
The optimizer reads the runner’s rubric, verdicts, and usage metadata and
retains aggregate metrics. Keep transcripts and runner results local.

## Live evidence with the Stardust eval runner

Use an isolated evaluation workspace with the selected model credentials,
no production credentials, and the existing fixture prerequisites in the
[runner README](../runner/README.md). The runner executes agent tools for
each local fixture. Run it only when you intend to spend model credits.
The optimizer itself reads local records and generates review artifacts.

From the repository root, install the runner and ask the optimizer which
evidence it needs. Set `EVOLUTION_MODEL` and `EVOLUTION_JUDGE` to exact
provider model IDs. Pass an additional `--model` for a second model.

```sh
npm ci --prefix plugins/stardust/evals/runner
node plugins/stardust/evals/evolution/evolve.mjs \
  --live-results plugins/stardust/evals/runner/results \
  --model "$EVOLUTION_MODEL" --judge-model "$EVOLUTION_JUDGE"
```

Exit 2 means the report lists missing runs. For each row use the scenario
and runner label from the report and the snapshot for that variant. Set
`EVOLUTION_SNAPSHOT` to its absolute path. The baseline also has a
snapshot. Use the fixture-compatible impeccable installation described
in the runner README and set `EVOLUTION_IMPECCABLE_DIR` to its path.

```sh
EVOLUTION_STAGE=$(mktemp -d)
cp -R plugins/stardust/skills plugins/stardust/.claude-plugin "$EVOLUTION_STAGE/"
cp "$EVOLUTION_SNAPSHOT" "$EVOLUTION_STAGE/skills/replica/SKILL.md"

node plugins/stardust/evals/runner/run.mjs \
  --plugin-dir "$EVOLUTION_STAGE" --eval "$EVOLUTION_SCENARIO" \
  --impeccable-dir "$EVOLUTION_IMPECCABLE_DIR" --model "$EVOLUTION_MODEL" \
  --label "$EVOLUTION_LABEL" --n 2 --record-skill replica
node plugins/stardust/evals/runner/judge.mjs \
  --eval "$EVOLUTION_SCENARIO" --label "$EVOLUTION_LABEL" --model "$EVOLUTION_JUDGE"
```

For a fresh row run two trials. When resuming, use the listed run numbers
to finish runs or judgments already started. Rerun the optimizer with the
same model arguments. Labels are stable for each model, judge, and skill
snapshot. Development runs unlock the next proposals, then the report
requests the held-out runs. The optimizer requires both measured and
judged trials and verifies the staged skill, task, rubric, and model
before using their scores. Live runs read the live skill and scenarios, and
their evidence is pinned to those hashes. Use
`git apply --check <path-to-skill.patch>` to check a live patch against the
same checkout before reviewing it.
