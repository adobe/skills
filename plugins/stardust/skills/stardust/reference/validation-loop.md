# Validation loop

The recursive validate-and-fix loop of `skills/stardust/SKILL.md`
§ Validation rule, step by step. The principle: type checks and
test suites verify code correctness; only browser rendering verifies
*feature* correctness.

For HTML the user will see (prototypes, migrated pages, the brand-review
HTML):

1. Render in Playwright (file:// for static, or local dev server), through
   `browser.mjs` (`skills/stardust/SKILL.md` § Setup, step 7).
2. Capture at desktop **1440×900**, tablet **768×1024** and mobile
   **390×844** the usual rendered-page checks (screenshot, console,
   network, exceptions, overflow, a11y quick-pass, interaction smoke).
3. **If any issue is found, fix it and re-run the loop.** Iterate
   recursively until either (a) no issues remain or (b) the fix needs user
   input — in which case surface the question and stop. Do not report a
   task complete with known issues outstanding.
4. Save the final clean-pass screenshots to `stardust/validation/<artifact>/<viewport>.png`
   so reviewers can compare without re-running.

Per-sub-skill validation specifics live in each skill's reference docs —
notably `../../extract/reference/playwright-recipe.md` (the canonical recipe),
`../../prototype/reference/motion-validation.md` (motion-specific gates), and
`../../prototype/SKILL.md` Phases 2.5–2.8 (the critique / audit / adapt /
motion gate cascade).
