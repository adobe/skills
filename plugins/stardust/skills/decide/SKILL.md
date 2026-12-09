---
name: decide
description: Detect structured content on a captured website, write SDK-valid native JSON schemas and documents, record each decision with evidence, and verify outputs and site-view integration. Use when migrating a Stardust capture to DA structured content or when the user invokes decide.
license: Apache-2.0
compatibility: Requires Node 22+. Optional live probing requires Playwright via browser.mjs. Schema validation and Helix 5 publishing require @adobe/da-sc-sdk in the target project.
---

# decide

Classify captured website content through a staged workflow driven by a pluggable `DecisionProfile` (default `structured-content`). Write one native JSON schema for each content type and one JSON document for each item.

## Boundaries and rules

- Read the Stardust capture from `stardust/current/` or a remote store via `--store-url` and `--run-id`.
- By default, write only to `stardust/decide/`, `stardust/.work/decide/`, `stardust/status.jsonl` and `stardust/journal.md`. During `integrate`, edit target-project implementation files only after the user explicitly approves the exact paths; otherwise prepare a handoff and mark the stage blocked.
- Do not read an answer key or scores from earlier runs.
- Do not write a classification directly. Run `decide.mjs record` to compute classifications and confidence from answers and evidence.
- Log every stage start and end with `node stardust/scripts/stardust/ledger.mjs decide <stage> <start|end|blocked>`.
- Load each stage reference file only when you start that stage. Read `reference/contracts.md` for shared JSON shapes and SDK rules.

## Workflow stages

1. `facts`: Run `node stardust/scripts/decide/decide.mjs facts [--live]` to write `stardust/decide/facts.json`.
2. `look`: Read `reference/stage-look.md`. Extract site domain terms and describe candidate crops in batches of up to 12 into `stardust/decide/looks.json`.
3. `group`: Read `reference/stage-group.md`. Group look-alike units into candidates and link same-item units into `stardust/decide/groups.json`.
4. `measure`: Run `node stardust/scripts/decide/decide.mjs measure` to verify claims and write `stardust/decide/measures.json`.
5. `propose`: Read `reference/stage-propose.md`. Review candidates side by side and write authorship, content role, policy, type names and fields into `stardust/decide/proposal.json`.
6. `evaluate`: Read `reference/stage-evaluate.md`. Run an evaluator in a fresh context without the lead rationale and write round-by-round results to `stardust/decide/evaluation.json`. Allow at most two rework rounds for each rejected answer.
7. `record`: Run `node stardust/scripts/decide/decide.mjs record [--profile structured-content]` to validate answers, run rules and write `decisions.json`, `schemas/`, `content/` and `manifest.json`. Allow at most three tries.
8. `check`: Run `node stardust/scripts/decide/decide.mjs check` to compute self-checks and write the decision ledger in `stardust/decide/report.md`.
9. `integrate` (when the user wants site views): After approved publication, read `reference/stage-integrate.md`. Use the successful publish report for document paths. Wire listing and detail routes only in user-approved target-project paths, verify both views in a preview, write `views.json`, then run `decide.mjs check-views`. A publish alone is not a completed site migration.

## Publishing

Run `node stardust/scripts/decide/decide.mjs publish --dry-run` first to verify asset rewrites, compiled-model HTML conversion, round-trip parity and `editor.path` config. Show the dry-run output to the user and get approval before you run `--write`.
