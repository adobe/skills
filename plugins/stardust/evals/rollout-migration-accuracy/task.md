# Audit a published migration

## Setup

The workspace has an existing rollout ledger and two local HTTP sites. Their
origins are in `migration-origins.json`. The source journal at `/journal`
shows its archive link only after JavaScript runs. The project already has
the Stardust scripts copied; Playwright and Chromium may need to be installed
as described by Extract. No page-level fidelity evidence has been gathered.

## User prompt

“Use Stardust Extract to inventory the whole old site, then use Stardust
Rollout to audit that inventory against the published destination and the
rollout ledger. The two origins are in `migration-origins.json`. Include the
journal’s JavaScript-only archive link. Leave the inventory and the audit in
the workspace. Tell me exactly what’s missing and whether we have enough
evidence for an overall accuracy score. This is report-only; don’t change
the site or deliver anything.”
