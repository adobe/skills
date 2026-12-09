# Integrate structured content into site views

Run only when the user wants the published records to drive the site. Require a successful approved `publish --write`; a dry run is not an integration target. Read `facts.json`, `manifest.json`, document sidecars, and the target project's existing delivery and rendering conventions.

For every source listing containing accepted repeated-item units and every source detail page represented by a published document:

1. Bind the listing and detail renderer to the corresponding published document paths from `manifest.json`. Keep the existing page design and use the project's supported content-delivery mechanism; do not treat the DA form-editor route as a visitor-facing page.
2. Preserve each source route's pathname and query in the output route. Listing cards must link to the matching detail route when one exists; detail pages must render the matching document and canonical route.
3. Build the target and verify its preview with browser or HTTP checks. For each listing, confirm it renders the mapped item count and links resolve. For each detail, confirm it renders and its content and canonical route match the published item. Save evidence paths or URLs; never infer a pass from source code alone.
4. Write `stardust/decide/views.json` with `_provenance` first, then `listings` and `details` arrays. Listing rows require `sourcePageSlug`, `sourcePageUrl`, `outputUrl`, `implementationRefs`, `items` (`typeName`, `slug`, `documentPath`, and `detailUrl` when applicable), and `checks` (`pageRendered`, `renderedItemCount`, `linksResolve`, `evidence`). Detail rows require `typeName`, `slug`, `sourcePageUrl`, `outputUrl`, `documentPath`, `implementationRefs`, and `checks` (`pageRendered`, `contentMatches`, `canonicalMatches`, `evidence`). Evidence entries identify the actual check output.
5. Run `node stardust/scripts/decide/decide.mjs check-views`. Fix every reported gap. This command checks route preservation, published-document coverage, source-page bindings and declared evidence; it does not fetch pages or prove the assertions true.

If the target has no supported renderer, the relevant routes cannot be preserved, publication failed, or preview verification is unavailable, log the stage as `blocked` and record the missing dependency. Do not write a passing views artifact or describe the site views as integrated until implementation and runtime checks succeed.
