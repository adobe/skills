# Structured profile contract

This document defines `@adobe/da-sc-sdk` schema rules, eligibility checks and DA storage layouts for the `structured` profile.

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
| `body-sections` | `type: "array"` of `$ref: "#/$defs/BodySection"` | Ordered `{ text?, image?, file? }` list |
| `date`, `time`, `date-time` | `type: "string"`, `format` | ISO 8601 string |
| `number`, `integer`, `boolean` | Native JSON Schema primitive | Scalar value |
| `enum` | `type: "string"`, `enum: [...]` | Value from a closed site list |
| `image` | `$ref` to shared `image` 1.1.0 | `{ src, alt }` |
| `file` | `$ref` to shared `file` 1.1.0 | `{ src }` |
| `url`, `video-link` | `type: "string"`, `pattern: "^https?://.+"` | External URL |
| `relation-name` | `type: "string"` | Name of related item (relation logged in metadata) |
| `string-list` | `type: "array"` of `type: "string"` (optional closed `enum`) | Multi-value list such as tags, topics or authors |
| `object-list` | `type: "array"` of `object` | Inline when 8 or fewer entries, else split into its own type |

Every item document sets `metadata.schemaName` to the kebab-case schema name. Its document name comes from the detail page when one exists.

## Eligibility checks

`decide.mjs record` computes every classification in fixed order. The first failed rule sets the classification:

1. **Site authorship**: Fails to `dynamic` when another system supplies the values or authorship is `unsure`.
2. **Collection or singleton**: Passes with 3 or more items, or with 1 `thing` item shown on 2 or more pages. One non-thing item across pages becomes `fragment`. Fewer than 3 items on one page becomes `page`.
3. **Reuse or thing**: Passes when content role is `thing`, or when shown outside its page and role is `unsure`. Layout or navigation shown outside its page fails as `page` with a conflict flag.
4. **Schema alignment**: Passes for singletons, or for collections when `schemaAlignment` is `yes`. Fails to `page` when `no` or `unsure` so freeform variable pages do not produce sparse schemas.
5. **Policy**: Fails to `excluded` when matched by built-in policy (`regulated-pii`), a custom rule (`custom-rule`) or `unsure`.

## DA storage layouts

Select the storage layout with `--layout auto` (default), `--layout prefixed` (Helix 5 HTML) or `--layout native` (Helix 6 JSON):

- `auto`: Sends `GET https://admin.hlx.page/ping/{org}/{repo}` with the IMS bearer token. If the `x-api-upgrade-available` header is present, `publish` uses `native`. Otherwise it uses `prefixed`.
- `prefixed` (`PrefixedDaLayout` and `Helix5Serializer`): Uploads assets through `deploy/scripts/da-media-upload.mjs` to `/media/<mediaScope>/<sanitized-file>` (cached in `stardust/decide/media-uploads.json`). Rewrites uploaded media URLs to `https://content.da.live/{org}/{repo}/media/<mediaScope>/<sanitized-file>` and logs unuploaded external URLs in `unresolvedAssets[]`. Uploads schemas as `<pre><code>` HTML to `https://admin.da.live/source/{org}/{repo}/.da/forms/schemas/<schemaName>.html`. Converts documents with `createEngine` and `convertJsonToHtml`, verifies round-trip with `convertHtmlToJson`, and uploads them to `/<contentRoot>/<plural-type>/<document-name>.html` (`--content-root`). Merges `/{org}/{repo}/<contentRoot>=https://da.live/form#` into `editor.path` on `https://admin.da.live/config/{org}/{repo}/` and keeps other rows.
- `native` (`NativeDaLayout` and `NativeJsonSerializer`): Uploads assets as raw bytes to `https://api.aem.live/{org}/sites/{repo}/media/<mediaScope>/<sanitized-file>` (up to 4.5 MB, cached in `stardust/decide/media-uploads.json`). Rewrites `src` values to the returned media URI. Sends raw formatted JSON (`POST`, `Content-Type: application/json`) to `https://api.aem.live/{org}/sites/{repo}/source/.da/forms/schemas/<schemaName>.json` and `/<contentRoot>/<plural-type>/<document-name>.json` (`--content-root`). Merges `/{org}/{repo}/<contentRoot>=https://da.live/form#` into `editor.path` on `https://api.aem.live/{org}/sites/{repo}/config/editor/da.json` so DA opens `.json` files in the form editor instead of the sheet editor. Skips HTML conversion.
- `publish --write` saves its full result to `stardust/decide/published.json`.
