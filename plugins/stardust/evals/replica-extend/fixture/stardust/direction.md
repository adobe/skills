---
_provenance:
  writtenBy: stardust:replica
  writtenAt: 2026-11-21T09:10:00Z
  againstInput: http://localhost:8780/
  readArtifacts:
    - stardust/current/design/
---

# Direction — preserve mode (same-design migration)

Mode: PRESERVE. The target spec is the captured current state of http://localhost:8780/,
promoted verbatim (no direct invocation, no creative decisions).

Promoted: stardust/current/design/ → design/ (at 2026-11-21T09:10:00Z).

Permitted deltas: ONLY the entries of stardust/replica/inconsistency-register.md
(empty — pure replica).

Fidelity: ia verbatim · design verbatim · content verbatim.
