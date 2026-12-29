# Stage 6: Evaluate

Check every answer from Stage 3 and Stage 5 in a fresh evaluator context. Write the result to `stardust/decide/evaluation.json`.

## Context isolation rule

The evaluator MUST run in a fresh context. Pass ONLY:

- `stardust/decide/facts.json` (summary and cited evidence entries)
- `stardust/decide/looks.json`
- `stardust/decide/measures.json`
- The proposed choices from `groups.json` and `proposal.json` WITHOUT the lead agent chain of thought or persuasive rationale

Work in batches of up to 12 candidates on large sites.

## Evaluation rubric

Reject an answer when any check below fails and give a concrete reason for rework:

1. **Candidate groups and identity**: Every unit in a candidate shares the same content kind. Same-item links match real shared values or href links in `facts.json`.
2. **Site authorship**: Runtime evidence supports the answer. Third-party widgets, live feeds or values that change between reads are not marked `yes`.
3. **Content role**: Hero banners, call-to-action bands and promo strips are marked `layout`, not `thing`. Domain records with typed slots are marked `thing`.
4. **Schema alignment**: Reject `yes` when items have variable freeform layouts, weak slot alignment or mostly empty optional fields. Reject `body-sections` when interleaved media are rare.
5. **Policy exclusion**: Regulated or private personal data and items excluded by a custom rule are never marked `none`.
6. **Type names**: Names are singular, match site terms, avoid generic labels (`item`, `card`, `section`) and do not duplicate another candidate.
7. **Field choices**: Static slots (`varies: false`) and sparse slots are excluded. Required fields have `fillRate` equal to `1`. Enum fields cite closed-list proof. Every field kind fits all sample values.

## Rework cap and round history

- Record every evaluation round in `rounds[]` (`round`, `accepted`, optional `reworkChanges` and `rejectedAnswers`). Never delete earlier rounds when a candidate passes after rework.
- If the evaluator rejects an answer, return only that candidate and the rejection reason to `group` or `propose`.
- Increment `reworkRounds` for that candidate.
- Stop after two rework rounds. When `reworkRounds` reaches `2` and an answer is still rejected, keep `accepted: false` in `evaluation.json`. `decide.mjs record` then applies the safe default answer and adds a flag.

## Output schema (`stardust/decide/evaluation.json`)

```json
{
  "_provenance": {
    "writtenBy": "stardust:decide",
    "writtenAt": "2026-12-08T10:20:00Z",
    "stage": "evaluate",
    "readArtifacts": [
      "stardust/decide/facts.json",
      "stardust/decide/measures.json",
      "stardust/decide/proposal.json"
    ],
    "synthesizedInputs": []
  },
  "candidates": [
    {
      "candidateId": "cand-events",
      "accepted": true,
      "reworkRounds": 1,
      "rounds": [
        {
          "round": 0,
          "accepted": false,
          "rejectedAnswers": [
            { "question": "typeNaming", "reason": "Generic name used." }
          ]
        },
        {
          "round": 1,
          "accepted": true,
          "reworkChanges": "Renamed candidate type from card to event.",
          "rejectedAnswers": []
        }
      ],
      "rejectedAnswers": []
    }
  ]
}
```
