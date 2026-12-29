# Stage 3: Group

Decide which units belong to the same candidate kind and which units represent the same individual item across pages. Write the result to `stardust/decide/groups.json`.

## Inputs

- `stardust/decide/facts.json` (`units`, `signatureGroups`, `relationalLinks`, `hints`, `evidence`)
- `stardust/decide/looks.json` (`domainTerms`, `cropDescriptions`)

## Question 1: Candidate grouping

Decide which extracted units represent the same kind of content.

### Criteria

- Combine units that share a signature, URL pattern or slot structure into one candidate.
- Merge a card group with its detail-page units when cards link to those detail pages and share values.
- Merge layout variants that hold the same fields for the same kind of thing.
- Keep unrelated page sections as separate candidates so every extracted unit belongs to one candidate.
- Exclude header, footer, navigation and consent banners (already filtered in `facts.json`).

### Required fields per candidate

- `candidateId`: Stable kebab-case identifier (for example `cand-events`)
- `unitIds`: Array of exact `unitId` values from `facts.json`
- `externalItemCount`: Optional integer when pagination or a list count proves more items exist outside the capture
- `evidenceIds`: Exact IDs from `facts.json` `evidence[]`
- `alternatives`: Rejected group choices, each with `{ choice, reasonAgainst }`

## Question 2: Same-item links

For every relational link candidate or cross-page copy, classify the pair as `same-item`, `different-item` or `unsure`.

### Criteria

- Answer `same-item` when a card links to a detail page with the same title, date or image. Also answer `same-item` when two pages show identical content values.
- Answer `different-item` when two units share a layout or section heading but describe different records.
- Answer `unsure` when evidence is incomplete. The default treats `unsure` pairs as separate items.

### Generic example (`example.org`)

- `events:u1` (card "Spring Workshop" on `https://example.org/events` with href `/events/spring`) and `events__spring:u1` (detail article "Spring Workshop") -> `same-item`.
- `events:u4` (promo band on `/events`) and `about:u1` (identical promo band on `/about`) -> `same-item`.
- `events:u1` ("Spring Workshop") and `events:u2` ("Summer Summit") -> `different-item`.

## Output schema (`stardust/decide/groups.json`)

```json
{
  "_provenance": {
    "writtenBy": "stardust:decide",
    "writtenAt": "2026-12-08T10:05:00Z",
    "stage": "group",
    "readArtifacts": ["stardust/decide/facts.json", "stardust/decide/looks.json"],
    "synthesizedInputs": []
  },
  "candidates": [
    {
      "candidateId": "cand-events",
      "unitIds": ["events:u1", "events:u2", "events:u3", "events__spring:u1"],
      "externalItemCount": 3,
      "evidenceIds": ["ev-str-1", "ev-rel-1"],
      "alternatives": [
        {
          "choice": "keep cards and detail pages separate",
          "reasonAgainst": "Cards link directly to detail pages with matching titles and dates."
        }
      ]
    }
  ],
  "sameItemMatches": [
    {
      "sourceUnitId": "events:u1",
      "targetUnitId": "events__spring:u1",
      "relationship": "same-item",
      "evidenceIds": ["ev-rel-1"],
      "alternatives": [
        {
          "choice": "different-item",
          "reasonAgainst": "Both units show the same title and date and the card links to the page."
        }
      ]
    }
  ]
}
```
