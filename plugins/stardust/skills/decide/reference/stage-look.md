# Stage 2: Look

Extract the domain vocabulary of the site and describe the visual crop of each candidate unit group. Write the result to `stardust/decide/looks.json`.

## Inputs

- `stardust/decide/facts.json` (navigation labels, URL patterns, headings, declared types and unit summaries)
- Candidate crops under `stardust/.work/decide/crops/` or page screenshots under `stardust/current/assets/screenshots/`

## Procedure

1. Log stage start with `ledger.mjs decide look start`.
2. Extract site domain terms from navigation labels, page titles, URL patterns and headings. Cite the evidence IDs from `facts.json` for every term.
3. Group signature clusters into batches of up to 12. Send each batch to a fast helper agent to write a short visual description for each crop.
4. If `facts` ran offline and no crops exist, use the page screenshot or record `"crop-unavailable"` with the slot summary.
5. Write `stardust/decide/looks.json` with `_provenance` as the first key.
6. Append cost and duration rows for each helper call and lead call to `stardust/.work/decide/usage.jsonl`.
7. Log stage end with `ledger.mjs decide look end`.

## Helper prompt template

Give each helper agent one batch of at most 12 crops:

> Describe what each image shows in one or two plain sentences. State whether it shows a content item, a list of items, a promo layout band or navigation chrome. Name the visible fields such as title, date, price, photo or download link. Return JSON only.

## Output schema (`stardust/decide/looks.json`)

```json
{
  "_provenance": {
    "writtenBy": "stardust:decide",
    "writtenAt": "2026-12-08T10:00:00Z",
    "stage": "look",
    "readArtifacts": ["stardust/decide/facts.json"],
    "synthesizedInputs": []
  },
  "domainTerms": [
    {
      "term": "Events",
      "singular": "event",
      "evidenceIds": ["ev-sem-2", "ev-str-15"]
    }
  ],
  "cropDescriptions": [
    {
      "signature": "li.event-card",
      "cropPath": "stardust/.work/decide/crops/events_u1.png",
      "summary": "Event card with a photo, workshop title, calendar date and short summary.",
      "visualRole": "content-item"
    }
  ]
}
```
