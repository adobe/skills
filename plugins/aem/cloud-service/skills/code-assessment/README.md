# code-assessment

Single AEM as a Cloud Service **code-quality** skill: detects and fixes code issues against the local workspace. The `remove-deprecated-api` pattern queries Maven Central for current SDK and analyser metadata; optional successor-API research checks Adobe Experience League and falls back to offline guidance. Verification runs `mvn compile`, which uses your project JDK/Maven setup and may download dependencies. No live AEM service is used.

- Name the files to fix, or ask it to scan the repo and find issues itself.
- It plans, applies surgical edits (git branch or in-place), and verifies with `mvn compile`.

Patterns are **self-contained guides** (one subdirectory each). The maintained catalog of
all patterns, with what each detects and migrates, is
[`references/patterns.md`](references/patterns.md) — it is the single source of truth, not this list.

The runbook and contracts live in [`references/`](references/): `runbook.md` (the run procedure),
`git-workflow.md`, `shared-principles.md`, `troubleshooting.md`, `_template.md`.

See [`SKILL.md`](SKILL.md) for routing and classification.
