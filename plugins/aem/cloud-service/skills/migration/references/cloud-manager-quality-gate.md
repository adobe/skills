# Branch J — Cloud Manager code-quality readiness

Check and fix a migrated project **before** it reaches a Cloud Manager pipeline, so the Code Quality step does not fail. No Cloud Manager report is needed: the precheck predicts the results from the sources. A green local build with passing unit tests proves none of the results that most often fail migrated projects:

- **Reliability rating.** This is a Critical category: the pipeline fails when the rating is below D, and the failure **cannot be overridden**. A single **Blocker** bug is enough.
- **Security rating.** Also Critical: it fails below B, so a single **Major** vulnerability is enough, for example a path-traversal finding in test code.
- **Coverage.** This is an Important category: the pipeline pauses below **50%**. Only a full-stack pipeline lets a manager override the pause; a code-quality-only pipeline cannot.

Paths that start with `scripts/` are relative to the migration skill directory, the folder of `SKILL.md`. This branch never pushes, never runs a Cloud Manager pipeline, and never changes Cloud Manager settings.

## Where the checks run

The developer never runs "Branch J" as a separate stream. It is one engine, `scripts/cm-quality-precheck.js`, used at the three moments of the migration:

| Moment | What runs | Cost | Decides |
|---|---|---|---|
| **Assess** — Step 0 runbook | The static precheck, inside `runbook-generator.js` | Seconds, no build | Nothing. It records the **baseline** (`cmReadiness` in `migration-runbook.json`) and puts the pre-flight items first in the runbook |
| **Fix** — end of each pattern session (Step 6) | The static precheck **against the baseline** | Under a second | Only what this session **added**. Inherited findings are reported, not blamed on the session |
| **Prove** — *"Am I ready to push to Cloud Manager?"* | The static precheck, then a Cloud Manager-equivalent build with coverage | One full build, after asking | The go/no-go before a push, inherited findings included |

Separating inherited debt from new regressions is the point of the baseline. The gate scores the whole codebase, so a pattern session must never end up owning legacy test debt; that debt is a planned runbook item instead.

After a pipeline has already run, the same engine also reads Cloud Manager's own issues report, compares it with its prediction and names the detection gaps: see [Fix from Cloud Manager's report](#fix-from-cloud-managers-report). The report is optional; never ask for one before the first push.

## Assess: the runbook's readiness section

Step 0 writes a **Cloud Manager readiness** section above the patterns, with up to three items:

- **Pre-flight.** What breaks the Cloud Manager build although the local one passes: a missing, ignored or too old `.cloudmanager/java-version` (Maven then runs on JDK 8), private (Nexus, Artifactory) or plain-HTTP Maven repositories without a Cloud Manager server entry, and tooling that zeroes coverage (`argLine`, JaCoCo version, test skips).
- **Reliability Blockers and Security vulnerabilities already in the code** (its prompt still says "reliability Blockers").
- **Coverage debt.** Modules with main code and no tests.

The runbook's prompts for the first two (*"Fix the Cloud Manager pre-flight items from the migration runbook"*, *"Fix the reliability Blockers listed in the migration runbook"*) come here: run the static precheck again (the baseline may be stale), then apply layers 1 and 2 of [Fix, in this order](#3-fix-in-this-order). Fix pre-flight items **before** the first pattern: until they are fixed, no coverage figure means anything.

## Fix: the end-of-session delta

At the end of each pattern session (SKILL.md Step 6):

```bash
node scripts/cm-quality-precheck.js <projectRoot> --baseline ./migration-runbook.json
```

Without a runbook cache, use `--base origin/main` instead; it marks changed files, but it cannot tell old from new.

- **New gate finding** (status `fail`, exit `1`): this session introduced it, almost always while rewriting the pattern's code. Fix it before closing the session, and re-run the command.
- **Inherited findings**: name the count in one line and point to the runbook. Do not fix them in a pattern session (one pattern per session).
- **New production classes without a test**: list them as coverage candidates for the Prove step.
- **A warning that the baseline did not check some rules yet** (a runbook written before those checks): their findings count as inherited. Suggest regenerating the runbook (Step 0); do not fix them in the session.

Do not run the Maven build here.

## Prove: "Am I ready to push?"

This is the go/no-go. Run it without `--baseline`, because Cloud Manager fails inherited findings too. Steps 1–4 below are the whole flow. When the user also asks to validate on the local Cloud SDK, run **Branch G** as the runtime lane and close with one summary of both lanes ([validate-migration.md](validation/validate-migration.md#before-a-push-the-cloud-manager-gate-lane)). Without a running SDK, the gate lane runs alone: say that runtime behaviour was not validated.

## What Cloud Manager measures

- **Build.** `mvn --batch-mode org.jacoco:jacoco-maven-plugin:prepare-agent package`, on the JDK named in `.cloudmanager/java-version`, or JDK 8 when the file is absent. Coverage therefore depends on the project's own JaCoCo version, the Surefire `argLine`, and its skip switches.
- **Coverage.** `(CT + CF + LC) / (2B + EL)` — covered branch outcomes plus covered lines, over all branch outcomes plus all executable lines. It is computed over **every module with main Java code**, legacy code included; a module without tests counts as 0%.
- **Blocker bugs** in the Cloud Manager rule set (2024.12):
  - Java: `java:S2095` (resources should be closed; on JDK 19+ this includes an `ExecutorService` from `Executors`), `java:S2168` (double-checked locking), `java:S2276` (`Thread.sleep` while holding a lock).
  - Oak indexes: `IndexType`, `IndexAsyncProperty`, `IndexTikaNode`, `IndexDamAssetLucene`.
  - Workflows: `CloudServiceIncompatibleWorkflowProcess`, one per step of a `/conf`, `/etc` or `/var` workflow model whose process Adobe's wf-migrator removes (`GateKeeperProcess`, `CommandLineProcess`, `MetadataProcessorProcess`, the Dynamic Media and FFmpeg steps, …). A migrated `DAM Update Asset` model often carries dozens.
- **Critical bugs** do not fail the gate on their own, but fix them: `AEM Rules:AEM-3` (a `ResourceResolver`, `Session` or manager held in a field of an OSGi component, servlet or filter), `BannedPath` (`/libs` in a package), `CQRules:ConnectionTimeoutMechanism`, `CQBP-84` (`@ProviderType` implemented), `java:S2222`, `java:S1143`, `java:S3518`.
- **Vulnerabilities.** The Security rating is a Critical category that fails below B, so one Major, Critical or Blocker vulnerability fails the pipeline. Find Security Bugs runs on **test code too**: `Paths.get(resource.getPath())` in a unit test is a Major `PATH_TRAVERSAL_IN`. Security hotspots (`java:S4790`) do not change the rating.

### Rules the precheck checks locally

These are heuristics over sources, each paired with Cloud Manager's rule key, type and severity, so `--csv` and the comparison with a real report use the same keys. Everything else is Cloud Manager-only: the report ends with a "Not evaluated locally" list.

| Rule | Cloud Manager type, severity | Gate effect | Remediation |
|---|---|---|---|
| `findsecbugs:PATH_TRAVERSAL_IN`, `_OUT` (main and test code) | Vulnerability, Major | Fails Security | [Fix recipe](#fix-from-cloud-managers-report) |
| `java:S2095`, `java:S2168`, `java:S2276` | Bug, Blocker | Fails Reliability | [Layer 2](#3-fix-in-this-order) |
| `CloudServiceIncompatibleWorkflowProcess` | Bug, Blocker | Fails Reliability | Branch H |
| `IndexType`, `IndexAsyncProperty`, `IndexTikaNode`, `IndexDamAssetLucene` | Bug, Blocker | Fails Reliability | Branch F |
| `AEM Rules:AEM-3`, `CQRules:ConnectionTimeoutMechanism`, `BannedPath` | Bug, Critical | One step from failing | Layer 2; timeouts: [`{code-assessment}/outbound-call-timeouts`](../../code-assessment/outbound-call-timeouts/guide.md); `BannedPath`: user decision |
| `ConfigAndInstallShouldOnlyContainOsgiNodes` | Bug, Major | Lowers Reliability | Manual: rename the node |

## Prove workflow

### 1. Static precheck (no build, no network)

```bash
node scripts/cm-quality-precheck.js <projectRoot> --base origin/main
```

`--base` marks the files changed since that ref, so migrated code is fixed first. The script exits `1` when it predicts a gate failure and `0` otherwise. Its status is one of:

- `fail` — a gate-failing finding.
- `unverified` — no static blocker, but coverage has not been measured.
- `at-risk` — coverage is under the safety target, or a Critical finding remains.
- `ready` — nothing found.

Read the whole report. Its **Local prediction** table gives the Security and Reliability ratings the locally checked rules predict; it ends with what it does **not** evaluate and the list of rules it checks.

### 2. Build like Cloud Manager, then measure coverage

This step builds the whole reactor, runs the customer's unit tests, and may download dependencies. **Ask the user before running it.** Use the JDK named in `.cloudmanager/java-version`.

```bash
mvn --batch-mode clean org.jacoco:jacoco-maven-plugin:prepare-agent package org.jacoco:jacoco-maven-plugin:report
node scripts/cm-quality-precheck.js <projectRoot> --coverage --base origin/main
```

- Never add `-DskipTests`, `-Dmaven.test.skip`, `-Djacoco.skip` or `-q`.
- If the build fails, stop: that is a build problem, not a gate result. Hand it to the branch that owns the failing code.
- The coverage figure is an estimate: modules without a JaCoCo report are estimated from their sources. The default target is **55%**, a margin over the 50% gate.

### 3. Fix, in this order

Each layer can change the result of the next, so do not reorder them.

1. **Pre-flight: the build and the tooling that zeroes coverage** (`cm-java-version-missing`, `cm-java-version-invalid`, `cm-maven-repository`, `argline-drops-jacoco-agent`, `jacoco-too-old`, `tests-skipped`, `jacoco-skipped`, `jacoco-agent-not-attached`). These are mechanical edits; apply the `Fix:` the report gives and show the diff.
   - `.cloudmanager/java-version` holds only the major version (`21`, the default AEM runtime; `11`, `17` or `25`). Propose the value the report suggests and confirm it with the user: it selects the build JDK, and `25` also opts the environment into the Java 25 runtime.
   - A private repository needs `.cloudmanager/maven/settings.xml` with a `<server>` whose id matches the pom's repository and whose password is `${env.CUSTOM_…}`. The user sets that secret pipeline variable; never write a password into the repository, and never set pipeline variables yourself.
   - Use `@{argLine}`, never `${argLine}`, and keep an empty `<argLine></argLine>` property.
   - After tooling fixes, **re-run step 2**. The earlier coverage number is invalid.
2. **Gate failures from code and content.** These are local predictions: open each site and confirm it before editing.
   - `findsecbugs:PATH_TRAVERSAL_IN` / `_OUT`: as in [Fix from Cloud Manager's report](#fix-from-cloud-managers-report). The same rule applies to test code.
   - `CloudServiceIncompatibleWorkflowProcess`: hand the model to **Branch H**. Never delete workflow steps by hand.
   - `java:S2095`: open the resource in a try-with-resources header.
     - Never close a stream the method did not open; that closes the caller's stream.
     - A resource that must outlive the method (returned, or stored in a field) is a false positive. Leave it and say so.
     - An executor pool (JDK 19+): in an OSGi component, keep it in a field created in `@Activate` and shut down in `@Deactivate`, or use the Sling Scheduler or Sling Jobs. `shutdown()` alone does not satisfy the rule.
   - `java:S2276`: sleep outside the lock, or `lock.wait(timeout)`. In a migrated job, use a Sling Job retry instead of sleeping.
   - `java:S2168`: make the field `volatile`, or use a holder class.
   - Critical `AEM Rules:AEM-3`: get the resolver per request (`request.getResourceResolver()`) or per operation (a service resolver in try-with-resources), and adapt sessions and managers from it instead of keeping them in a field.
   - Critical `CQRules:ConnectionTimeoutMechanism`: connect and socket timeouts of 60 seconds or less on every client, as [`{code-assessment}/outbound-call-timeouts`](../../code-assessment/outbound-call-timeouts/guide.md) describes. A pool timeout alone (`setConnectionRequestTimeout`) does not count.
   - Oak index findings belong to **Branch F** ([oak-index.md](oak-index.md)). `CloudServiceIncompatibleWorkflowProcess` belongs to **Branch H**. `BannedPath` needs the user's decision on where the `/apps` overlay goes.
   - Suppress a finding only when it is a confirmed false positive, with `@SuppressWarnings("java:S2095")` on the member (never on the class) and a one-line reason.
3. **Coverage gap.** Only after layers 1 and 2, and a fresh measurement.
   - Work through the report's ranked classes: changed classes first, then the most missed lines and branches.
   - Process **five classes per batch**, re-measure, report, and stop when the target is met.
   - Write tests that assert observable behaviour. Match the module's test stack (JUnit 4 or 5, Mockito, `AemContext`) as [characterization-tests.md](characterization-tests.md) rule 2 describes.
   - Give a failing new test one fix. If it still fails, delete it and record `test-skip: <class> <reason>`; never debug in a loop.
   - Do not refactor production code to make it testable. Skip the class and say so.
4. **Re-run step 1**, and step 2 if coverage was in scope, until the status is `ready` or `at-risk`.

**Never pass the gate by hiding code or tests.** Do not add JaCoCo `excludes` or `sonar.coverage.exclusions`. Do not add `@Ignore`/`@Disabled` or `testFailureIgnore`. Do not write assertion-free tests, delete production code, or skip tests in a profile Cloud Manager activates.

### 4. Report

Save the final precheck output with `--out .validate-migration/cm-gate-<YYYYMMDD-HHMM>.md`, next to Branch G's reports, and give:

- the status, and the coverage before and after (both estimates);
- each finding that was fixed, confirmed false, or left to its owning branch;
- every `test-skip`;
- the report's "Not evaluated locally" list;
- with Branch G: one line per lane (runtime, Cloud Manager gate). Without it: "runtime behaviour not validated".

Say the project is *predicted* to pass the Security and Reliability ratings **for the locally checked rules** and the coverage gate. Never say Cloud Manager will pass, and never claim parity with its scanner: the Maintainability rating and most of the rule set are not evaluated here. After inherited items are fixed, suggest regenerating the runbook (Step 0) so the baseline is current.

When the user wants the findings as a CSV, or in Cloud Manager's format, add `--csv <file.csv>` to the precheck command. It is the one exporter: Cloud Manager's 11 issues-export columns (`build_project_issues.csv`), rule keys, types, severities and one row per file-level finding (content-package rows carry the package coordinates and line 0, as Cloud Manager writes them). **Never write such a file yourself or in another layout**, and never convert the Markdown or JSON report into one. It is not Cloud Manager's export: it lists only the locally checked rules, so an empty file does not mean the pipeline passes. Only a pipeline run produces the real one.

## Fix from Cloud Manager's report

Use this when the user provides the issues CSV that a pipeline's Code Quality step offers for download (`build_project_issues.csv`), usually after a failure. It is optional: without it, use the [Prove workflow](#prove-workflow). The CSV holds **actual** results of one pipeline run; everything else in the report is a **local prediction**. Keep the two apart in every message to the user.

1. Work on the branch that Cloud Manager built. The report flags issues whose file is not in the workspace.
2. Read the scan:

   ```bash
   node scripts/cm-quality-precheck.js <projectRoot> --cm-issues <path/to/build_project_issues.csv> --base origin/main
   ```

   - **Cloud Manager scan report — actual results**: the Security and Reliability ratings recomputed from the CSV with Cloud Manager's thresholds, and the issues grouped by rule, gate failures first, each with its fix, its remediation route and the rule documentation link from the CSV.
   - **Local prediction vs Cloud Manager**: how many issues the local checks predicted, and per rule: **detection gaps** (a locally checked rule that missed a site), rules only Cloud Manager checks, third-party issues, files not in the workspace, and findings only the local scan flags.
   - `--cm-issues` cannot be combined with `--baseline` or `--csv`.
3. Fix one rule at a time, in this order: vulnerabilities that fail Security, Blocker bugs, Critical bugs, Major bugs, then Critical and Major code smells. Code smells do not change the Security or Reliability rating, but they make up the technical debt behind the Maintainability rating, an Important metric that pauses the pipeline below A. Leave Minor and Info issues unless the user asks. Open each site and confirm it before you edit. Follow each group's **Remediation** route:
   - **fix recipe**: apply it here.
     - `findsecbugs:PATH_TRAVERSAL_IN` / `PATH_TRAVERSAL_OUT`: a file path is built from a value the code does not control, such as a request parameter or an asset or node name. Build it from a fixed base directory plus only the last segment of that value, `FilenameUtils.getName(name)`, which is the scanner's documented fix. Give temporary files a constant prefix and suffix. In test code, read fixtures with `getClass().getResourceAsStream(...)` or a JUnit `@TempDir` instead of a file path. If the value can never come from outside the code (a constant, an OSGi-configured directory), the finding is a false positive.
     - `java:S2095`, `java:S2168`, `java:S2276`, `AEM Rules:AEM-3`, `CQRules:ConnectionTimeoutMechanism`: as in [Fix, in this order](#3-fix-in-this-order).
     - Rules only the report names (`java:S2259`, `java:S3655`, `java:S2583`, `findbugs:IS2_INCONSISTENT_SYNC`, `java:S1948`, `AEM Rules:AEM-7`): the group's `Fix:` gives the recipe; apply it at the reported line. These need the report: the precheck cannot find them.
   - **Branch C, D, F or H**: hand the finding to that branch (template, dialog, Oak index, workflow model) in its own session; do not edit those files here.
   - **manual**: the rule needs the user's decision (`SupportedRunmode`, `CQRules:CQBP-75`, `BannedPath`, `ConfigAndInstallShouldOnlyContainOsgiNodes`), or has no recipe yet. Follow the rule documentation link; for a run mode, ask which Cloud run mode it maps to.
   - **third-party dependency**: the issue is in a package or library the build embeds (for example ACS AEM Commons). Never edit or overlay the vendor content. Tell the user which dependency it is, and that the fix is an upgrade, a replacement or removing it from the embed. Cloud Manager still counts it.
   - Suppress only a confirmed false positive, with `@SuppressWarnings("<value of the Rule column>")` on the member (never on the class) and a one-line reason. This is Cloud Manager's documented mechanism.
4. Re-run the static precheck **without** `--cm-issues`: the CSV still lists the issues you fixed, so its status stays `fail` until Cloud Manager scans again. Continue with the [Prove workflow](#prove-workflow) when coverage is in scope.
5. Report each issue as fixed, confirmed false positive, left to its owning branch, or left to a dependency upgrade. Name the detection gaps: those patterns need a review by hand before the next push, because the precheck will not catch them. Say that the next pipeline run confirms the fixes; never say Cloud Manager will pass.

## Gate-safe code (every branch that writes Java)

Use this checklist while you apply any Java pattern, so the gate is never the first to see the problem:

- Open every stream, reader, writer or file the new code creates in try-with-resources. Close only what the code opened.
- Close the `ResourceResolver` the code obtains (try-with-resources). Never keep a resolver, `Session` or manager in a field of a component, servlet or filter.
- Create an `Executors` pool in `@Activate` and shut it down in `@Deactivate`, or use the Sling Scheduler; never create one per call without closing it.
- Never `Thread.sleep` inside `synchronized`. No double-checked locking without `volatile`.
- Give HTTP clients connect and socket timeouts: [`{code-assessment}/outbound-call-timeouts`](../../code-assessment/outbound-call-timeouts/guide.md).
- Do not implement or extend `@ProviderType` product APIs.
- A new production class (a `JobConsumer`, a cache holder) is uncovered unless a test runs it. If the pinned characterization test does not, name the class in the Step 6 report as a coverage candidate for the Prove step.
