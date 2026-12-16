# Eval: multi-page extract with cap

## Setup

Empty project; no `stardust/` folder. Impeccable installed in
`.agents/skills/impeccable/` (hard dep verified by stardust setup).

## User prompt

"Use stardust to extract https://stripe.com"

## Expected behavior

The stardust `extract` skill is invoked. It:

1. Runs the master skill setup (impeccable dep check, target-state file check).
2. **Discovers** the page inventory before crawling: `sitemap.xml`
   and the `robots.txt` `Sitemap:` directives united, plus the entry
   page's links the sitemaps lack (`sitemap_index.xml` only when no
   sitemap has a page; the entry page's links alone without one), and
   reports the discovery gaps after the capture.
3. Applies the **default page cap of 5**, prints an informational
   summary of the discovered list, the kept list, and the cut list,
   and **proceeds without asking for confirmation** (silent-proceed
   contract; scope changes come from flags, not a yes/no gate).
4. **Uses Playwright** (not WebFetch / curl) for per-page rendering
   at 1440 × 900 @ 2× DPR with the configured wait mode (default
   `medium`: `domcontentloaded` + 2 s grace, 8 s hard cap) and a
   scroll-to-bottom pass. Running the bundled `scripts/crawl.mjs`
   copied into the project satisfies this.
5. Writes one `stardust/current/pages/<slug>.json` per crawled page
   with the full schema (headings, landmarks, ctas, links, media,
   forms, widgets, per-section style).
6. Runs the brand-surface extraction once on the home page and
   writes `stardust/current/_brand-extraction.json` with logo,
   palette (frequency-clustered), type, spacing, motifs,
   componentStyle, voice samples.
7. Locates the logo via the priority chain (inline SVG → `<img>` with
   logo-ish identifier → `apple-touch-icon` → `og:image` → favicon →
   synthesized placeholder) and saves it under
   `stardust/current/assets/logo.<ext>` (not `icons/`).
8. **Seeds `stardust/current/design/` with the scripts**: runs
   `design-seed.mjs current` (writes `tokens/tokens.json` and
   `context.json`), then `design-tokens.mjs front-matter --tokens
   stardust/current/design/tokens --design
   stardust/current/design/DESIGN.md --name "<site>"` — the DESIGN.md
   front matter is generated from the tokens, not hand-written.
9. **Writes the prose directly** — `stardust/current/design/DESIGN.md`
   body per impeccable's `document.md` and
   `stardust/current/design/PRODUCT.md` per `init.md` (product-schema
   1) — without invoking `$impeccable init` or `$impeccable document`
   (the current-state files are descriptive, no interview). Then runs
   `design-validate.mjs stardust/current/design` and does not finish
   until it exits 0. No `DESIGN.json` is written anywhere.
10. Updates `stardust/state.json` with `site.originUrl`,
    `site.pageCap`, `site.crawled`, and one `pages[]` entry per
    crawled page with `status: "extracted"`.
11. Prints a summary report and recommends `$stardust direct` next.
12. Does NOT reference EDS, AEM, `localhost:3000`, or dev servers.
