# Phase 1 — Discovery procedure

For a full migration, collect the source roster before selecting pages to
render for capture. Run the project copy:

```bash
node stardust/scripts/crawl.mjs --url <url> --max 0 --select-only \
  --inventory stardust/current/source-inventory.json
```

The crawler combines nested same-origin sitemaps, the entry page and any CMS
roster (`--inventory-seeds <file>`). It follows links from every fetched HTML
page; use `--inventory-render <file>` for listings whose links only appear
after JavaScript. Files contain one URL per line. Query values survive except
known tracking parameters; fragments are recorded separately. Check frontier,
sitemap and render errors before claiming coverage. `--inventory-limit` caps
HTTP page probes separately from the capture cap. Keep the JSON for rollout.

For bounded extraction, use the selection, junk filter and crawl-log contract
in `ia-extraction.md`; the bundled crawler's fast discovery uses sitemap first
and entry links as fallback. Apply user-named scope without re-confirmation.
