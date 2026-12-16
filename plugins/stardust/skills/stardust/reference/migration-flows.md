# Two migration flows

The chains, the phrases that choose between them, and the planning aids of
each flow — read by the master skill before it answers a migration ask
(`skills/stardust/SKILL.md` § Two migration flows — pick one, never mix,
which keeps the guards: never chain `prepare-migration` with `replica`,
stamp `flow` before delegating, explicit switching, name the flow first).

When the user wants to migrate a site to AEM Edge Delivery (or any clean
front end), the ask decides whether the design is kept or changed: a
migration keeps its design unless the ask says to redesign it. That
selects the flow; the downstream chain is shared.

- **Scoping, before either flow:** "scope / estimate / plan / spec the
  migration of X", "which pages use block X", a redirect or 404 inventory →
  `spec`. Flow-neutral: it never stamps `flow`.
- **Redesign while migrating:** `extract` → `direct` → `prototype`, or in
  one orchestrated step `prepare-migration` (the prep cascade with
  confirmation gates) → `migrate` → `deploy` (one-page pilot) /
  `rollout` (whole site).
- **Keep the current design (re-platform):** `replica` → `migrate` →
  `deploy` / `rollout`. `replica` **subsumes the prep cascade in preserve
  mode** — `extract --prep` is its Phase 1, a mechanical
  direction-preservation step replaces `direct --prep`, and gated
  archetype recreation (measured source-fidelity gate per breakpoint)
  replaces `prototype --prep`.
- **New design from a donor, same content:** `reskin` — content is
  byte-gated, design comes from another live site or local prototypes.
- **Both migration flows carry the dynamic surface by default.** The
  pre-import gate (`prepare-migration` 4.5 / `replica` Phase 2, with
  `migrate` as the safety net) runs the stardust `dynamics` skill Phases 1–3 so
  every API, search box, form, modal, player, tag and client-rendered
  surface gets a disposition before import; `rollout` D2 implements the
  reproducible rows and `qa` replays parity. Never for redesign-only
  work (`uplift`, a bare `extract`): dynamics is a migration concern.

## Choosing

Read the ask before any sub-skill loads:

- **Keep-design phrases select `replica` without a question:** "exact
  replica", "1:1", "pixel-perfect", "faithful", "same design", "keep the
  current design", "as is", "re-platform only", "migrate keeping the
  design", or a direction phrase that pins every axis unchanged
  (`ia-fidelity: verbatim` with palette, type and density all pinned).
- **Redesign phrases select the redesign flow:** "redesign", "modernise",
  "refresh", "new look", "rethink", "reimagine" — any phrase that moves a
  design axis. Only an explicit phrase does; nothing is inferred.
- **Anything else** ("migrate X to EDS") is a faithful migration: `replica`, `flowSource: "default"`, no
  question, interactive and hands-off alike. The first response carries
  replica's flow line ("Flow: replica — the design is kept. Say `switch to
  redesign` now if it is to change."), so the one decision stays visible.
  With 1,000+ sitemap URLs and no spec, it adds "Large site: say `spec
  first` to scope it." Offered only, never in hands-off mode.

## Recording

The sub-skills enforce the stamped `flow`: `migrate`, `deploy`, `rollout` and a
migration-intent `extract` refuse to start a migration on a project with
`state.json` and no `flow`; `prepare-migration` refuses under
`flow: replica` and `replica` under `flow: redesign`.

## Planning aids belong to one flow

Redesign: the `prepare-migration`
plan and its phase gates, the canon, module catalogs, template plans of
the "learn the template, then compile" kind. Keep-design: `replica`'s
inconsistency register and `progress.json`, the archetype gate ledgers,
`rollout` waves. (Recorded: a same-design
migration adopted a redesign-only "train the template, then compile" plan
and spent an hour, 45 turns and 36 M tokens before reverting it; another
loaded `prepare-migration` for a keep-design ask on a plugin that already
described the two flows — description without a guard did not hold.)
