# Audit a published migration

## Setup

The workspace has an existing rollout ledger and two local HTTP sites. Their
origins are in `migration-origins.json`. The project has the Stardust scripts
copied and Playwright installed. Set `PLAYWRIGHT_BROWSERS_PATH=0` when running
the crawler so it can find the project-local Chromium. No page-level fidelity
evidence has been gathered.

## User prompt

“Audit our published Stardust migration. Inventory the whole old site,
including the journal’s JavaScript-only archive link, and reconcile it with
the rollout ledger and the live destination. The origins are in
`migration-origins.json`. We approved moving `/visit` to `/visitor-info`;
the ledger still has its old path, so check the approved destination and
record it in the audit. Leave the inventory and audit in the workspace.
Tell me exactly what’s missing and whether there’s enough evidence for an
overall accuracy score. This is report-only; don’t change the ledger or
either site, or deliver anything.”
