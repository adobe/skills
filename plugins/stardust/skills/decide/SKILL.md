---
name: decide
description: Detect structured content on a captured website through an eight-stage workflow, write SDK-valid native JSON schemas and documents, record each decision with evidence, and verify outputs with self-checks. Use when migrating a Stardust capture to DA structured content or when the user invokes decide.
license: Apache-2.0
compatibility: Requires Node 22+. Optional live probing requires Playwright via browser.mjs. Schema validation and Helix 5 publishing require @adobe/da-sc-sdk in the target project.
---

# decide

Classify captured website content through an eight-stage workflow driven by a pluggable `DecisionProfile` (default `structured`). Write one native JSON schema for each content type and one JSON document for each item.

## Boundaries and rules

- Read the Stardust capture from `stardust/current/` or a remote store via `--store-url` and `--run-id`.
- Write only to `stardust/decide/`, `stardust/.work/decide/`, `stardust/status.jsonl` and `stardust/journal.md`.
- Do not read an answer key or scores from earlier runs.
- Do not write a classification directly. Run `decide.mjs record` to compute classifications and confidence from answers and evidence.
- Log every stage start and end with `node stardust/scripts/stardust/ledger.mjs decide <stage> <start|end|blocked>`.
- Load each stage reference file only when you start that stage. Read `reference/contracts.md` for handoff shapes and `reference/profiles/structured.md` for SDK and storage rules.

## Workflow stages

1. `facts`: Run `node stardust/scripts/decide/decide.mjs facts [--live]` to write `stardust/decide/facts.json`.
2. `look`: Read `reference/stage-look.md`. Extract site domain terms and describe candidate crops in batches of up to 12 into `stardust/decide/looks.json`.
3. `group`: Read `reference/stage-group.md`. Group look-alike units into candidates and link same-item units into `stardust/decide/groups.json`.
4. `measure`: Run `node stardust/scripts/decide/decide.mjs measure` to verify claims and write `stardust/decide/measures.json`.
5. `propose`: Read `reference/stage-propose.md`. Review candidates side by side and write authorship, content role, schema alignment, policy, type names and fields into `stardust/decide/proposal.json`.
6. `evaluate`: Read `reference/stage-evaluate.md`. Run an evaluator in a fresh context without the lead rationale and write round-by-round results to `stardust/decide/evaluation.json`. Allow at most two rework rounds for each rejected answer.
7. `record`: Run `node stardust/scripts/decide/decide.mjs record [--profile structured]` to validate answers, run rules and write `decisions.json`, `schemas/`, `content/` and `manifest.json`. Allow at most three tries.
8. `check`: Run `node stardust/scripts/decide/decide.mjs check` to compute self-checks and write the decision report in `stardust/decide/report.md`.

## Publishing

Run `node stardust/scripts/decide/decide.mjs publish --dry-run` first to verify target paths, asset rewrites and serialization. By default `--layout auto` checks `https://admin.hlx.page/ping/{org}/{repo}` for `x-api-upgrade-available`. If present, it uses `native` (Helix 6 JSON on `api.aem.live`). Otherwise it uses `prefixed` (Helix 5 HTML on `admin.da.live`). Show the dry-run output to the user and get approval before you run `--write`, which also saves `stardust/decide/published.json`.

## Reporting

Give a short summary in plain language. Point to `stardust/decide/report.md` for full evidence and self-checks:

- Group detected items by type with item and field counts.
- Group skipped or excluded items with one short reason each.
- Keep internal rule names, CLI flags and successful self-checks in `report.md` instead of chat.
- If issues need attention, group them in one section. Examples include low confidence, unsupported content and failed uploads.
- If the active profile has a publish step and the user did not ask yet, offer to publish.
