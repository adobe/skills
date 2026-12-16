# Setup detail — Playwright install and the bundled crawler

Consumed by SKILL.md § Setup, step 1.

**`--no-save` installs are ephemeral.** Any later real `npm i` (e.g. a setup step
adding a devDependency) prunes non-manifest packages, silently
removing playwright mid-pipeline. Every downstream skill that
renders (prototype, migrate, deploy, diff) must re-run the
import-resolvability probe — and re-install on failure — at the
start of its own run, not assume extract's install survived.

**Bundled crawler.** `skills/extract/scripts/crawl.mjs` is a
runnable reference implementation of this whole sub-command —
browser config + bot-management fallback, consent dismissal, wait
+ scroll, the capture list, per-page full-page screenshots
(`assets/screenshots/<slug>.png`, consumed by the Phase 2.5
vision gate), response validation, and the §
Capture-hygiene hardening (visibility filter, interstitial drop,
SPA-shell flag, modal `textContent` capture, tracking-pixel
discounting, cross-page duplicate detection). Prefer invoking it over
hand-rolling a Playwright script per run; extend its in-page
`capture()` to cover any recipe field it doesn't yet emit.
