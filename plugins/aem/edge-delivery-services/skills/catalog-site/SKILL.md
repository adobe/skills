---
name: catalog-site
description: "Use when someone wants an AEM Edge Delivery site that showcases a collection or catalog of items (bottles, books, records, products, recipes, places) from a list or a spreadsheet export, with one page per item, a few highlighted items on the home page, and search and filters. Covers the content model, generating the item pages and their images into Source Bus, the query index that feeds the search, the catalog, featured and details blocks in assets/, and keeping the catalog working before anything is published. Run create-site first for a new site; for one block on an existing site use content-driven-development."
license: Apache-2.0
metadata:
  version: "1.0.0"
---

# Catalog site

A recipe that was built end to end (a bilingual collection of 65 items on Source Bus). Follow it rather than designing a new data model. Calls for Source Bus pages, media and sheets are in **da-content**, tokens in **da-auth**, block code rules in **building-blocks**. API reference: https://www.aem.live/docs/api.html.

## Content model

- **One page per item** at `/{lang}/{folder}/{slug}`: `h1`, image, description, then sections of default content. No data tables in the body.
- **Item data is page metadata**: one row per field (`Maker`, `Country`, `Type`, comma lists such as `Features`), `Template: item`, and `Details` listing the fields to show (`maker, country, type`). Don't author a `tags` row for your own data: the pipeline turns it into `article:tag`, not `<meta name="tags">`, so the index can't select it.
- **The details card is not authored**: `assets/scripts/item-details-auto-block.js` builds the `item-details` block from the metadata. Call it from `buildAutoBlocks`; it checks `main === document.querySelector('main')` because `buildAutoBlocks` also runs on header and footer fragments.
- **The query index is the data source** of the catalog: one index per language folder, defined in the config service (`assets/query.yaml`; `helix-query.yaml` is retired).
- **Home**: a `featured-items` block (rows: image, link, reason) and the `item-catalog` block (key/value rows: `Source`, `Search`, `Filters`, `Tags`, `Labels`). Labels live in the content, so each language translates its own.

## Steps

1. Images: get them into the media bus as in **da-content** (Source Bus section). Pages reference the resulting `media_` URL.
2. Generate the pages from the list with a script (HTML rules in **da-content**), and also `/{lang}/{folder}-data.json`, a sheet with the same columns as the index.
3. Create the index: `PUT` `assets/query.yaml` (adapted) to `https://admin.hlx.page/config/{org}/sites/{site}/content/query.yaml` with `Content-Type: text/yaml`.
4. Code: copy `assets/blocks/*` and `assets/scripts/*`, and call `item-details-auto-block.js` from `buildAutoBlocks`.
5. Push and preview the pages. Ask before publishing: publishing makes every item public.
6. After the owner's go-ahead, merge to `main` and publish. Wait about a minute, then check the total in `/{lang}/{folder}-index.json`.

## Traps

- **The index is built from published pages only.** In preview it is empty and the catalog looks broken. `assets/scripts/load-items.js` reads the index, then falls back to the `-data.json` sheet next to it.
- **Index updates are asynchronous** (30–60 s after publish or unpublish). Check after that, not before. Unpublishing removes the page from the index.
- A flow-style `query.yaml` fails with a raw JSON-schema dump (400 `AEM_BACKEND_CONFIG_TYPE_INVALID`): use block style.
- Removing an item: unpublish, un-preview and delete its pages, then regenerate the data sheet and any page that shows a count or features it.
