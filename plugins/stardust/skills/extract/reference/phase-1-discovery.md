# Phase 1 — Discovery procedure

For a full migration, collect the source roster before selecting pages to
render for capture. Run the project copy:

```bash
node stardust/scripts/crawl.mjs --url <url> --max 0 --select-only \
  --inventory stardust/current/source-inventory.json
```

The crawler combines nested same-origin sitemaps, the entry page, settled
spec inclusions, and any CMS roster (`--inventory-seeds <file>`). It follows
links from every fetched HTML page; use `--inventory-render <file>` for listings
whose links appear only after JavaScript. Files contain one URL per line. Query
values survive except known tracking parameters; fragments are recorded
separately. Check the frontier and sitemap and render errors before claiming
coverage. `--inventory-limit` caps HTTP page probes separately from the capture
cap. Keep the JSON for rollout.

For bounded extraction, use `ia-extraction.md` for discovery, junk filtering,
selection and the `_crawl-log.json` contract. The crawler unites sitemaps
(including those in `robots.txt`) with entry links and uses entry links alone
without a sitemap. When the user names N, use link-first order; otherwise use
the page-type checklist and ranking. Apply user-named scope without
re-confirmation; report what was kept, filtered or cut.
