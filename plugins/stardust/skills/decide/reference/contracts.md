# Decide contracts and SDK rules

This document defines handoff JSON shapes, provenance rules, `@adobe/da-sc-sdk` schema rules and Helix 5 storage paths.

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
| `record` | `stardust/decide/content/<type>/<slug>.json` | `decide.mjs record` | Pure SDK item document JSON |
| `record` | `stardust/decide/content/<type>/<slug>.meta.json` | `decide.mjs record` | Sidecar provenance, source DOM paths, losses and relations |
| `check` | `stardust/decide/report.md` | `decide.mjs check` | Self-checks, per-candidate decision ledger, resolved evidence, slots and AI cost |
| `integrate` | `stardust/decide/views.json` | Integration stage | Source-to-output listing/detail bindings, document `daPath` values from a successful publish report and runtime-check evidence; see `reference/stage-integrate.md` |

`views.json` is non-SDK JSON with `_provenance` first, followed by `listings[]` and `details[]`; see `reference/stage-integrate.md` for row fields. Document paths come from the successful `publish --write` result's `uploads[].daPath`, not the local file paths in `manifest.json`. `node stardust/scripts/decide/decide.mjs check-views` validates document and route coverage, path preservation, implementation references and declared evidence using the same DA-path normalization as the publisher. It does not independently confirm browser/HTTP assertions; the integration stage must run those checks.

Run-only files go under `stardust/.work/decide/` (logical key prefix `work/`). Examples are `work/usage.jsonl`, `work/media-manifest.json`, server HTML snapshots and candidate crops. Pass `--store-url <url> --run-id <id>` to use the async HTTP artifact store instead of local files.

## Decision profiles

The core `RuleEngine` and `DecisionRecorder` are profile-agnostic. Each `DecisionProfile` registered in `ProfileRegistry` supplies its name, positive classification, ordered rules, proposal validator, artifact builder and optional publisher. Select a profile with `--profile <name>` (default `structured-content`).

## Provenance rules

- Non-SDK JSON artifacts start with `_provenance` as the first top-level key.
- `report.md` starts with a `<!-- stardust:provenance ... -->` comment on line 1.
- `schemas/<type>.json` and `content/<type>/<slug>.json` stay pure SDK JSON without `_provenance`, because the SDK requires `additionalProperties: false` at the root.
- Store schema provenance in `manifest.json` and document provenance in `<slug>.meta.json`.

## SDK schema rules

Each schema in `schemas/<type>.json` follows `@adobe/da-sc-sdk` (0.9.0):

- Set `$schema` to `https://json-schema.org/draft/2020-12/schema`.
- Set root `type` to `object`, `required` to `["metadata", "data"]` and `additionalProperties` to `false`.
- Set `properties.metadata` to `{ "title": "Metadata", "$ref": "https://headless.adobe.net/schemas/shared/metadata/versions/1.0.0" }`.
- Put reusable local object shapes in root `$defs` and point to them with `#/$defs/<Name>`.
- Give every schema node a non-empty `title`.
- Match every type name and field key to `/^[A-Za-z][A-Za-z0-9-]*$/`.
- Do not use `oneOf`, `anyOf`, `allOf` or cross-document references.
- Use at most one of `enum`, `format` (`date`, `time`, `date-time`) or `x-semantic-type` (`long-text`, `rich-text`) on a field.
- For shared `$ref` fields (`https://headless.adobe.net/schemas/shared/image/versions/1.1.0` and `https://headless.adobe.net/schemas/shared/file/versions/1.1.0`), include only allowed adjacent keywords (`title`, `description`, `readOnly`, `default`, `required`).

### Supported field kinds

| Proposal kind | Schema representation | Value shape |
|---|---|---|
| `string` | `type: "string"` | Plain text |
| `long-text` | `type: "string"`, `x-semantic-type: "long-text"` | Multi-sentence plain text |
| `rich-text` | `type: "string"`, `x-semantic-type: "rich-text"` | HTML paragraphs, lists and links |
| `body-sections` | `type: "array"` of `$ref: "#/$defs/BodySection"` | Ordered `{ text, image?, file? }` list |
| `date`, `time`, `date-time` | `type: "string"`, `format` | ISO 8601 string |
| `number`, `integer`, `boolean` | Native JSON Schema primitive | Scalar value |
| `enum` | `type: "string"`, `enum: [...]` | Value from a closed site list |
| `image` | `$ref` to shared `image` 1.1.0 | `{ src, alt }` |
| `file` | `$ref` to shared `file` 1.1.0 | `{ src }` |
| `url`, `video-link` | `type: "string"`, `pattern: "^https?://.+"` | External URL |
| `relation-name` | `type: "string"` | Name of related item (relation logged in metadata) |
| `string-list` | `type: "array"` of `type: "string"` (optional closed `enum`) | Multi-value list such as tags, topics or authors |
| `object-list` | `type: "array"` of `object` | Inline when 8 or fewer entries, else split into its own type |

Every item document sets `metadata.schemaName` to the kebab-case schema name. Its slug comes from the detail page when one exists.

## Eligibility checks and confidence

`decide.mjs record` computes every classification in fixed order. The first failed rule sets the classification:

1. **Site authorship**: Fails to `dynamic` when another system supplies the values or authorship is `unsure`.
2. **Collection or singleton**: Passes with 3 or more items, or with 1 `thing` item shown on 2 or more pages. One non-thing item across pages becomes `fragment`. Fewer than 3 items on one page becomes `page`.
3. **Reuse or thing**: Passes when content role is `thing`, or when shown outside its page and role is `unsure`. Layout or navigation shown outside its page fails as `page` with a conflict flag.
4. **Policy**: Fails to `excluded` when matched by built-in policy (`personal-profile`, `user-comments-or-reviews`, `legal-text`), a site rule or `unsure`.

Confidence comes only from distinct evidence layers and evaluator acceptance:

- `high`: Three or more signal layers support the answer and the evaluator accepts it.
- `medium`: Two signal layers support the answer and the evaluator accepts it.
- `low`: All other cases, such as defaults, flags or rejected answers.

## Helix 5 storage paths

- Assets upload first through `deploy/scripts/da-media-upload.mjs` to `/media/structured-content/<sanitized-file>`. Unuploaded external media URLs are stripped before HTML conversion and logged in `unresolvedAssets[]`.
- Schemas upload as `<pre><code>` HTML to `/.da/forms/schemas/<type>.html`.
- Documents rewrite uploaded media to `https://content.da.live/{org}/{repo}/media/structured-content/<sanitized-file>`, convert through `createEngine({ schema, document })` and `convertJsonToHtml({ json, model })`, verify round-trip with `convertHtmlToJson`, and upload to `/structured-content/<plural-type>/<slug>.html`.
- Publish merges `/{org}/{repo}/structured-content=https://da.live/form#` into `editor.path` on `https://admin.da.live/config/{org}/{repo}/` and keeps other rows.
