# Decide contracts

This document defines profile-agnostic handoff JSON shapes, provenance rules and confidence levels. Profile-specific schema and storage contracts live under `reference/profiles/` (start with `reference/profiles/structured.md`).

## Handoff files

Every stage reads the files from earlier stages and writes its own artifact under `stardust/decide/`:

| Stage | File | Writer | Purpose |
|---|---|---|---|
| `facts` | `stardust/decide/facts.json` | `decide.mjs facts` | Pages, units, slots, signatures, relational links, hints, evidence and runtime probes |
| `look` | `stardust/decide/looks.json` | Lead and helper agents | Domain terms and visual crop descriptions |
| `group` | `stardust/decide/groups.json` | Lead agent | Candidate unit groups and same-item unit matches |
| `measure` | `stardust/decide/measures.json` | `decide.mjs measure` | Verified item counts, reuse flags, slot fill rates, variance and three samples |
| `propose` | `stardust/decide/proposal.json` | Lead agent | Authorship, content role, policy, naming and field proposals |
| `evaluate` | `stardust/decide/evaluation.json` | Fresh-context evaluator | Round-by-round `rounds[]` history, accept status and rejection reasons |
| `record` | `stardust/decide/decisions.json` | `decide.mjs record` | Computed classifications, rule traces, signal layers, confidence, flags and overrides |
| `record` | `stardust/decide/manifest.json` | `decide.mjs record` | Schema and document inventory with validation status |
| `record` | `stardust/decide/schemas/<type>.json` | `decide.mjs record` | Pure SDK Document Schema JSON |
| `record` | `stardust/decide/content/<type>/<document-name>.json` | `decide.mjs record` | Pure SDK item document JSON |
| `record` | `stardust/decide/content/<type>/<document-name>.meta.json` | `decide.mjs record` | Sidecar provenance, source DOM paths, losses and relations |
| `check` | `stardust/decide/report.md` | `decide.mjs check` | Self-checks, per-candidate decision report, resolved evidence, slots and AI cost |
| `publish` | `stardust/decide/published.json` | `decide.mjs publish --write` | Persisted upload results, unresolved assets and config update |

Run-only files go under `stardust/.work/decide/` (logical key prefix `work/`). Examples are `work/usage.jsonl`, `work/media-manifest.json`, server HTML snapshots and candidate crops. Pass `--store-url <url> --run-id <id>` to use the async HTTP artifact store instead of local files.

## Decision profiles

The core `RuleEngine` and `DecisionRecorder` are profile-agnostic. Each `DecisionProfile` registered in `ProfileRegistry` supplies its name, positive classification, ordered rules, proposal validator, artifact builder and optional publisher. Select a profile with `--profile <name>` (default `structured`).

## Provenance rules

- Non-SDK JSON artifacts start with `_provenance` as the first top-level key.
- `report.md` starts with a `<!-- stardust:provenance ... -->` comment on line 1.
- `schemas/<type>.json` and `content/<type>/<document-name>.json` stay pure SDK JSON without `_provenance`, because the SDK requires `additionalProperties: false` at the root.
- Store schema provenance in `manifest.json` and document provenance in `<document-name>.meta.json`.

## Confidence

Confidence comes only from distinct evidence layers and evaluator acceptance:

- `high`: Three or more signal layers support the answer and the evaluator accepts it.
- `medium`: Two signal layers support the answer and the evaluator accepts it.
- `low`: All other cases, such as defaults, flags or rejected answers.
