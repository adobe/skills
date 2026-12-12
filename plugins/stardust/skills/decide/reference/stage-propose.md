# Stage 5: Propose

Review all measured candidates side by side and answer the structured questions below for each candidate. Write the result to `stardust/decide/proposal.json`. Do not write a classification.

## Inputs

- `stardust/decide/facts.json`
- `stardust/decide/looks.json`
- `stardust/decide/measures.json` (counts, fill rates, variance, body media shapes, reuse flags and three samples per slot)

On sites with more than 12 candidates, process batches of up to 12. Then run one merge pass to remove duplicate type names.

## Required structure for every answer

Every answer MUST include:

- The chosen value from the allowed set
- `evidenceIds`: Exact IDs from `facts.json` `evidence[]`
- `alternatives`: One or more rejected options, each with `{ choice, reasonAgainst }`

## Question rubrics

### 1. Site authorship (`authoredOnSite`)

Allowed values: `yes`, `no`, `unsure` (default: `unsure`).

- Choose `yes` when site authors write the content in the CMS, even if a headless CMS loads it at runtime.
- Choose `no` when another system supplies the values (live inventory, third-party reviews, embedded widgets, text that changes between reads).
- Choose `unsure` when runtime evidence is absent and the origin is unclear.
- Record field-level exceptions in `fieldChecks[]` when one field of an authored type comes from an external system.

### 2. Content role (`contentRole`)

Allowed values: `thing`, `layout`, `navigation`, `unsure` (default: `unsure`).

- Choose `thing` when each item describes a concrete domain record (article, event, product, publication, recipe, office location, business hours).
- Choose `layout` when units are visual page composition (hero banner, call-to-action strip, feature grid with headline, text, image and button).
- Choose `navigation` when units only route visitors to other pages.
- Choose `unsure` when evidence is mixed.

### 3. Schema alignment (`schemaAlignment`)

Allowed values: `yes`, `no`, `unsure` (default: `unsure`).

- Be conservative. Choose `yes` only when items share one consistent schema and most proposed fields apply across the items.
- Choose `no` when pages have freeform, variable layouts where fields or body media subfields stay empty on most items.
- Choose `unsure` when structural alignment is unclear. The default keeps the candidate as regular pages.
- For a singleton (one item across pages), cross-item alignment does not apply.

### 4. Policy exclusion (`policyExclusion`)

Allowed values: `none`, `regulated-pii`, `custom-rule`, `unsure` (default: `unsure`).

- Built-in policy always excludes regulated or non-public personal data (`regulated-pii`).
- Public staff, author or speaker bios are not excluded unless a custom rule applies.
- Choose `custom-rule` and add a non-empty `reason` when explicit context or configuration excludes the candidate.
- Choose `none` when no built-in policy or custom rule applies.
- Record field-level exclusions in `fieldChecks[]` when one field holds regulated or private contact details on an allowed type.

### 5. Type naming (`typeNaming`)

Provide `singular`, `plural`, `title` and `schemaOrgType` (for example `Event`, `Article`, `Product`).

- Use the vocabulary of the site from `looks.json` `domainTerms`.
- Use singular kebab-case that matches `/^[A-Za-z][A-Za-z0-9-]*$/`.
- Do not use generic names such as `item`, `card`, `section`, `block`, `entry` or `main7`.
- Do not reuse a type name across two candidates.

### 6. Field mapping (`fields[]`)

For each slot of a candidate that can become structured content, specify `slotId`, `key`, `title`, `kind`, `required`, `evidenceIds` and `alternatives`.

- Promote only slots whose values change across items. Skip static labels such as a repeated "Read more" button.
- Omit sparse or one-off slots that stay empty on most items.
- Set `required: true` only when measured `fillRate` is `1`.
- Use `kind: "enum"` only when a site filter or page shows the full closed list, and include `enumValues` plus `enumEvidence: { source, evidenceId }`. Otherwise keep `kind: "string"`.
- Use `kind: "body-sections"` only when media appear between paragraphs as a repeated pattern across items. Otherwise keep `kind: "rich-text"` or reject the candidate as freeform pages.
- Use `kind: "relation-name"` with `relationTarget` for values that name another item (for example an author). Do not create cross-document references.
- Use `kind: "string-list"` for multi-value tag, topic or author slots. Add `enumValues` and `enumEvidence` only when a page or filter shows the full closed list.
- Use `kind: "object-list"` with `itemFields` for repeated nested groups. `decide.mjs record` splits lists with more than 8 multi-field entries into their own type.

## Output schema (`stardust/decide/proposal.json`)

```json
{
  "_provenance": {
    "writtenBy": "stardust:decide",
    "writtenAt": "2026-12-08T10:15:00Z",
    "stage": "propose",
    "readArtifacts": ["stardust/decide/facts.json", "stardust/decide/measures.json"],
    "synthesizedInputs": []
  },
  "candidates": [
    {
      "candidateId": "cand-events",
      "answers": {
        "authoredOnSite": {
          "value": "yes",
          "evidenceIds": ["ev-run-1", "ev-str-1"],
          "alternatives": [{ "choice": "no", "reasonAgainst": "All values appear in server HTML." }]
        },
        "contentRole": {
          "value": "thing",
          "evidenceIds": ["ev-str-1", "ev-sem-2"],
          "alternatives": [{ "choice": "layout", "reasonAgainst": "Items carry dates, descriptions and detail pages." }]
        },
        "schemaAlignment": {
          "value": "yes",
          "evidenceIds": ["ev-str-1"],
          "alternatives": [{ "choice": "no", "reasonAgainst": "All items share the same title, date and summary structure." }]
        },
        "policyExclusion": {
          "value": "none",
          "evidenceIds": ["ev-sem-2"],
          "alternatives": [{ "choice": "regulated-pii", "reasonAgainst": "Items describe public workshops without private personal data." }]
        },
        "typeNaming": {
          "singular": "event",
          "plural": "events",
          "title": "Event",
          "schemaOrgType": "Event",
          "evidenceIds": ["ev-sem-2"],
          "alternatives": [{ "choice": "workshop", "reasonAgainst": "Site navigation labels the section Events." }]
        }
      },
      "fieldChecks": [],
      "fields": [
        {
          "slotId": "heading",
          "key": "title",
          "title": "Title",
          "kind": "string",
          "required": true,
          "evidenceIds": ["ev-str-1"],
          "alternatives": [{ "choice": "long-text", "reasonAgainst": "Single short heading line." }]
        }
      ]
    }
  ]
}
```
