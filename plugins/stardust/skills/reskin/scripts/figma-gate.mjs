#!/usr/bin/env node
// skills/reskin/scripts/figma-gate.mjs — Figma checks on a reskin page. One CLI, steps in ./figma-gate/,
// the Figma capture helpers of figma-donor.mjs in ./figma/:
//   boxes  the Figma box trees of the included modules, built once from the cached capture
//          (.work/reskin/figma/, never the network) and cached in .work/reskin/gates/figma-boxes/.
//   join   B0: every mapping.md slot that renders as a module is one section of the page, in order, with
//          its module's Figma frame; a page that drifted from the mapping stops here. --target preview joins
//          a deployed preview: the reskin page's slots found in the preview's authored form (.plain.html).
//          Every step with a --url takes --target preview: the join's sections of the settled preview are what
//          geometry, ramp and pixel measure, each checks entry by its previewSelector, else one derived from its text.
//   geometry  B1: the sizes, offsets, gaps and paddings the checks file pairs with Figma nodes or tokens.
//   ramp   B3: the :root token block and the type of every Type entry, through donor-probe.mjs.
//   pixel  B2: advisory pixel share of each section against its slice of the frame image, where the
//          frame's copy is the page's copy (replica's pixel-compare.mjs).
//   register  B4: the divergence register of the step results already on disk (no browser).
//   all    join → geometry → ramp → pixel → register in one run, with summary.json and the ledger fragment.
//   type-css  the CSS of every Type entry from its Figma text node (figma-gate/type-css.mjs), written to
//          <dir>/reskin/figma-type/<slug>.css and into the reskin page, so B3 passes by construction.
//   exact  (f) Figma-only: the whole page at every breakpoint frame against Figma's render, blocking bar.
//   library  (f) Figma-only: every variant of every kit block on its library page, blocking bar.
// Writes go only under <dir>/.work/reskin/gates/ (type-css: also reskin/figma-type/ and the page). Under a sticky --confidential capture, every
// subcommand first checks that .work/ and reskin/figma-checks/ are git-ignored.
// --help answers before any helper import, so it works even from a partial copy of the scripts.
// Exit codes: 0 pass · 1 a blocking check failed · 2 usage or setup · 3 bot challenge on a live target
// · 124 no verdict (a step crashed or timed out: re-run, never a fix iteration).
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

export const HELP = `Usage:
  node figma-gate.mjs boxes [--module Mn | --node <id>] [--depth 3] [--dir stardust]
  node figma-gate.mjs join --page <slug> --url <url|file> [--dir stardust]
  node figma-gate.mjs join --page <slug> --url <preview url> --target preview --reskin <file> [--dir stardust]
  node figma-gate.mjs geometry --page <slug> --url <url|file> [--dir stardust]
  node figma-gate.mjs ramp --page <slug> --url <url|file> [--dir stardust]
  node figma-gate.mjs pixel --page <slug> --url <url|file> [--dir stardust]
  node figma-gate.mjs register --page <slug> [--target preview] [--dir stardust]
  node figma-gate.mjs page --page <slug> --url <url|file> [--type <page type>] [--dir stardust]
  node figma-gate.mjs all --page <slug> --url <url|file> [--type <page type>] [--dir stardust]
  node figma-gate.mjs type-css --page <slug> --url <file|localhost url> [--dir stardust]
  node figma-gate.mjs exact --page <slug> --url <url|file> [--bar 3] [--height-tol 8] [--dir stardust]
  node figma-gate.mjs library --url-pattern <url with {block}|{page}> [--block a,b] [--bar 3] [--size-tol 2] [--dir stardust] [--out <dir>]
  (geometry, ramp, pixel, page and all take --target preview --reskin <file> like join;
   register takes --target preview alone, to read the preview run's files;
   geometry, ramp, pixel, register and all take --waiver-budget <pct>)

Figma checks on a reskin page, against the capture figma-donor.mjs made (offline: no token, no network).

boxes    the Figma box trees of the modules curation-rules.json includes. Reads the current capture's
         nodes.json once per file version and caches one tree per root under
         <dir>/.work/reskin/gates/figma-boxes/<file-key>/<version>.json; later runs are answered from
         that cache, even after nodes.json is gone. A box is { id, name, type, x, y, w, h, layout,
         text, fill, fillKind, children }: x and y are relative to the root, layout is
         { mode, padding [t, r, b, l], gap } on an auto-layout frame, hidden layers are dropped.
         --module Mn   print that module's outline (id, type, name, x,y, w×h, layout; a TEXT node: family, weight,
                       size/line height, ls <letter spacing>, colour, text: the styles the coverage floor keys by)
         --node <id>   print the outline of any captured node id, nested I…;… ids included
         --depth <n>   outline depth, 0 = the root only (default 3)
         neither       build the cache for every included module and print "<Mn> <frame id> <w>×<h>"
join     B0, the section join. Opens the page (a file path, a file: or localhost URL, or an http(s) URL) in
         plain Chromium at 1440 and reads its main section[data-slot] elements in document order. Every
         mapping.md row that renders (status mapped or new-module) must be exactly one top-level section, in
         the table's order, whose data-module is the row's Donor module and whose text holds the slot's first
         heading (content-model.json); a Donor module must be included in curation-rules.json. A chrome row
         whose Donor module is named (the header or footer drawn from the kit's Header / Footer component; its part
         read from the slot id, then the module cell, then Content: header|nav|navigation|masthead → header, footer →
         footer) joins the page's header or footer element as section "header" or "footer": the first of
         header[data-canon], .site-header, #site-header, header outside main (the same for footer; on a preview the
         decorated header / footer). Its module must be included; a part the page lacks, or two rows mapping one
         part, is drift. Checks file entries keyed "header" / "footer" measure it and the coverage floor counts it: a
         mapped part with no entry is a floor problem like any section (skip spends the waiver budget). A chrome row
         naming no module ("—") and carried-invisible rows need no section. Each problem starts "section drift:". Writes
         <dir>/.work/reskin/gates/<slug>/figma/join.json (figma-preview/ on --target preview; each section's slot, module, Figma frame, selector
         and document index), prints one PASS or FAIL line and exits 1 on drift.
         --target preview joins a deployed preview instead: --url is its http(s) URL, --reskin the reskin page (the file
         whose data-slot sections mapping.md describes). The preview is opened and settled first (a block that never
         decorates is exit 124 "stalled decoration: ..."). The reskin page is joined to mapping.md as above; then each slot
         is found in the preview's authored form (<url>.plain.html, read as text) as the first non-empty top-level <div>
         after the previous slot's whose text holds the slot's first heading (a split sub-slot has its parent's and may
         share one). A slot with no text in content-model.json (an image-only slot) is placed after the others: the
         first non-empty <div> no slot took between its previous and next slots' that holds one of its images (same alt
         text or file name), else the first such <div> by document order, with a "  note: s03: no anchor text in
         content-model.json: placed by ..." line; none free is drift ("s03 has no anchor text and no free plain section
         after s02 and before s04 in .plain.html"). A <div> holding nothing, or only a metadata or section-metadata block, is empty and keeps its index.
         A slot with no authored section, a slot found before the previous one and a non-empty authored section no slot
         took are "section drift: ..." ("section drift: plain section 3 matches no slot"). Each slot is then found the same
         way in the decorated page, and its selector is "main > div:nth-child(k)" of the decorated div holding its heading
         (index k - 1): decoration may prepend a section (a hero block) or drop an empty one, so k is not the authored
         position. A slot that moved gets one line under the PASS line ("  note: s01: decoration moved plain section 1 to
         main > div:nth-child(3): ...") and an entry in join.json notes; a heading in no decorated div, a slot out of order
         there or two slots in one decorated div are "section drift: s02: anchor "..." not in any decorated main > div"
         and the like. join.json records regime "preview".
         Advisory, never a failure: each slot whose authored <div> does not hold the EDS block deploy Step 2 names its
         module (curation-rules.json modules[].eds, else figma/eds-map.mjs on the module name; ../deploy/SKILL.md § 2)
         gets a "  naming: ..." line and an entry in join.json naming ("s02: M2 is the EDS block "cards" (deploy Step 2
         D11) but plain section 2 authors columns"); a module that is default content (D1) must author no block.
geometry B1. Runs the join first (drift stops here, exit 1), validates the checks file, then measures every
         geometry entry on the page (one page load per width) against the same measure taken from its Figma
         node (relative to the module root) or its token: width, height, left, right, top, gapX, gapY and
         the paddings, within tolerancePx (default 1: measure-live rounds to whole px, Figma has half pixels).
         Prints "geometry PASS n/n" or "geometry FAIL k/n" plus one indented line per failing entry; a root width
         entry of a section in a rail page's grid column (narrower than main by mapping "rail") is UNASSERTED, its
         reason printed, out of n and noted " (k unasserted)"
         ("<slot> <id> <measure> (node <id>): 540 vs 560 (±1)", or "unmeasurable: <why>" when the selector
         matched nothing, a gap has fewer than two matches or the box has no size); writes
         <dir>/.work/reskin/gates/<slug>/figma/geometry.json (figma-preview/ on --target preview); exit 1 on any FAIL. Each result carries root, the
         checks root (the section's root node for the entry's width) it was measured against.
ramp     B3. Runs the join first (drift stops here, exit 1), validates the checks file, then asserts through
         donor-probe.mjs (one run per width, no overflow sanity): the :root block that donor-tokens.json
         yields (every custom property verbatim, at the first section's width) and, for every type entry,
         six computed styles of the section's selector against the Figma text node: fontSize, fontWeight,
         lineHeight and letterSpacing in px (the last two within 0.1px), fontFamily (first family) and
         color; the rules' weightMap and familyEquivalence apply to the Figma side. Prints "ramp PASS n/n"
         or "ramp FAIL k/n" plus one indented line per failing entry ("<slot> <id> <property> (node <id>):
         16px vs 14px", ":root <name>: ..." for a custom property); writes ramp-spec.<w>.json, ramp.<w>.md,
         ramp.<w>.json and ramp.json under <dir>/.work/reskin/gates/<slug>/figma/ (figma-preview/ on --target preview); exit 1 on any FAIL.
         A property the Figma node gives no value for (no font size, a fill that is not one visible solid
         color, ...) is recorded as UNASSERTED in ramp.json, never failed: the verdict reads "ramp PASS n/n
         (k unasserted)" with one indented "advisory" line per property. A fontFamily whose declared first family
         matches Figma's but is not the font the page renders (no loaded @font-face of it covering the element's
         weight and style, and not installed; a generic family is served) is UNSERVED, "declared Inter, served
         fallback": neither a PASS nor a FAIL. The verdict reads "ramp PASS n/n (j unserved)" (n leaves it out) with
         one indented "font.unserved" line each; the ledger records each as a residual of class font.unserved.
         Token values written as literals outside :root (a color that equals a :root value) are listed in
         one "advisory" line and never change the exit code. A probe that cannot run is exit 124; one that exits 2 (its own setup error) is exit 2 with its message,
         and a bot challenge is exit 3. Every result carries root (null for a :root entry), the checks root its entry was
         measured against. On --target preview the probe is given --wait-eds (the preview's decoration settles first; a
         stall is exit 124).
pixel    B2, advisory. Runs the join first (drift stops here, exit 1), validates the checks file, then for
         every section crops its slice out of the cached frame image (the PNG figma-donor.mjs captured,
         taken at 1×; a size within 1px of the frame box fits, Figma rounds a fractional box up; any
         other size is n/a) and compares it with an element screenshot of the section
         at its width through replica's pixel-compare.mjs (a = Figma slice, b = page; the number never
         fails). Only where the frame's copy is the section's copy (visible text, whitespace and case
         ignored): otherwise the section is "n/a: frame content differs". Also n/a: no frame image
         (re-run figma-donor.mjs capture), a PNG of another size, pixel mode off (needs why). Mode
         fixture screenshots the section's data-slot selector on fixtureUrl instead of the page (a local hand-made
         stand-in, on a preview too).
         Prints "pixel advisory" ("ERROR (exit 124) pixel no verdict" when a comparison hit its deadline), the uncalibrated reference classes (light text 3%, inverted 3.5%,
         raster ground 4%: orientation, not a bar) and one line per section: "<slot> 0.42% (text 1.10%,
         Δh 0)" (differing pixels overall and over the frame's text boxes, height delta Figma − page)
         or "<slot> n/a: <why>"; an indented line names each first font family the section uses
         that the page does not render (no loaded @font-face, not installed; a generic family is
         served). Writes <slot>.figma.png, <slot>.page.png, <slot>.diff.png,
         <slot>.text-boxes.json and pixel.json under <dir>/.work/reskin/gates/<slug>/figma/ (figma-preview/ on --target preview; results carry root).
         Exit 0, or 124 when a comparison hit its deadline (no verdict: re-run). On --target preview the screenshot is
         the decorated section at the join's selector once the decoration has settled; the number stays advisory.
register B4, the divergence register. Reads join.json and whichever of geometry.json, ramp.json and
         pixel.json the earlier steps left under <dir>/.work/reskin/gates/<slug>/figma/ (figma-preview/ with --target
         preview: the run to read; no browser, no --url; a missing join.json is exit 2: run the join first), and the
         checks file as it stands now, for its waivers and coverage (a missing or invalid one is exit 2). A step with no
         file is "not run": the register lists it, and no section is mandated unless both geometry.json and ramp.json exist.
         Six classes: mandated (a joined module section whose geometry and type entries all pass, whose text styles
         all have a type entry and that has no waiver; UNASSERTED and UNSERVED ignored; and whose results are of the checks file as it
         stands: one for every entry id, from steps that recorded the section's checksStamp), waived (one row per waiver of a section, a
         skip included: the node's name and id, or the mobile or desktop root, its why in quotes, and how many text styles and text
         nodes it drops at which width; a section with a waiver is never mandated), unmandated (each failing entry, a
         failing :root token included; a "stale" row for a section whose results are not of this checks file: re-run all),
         out-of-kit (each new-module mapping row), conflict (a Figma text color below WCAG contrast in a root the
         section checks, its alpha composited over its solid ground: 4.5, or 3 for large text; gradient and image grounds are
         skipped, and so is a translucent color with no opaque ground behind it, named in a "Contrast not assessed" line)
         and pre-existing (each flag in ledger.json pages.<slug>.flags, the ledger being optional).
         Rows carry the Figma node and a file link; under --confidential the links are left out. A row's node is the
         checks root its results were measured against (their root), the join's module frame for a mandated section
         whose results carry none, the waived node (a mobile or desktop waiver's root; the section's root for a skip or
         when the module frame holds none), and the
         entry's own node for a failing entry with none. The register's regime is the
         join's.
         Writes register.json and register.md (counts, rows, a "Not run" line, then the pixel results as
         an advisory block with the uncalibrated reference classes) beside the step files, prints
         "register written: mandated 1 · waived 0 · unmandated 1 · …" and the register.md path; exit 0.
page     The page-match gate, blocking: when the page's type is bound to a Figma page template, the page must
         match it at 80% or more. The type is --type, else <dir>/state.json pages[] entry for the slug (type); the
         binding is <dir>/reskin/template-binding.json types.<type>.template. No binding file, no type, or a type
         bound to null prints "page SKIP: <type> has no bound template (section approach)", writes page.json
         { page, type, skipped: true, reason } and exits 0. A type the binding lists but binds to null while the
         file has templates prints "page REVIEW: no template fit <type> (best <label> <score>)" (types.<type>
         .candidates[0]), adds review to page.json and exits 1. Opens the page at the template's desktop frame width
         (1440 by default) and reads its top-level main section[data-slot] in order (data-module,
         data-template-section); on --target preview the join's sections (drift: exit 1). A page section pairs with a
         template section (templates.<id>.sections, header and footer excluded) by mapping.json
         pages.<slug>.slots.<id>.templateSection, else data-template-section, else an equal module, else an equal kind
         (the module's kind in the binding, or its EDS block; default content is text; never "other"): greedy in page
         order, each template section once. A page section that pairs with none is an extra, out of the score (its
         own join, geometry and ramp still check it). structure = (presence + order) / 2: presence = template
         sections paired ÷ template sections, order = paired sections in template order (longest run) ÷ paired.
         visual = the mean grid similarity (12×8 cells of mean RGB, 1 − mean |Δ| / 255) of each paired section's
         screenshot and its slice of the template image (canon-source/assets/screenshots/<rootShot>.png cropped at
         the frame's offset and the section's y and height); with a mobile frame and mobileSections the same at the
         mobile width, and visual is the mean of both. score = 0.6 · structure + 0.4 · visual; with no renderable
         template image, score = structure ("visual: null (no template image)"). Writes page.json and the crops
         (page/<slot>.<desktop|mobile>.{template,page}.png) under <dir>/.work/reskin/gates/<slug>/figma/
         (figma-preview/ on --target preview):
           { page, url, regime, type, template, label, score, pass, structure: { presence, order, inOrder,
             structure, matched: [{ slot, module, node, name, kind, index, by }] }, visual: { score, desktop,
             mobile, sections: [{ width, slot, node, name, similarity, reason? }], reason? },
             missing: [{ node, name, kind }], extras: [{ slot, module }] }
         Prints "page PASS 86% vs <label> (structure 90%, visual 80%)" or "page FAIL ...", then "  missing: <name>
         (<kind>)" per unpaired template section, "  extra: <slot> <module>" per extra, and "  order: ..." when
         order < 1. Exit 1 below 80%.
all      The whole run: join, page, geometry, ramp, pixel, register. The page is joined and the checks file
         validated once, and every step works from that result. The page step runs only when
         <dir>/reskin/template-binding.json exists (with none it prints its SKIP line and stays out of the summary
         and the fragment); a type it leaves unbound is "n/a: <reason>", or "needs-review: <why>" when the file has
         templates and none fit the type. First it deletes the previous page.json, geometry.json,
         ramp.json, pixel.json, register.json, register.md, summary.json, floor-problems.txt and the per-width
         ramp files (ramp-spec.<w>.json, ramp.<w>.md, ramp.<w>.json) of its own regime's directory, so a drifted
         or crashed run never feeds stale files to the register or the summary. A join drift ends in exit 1 with geometry, ramp
         and pixel "not run: section drift" (the register still runs, with nothing mandated and "join drift"
         under Not run). A step that throws anything but a usage error or a bot challenge is "CRASH: <message>" (exit 124);
         a usage error (a missing input, an invalid checks file) stops the run with exit 2. Prints one
         verdict line per step: PASS, FAIL, advisory, or for a step with no verdict "ERROR (exit 124) <step> CRASH:
         <message>", "ERROR (exit 3) <step> CHALLENGE: <message>", "FAIL <step> not run: section drift" (every line
         matches run-bg's default verdict filter), then
         the ledger fragment as JSON, then the register.md path. Exit: the first present of 2, 3, 124, 1, 0
         (a step that throws code 3, a bot challenge, is verdict "CHALLENGE: <message>" and exit 3; the
         other steps still run).
         Writes <dir>/.work/reskin/gates/<slug>/figma/summary.json (figma-preview/ on --target preview):
           { _provenance, page, url, regime, figma: { version }, steps: { <step>: { verdict, exit, detail } },
             waiverBudget: { limitPct, required, excused, mobileRequired, mobileExcused, raised }, ledgerFragment,
             invocation }
         ledgerFragment is what the agent copies to ledger.json pages.<slug>.gates.figma (never a file key); with
         --target preview its regime is "preview" and it goes to pages.<slug>.gates.deployed.figma, and the recorded
         invocation names --target preview and --reskin:
           { regime, figmaVersion, join: PASS | FAIL, page?: "PASS 86% vs <label>" | "FAIL 71% vs <label>" | "n/a: <why>"
             | "needs-review: <why>" (only with a binding file), geometry: "PASS n/n" | "FAIL k/n", ramp (the same over
             asserted results, " (k unasserted)" / " (j unserved)" appended), pixel: "<slot> <pct>%, <slot> n/a: <why>, ...",
             register: the counts line, coverage: "text styles <covered>/<total> · widths <w1>,<w2> · waived <n>"
             (over every module section; a section skip counts as a waiver), literals: <token literals outside :root>,
             waiverBudget?: <pct, only when --waiver-budget is given>, invocation }
         A step that did not run carries its verdict instead ("not run: section drift", "CRASH: <message>").
         Run it under run-bg when it may exceed a shell's limit:
           run-bg.mjs start --name figma-<slug> --dir stardust/.work/reskin/bg -- node <scripts>/figma-gate.mjs all --page <slug> --url <url|file>
           run-bg.mjs wait figma-<slug> --dir stardust/.work/reskin/bg
type-css Runs the join (drift stops here, exit 1) and validates the checks file like ramp, then writes the type of
         every Type entry from its Figma text node, through the same normalizers, weightMap and familyEquivalence as
         ramp: one rule per entry on its selector scoped to its section, each branch raised by :not(#figma-type) (one
         more per narrower width), color in a rule of its own that leaves :hover, :focus-visible and :active to the
         page, the narrower widths in @media (max-width) blocks (899px across the 900px line, else the midpoint), a
         color equal to a :root token value as var(<token>). Writes <dir>/reskin/figma-type/<slug>.css and puts it in
         the page as its last <style data-figma-type> (replacing one already there) when --url is a file;
         stream-render.mjs puts it in every later render of <slug>. Prints "type-css <r> rule(s) for <n> type
         entr(ies) → <file>", then "fonts to serve: <family>, …" (each first family the rules name; one the page does
         not load is font.unserved in ramp). Two entries with one selector at one width and different styles are
         "FAIL type-css conflict <width> <selector>: <a> vs <b>" (exit 1): give them distinct selectors. Local only:
         --target preview is exit 2 (deploy lifts the rules into block CSS).
--dir <d>  the stardust directory (default stardust).
--waiver-budget <pct>  the share of the coverage floor waivers may excuse, 0 to 100 (default 25); recorded in summary.json,
         the ledger fragment and the invocation.
--target local|preview  the regime of --url (default local: the reskin page). preview is a deployed (aem.page) page and takes
         every step with a --url (join, geometry, ramp, pixel, all; register takes it only to say which run to read). A
         preview run keeps its files in <slug>/figma-preview/ beside the local run's <slug>/figma/, so neither
         deletes the other's evidence. The sections are the join's, main > div:nth-child(k) of the decorated page, and each checks entry is
         measured by its previewSelector, else its selector, scoped to that section. An entry with no previewSelector whose
         selector finds fewer elements there than on the reskin page gets one derived: its elements found again in the
         preview's section by their text (deepest match, same tag first), named by their path from it; a line
         "previewSelector: derived n, kept k, not derived m" and one "warn:" line per entry left on its selector, written
         to preview-selectors.json. A selector that still matches nothing is "unmeasurable", a FAIL, never a skip. Each of those steps opens the preview and waits for the EDS decoration
         first (a stall is exit 124), and every step file records regime "preview". preview needs --reskin <file>;
         local does not take --reskin. The preview must be reachable without auth: HTTP 401 or 403 from it is exit 2
         (a protected preview is out of scope).

Checks file <dir>/reskin/figma-checks/<slug>.json (written by the agent from the boxes outlines):
  { "version": 1, "page": "<slug>", "sections": { "<slot>": {
      "node"?: "<id>"                    the section root, default the join's module frame; or an outermost instance/variant in it
      "width"?: 1440                     default the root's width
      "roots"?: { "<width>": "<id>" }    another outermost instance or variant of the module, for entries with that width
      "skip"?: "<why>"                   replaces the required geometry and type entries (and the floor)
      "waive"?: [ { "node": "<id>" | "width": "mobile" | "desktop", "why": "<why>" } ]   lowers the coverage floor below
      "absent"?: [ { "node": "<id>", "why": "<the source has no …>" } ]   module parts the slot's content does not fill
      "geometry": [ { id, selector, previewSelector?, measure, node | nodes: [a, b] | token, index?: 0, width?, tolerancePx?: 1, why? } ],
      "type": [ { id, selector, previewSelector?, node, width? } ],
      "pixel"?: { "mode": "auto" | "fixture" | "off", "fixtureUrl"?, "why"? } } } }
  selector resolves inside the section: a plain selector as a descendant of it, ":scope" as the section itself (":scope",
  ":scope > .a .b"); a comma list is scoped branch by branch, a comma inside :is(), :where(), :not() or an attribute value
  is not a branch. A branch that begins with a sibling combinator (":scope + p") would leave the section: exit 2.
  ids are g1.. and t1.. per section. A joined chrome section is keyed "header" or "footer" (its selector is the
  page's header / footer element; ":scope" is that element).
  previewSelector (a string, scoped the same way) is the selector on a deployed preview (--target preview), whose blocks
  rebuild the markup the reskin page was written with; without it the preview derives one (above). --target local never reads it.
  measure: width left right top height gapX gapY paddingTop paddingRight paddingBottom paddingLeft.
  gapX and gapY take exactly two nodes; token is a path in donor-tokens.json holding one px value.
  top and height are content-dependent: they need tolerancePx and why. tolerancePx above 1 needs why.
  A padding measure needs an auto-layout node; a type node must be TEXT; every node sits inside the root
  of its width. fixture needs fixtureUrl, off needs why. Every problem is listed at once (exit 2) and also written, one
  per line, to floor-problems.txt beside the step files; the error ends with its path (run-bg wait shows the last lines).
  Coverage floor, computed from Figma (not from this file): at every width a section is checked at (its root and each
  roots entry), every text style of that root (first font family, size, weight, line height and letter spacing to
  0.1px, colour) needs a type entry at that width whose node has the style; at the base width every image size of the
  root (an IMAGE-filled node at least 32px a side, by rounded width × height; smaller is an icon) needs a width entry
  on an image node of that size, whose selector picks the img, picture, video, svg or canvas, or the element painting
  its own background-image (a wrapper is unmeasurable). Every root (node, each roots entry) is the
  module frame itself or an outermost component or instance inside it (no instance between it and the frame; never a
  TEXT node, a plain frame or a node of another module), at least half as wide as the width it is checked at, and holds
  a text style unless the module frame has none. A module frame that holds a mobile variant (a component or instance
  named "mobile", 320 to 480 wide) needs a roots entry up to 480 wide that is one of those variants (the desktop
  root's own set, when the frame holds several), keyed at the variant's own width (its box's w: "414", not a phone
  width such as 360: geometry and type would be held to a width the variant was not drawn at), and some root is
  checked wider than 480. waive is the only way below the floor, and needs a why: { node } on a frame drops that subtree
  (a documentation panel, notation text), on a TEXT node waives that style, on an image node its size; { width: "mobile" } waives the mobile root,
  { width: "desktop" } the root above 480. absent names a module part (a frame or TEXT node) the slot's content does
  not fill: it is not rendered, no content is written for it, and its subtree leaves the floor without spending the
  waiver budget (a style it shares with a filled part stays). No entry may measure a node in it, and a root whose every
  text part is absent is a problem: the module does not fit the content. Waiver budget, per checks file: waivers and skips excuse at most 25% of the
  floor's items (each root's text styles and the base root's image sizes, plus those of a waived mobile or desktop root and of a skipped section;
  --waiver-budget raises it), and never every mobile root the floor requires: over it is a problem (exit 2).
  A module frame that is itself the root holds its documentation frames and every variant: name the desktop instance
  in "node".
Writes go only under <dir>/.work/reskin/gates/. After a capture --confidential, every subcommand first
asserts that <dir>/.work/ and <dir>/reskin/figma-checks/ are git-ignored (exit 2 with the lines to add).
exact    (f) EXACT FIDELITY, Figma-only sites: the page against Figma's own render of each of its
         breakpoint frames (reskin/figma-renders.json, written by figma-donor.mjs renders). Per frame: a
         viewport at the frame's width, lazy content scrolled in, a full-height screenshot, replica's
         pixel-compare. PASS when the differing-pixel share ≤ --bar (default 3) and |height delta| ≤
         --height-tol px (default 8); one FAIL row exits 1. Prints a row per breakpoint and the page's
         similarity (100 − mean share). Writes <dir>/.work/reskin/gates/<slug>/exact/ (page, diff PNGs,
         summary.json with the ledger fragment reskin-ledger record copies to gates.exact). It also checks
         that the donor's font families (donor-tokens.json type) render on the page; a FAIL while one is not
         served is classed font.unserved, a residual an agent may accept after reading the diff.
library  (f) the block library, every block used on a page or not: --url-pattern's {block} is each kit
         block's key, {page} its EDS library page (figma-renders.json library.<key>.eds.page: the EDS block
         deploy Step 2 names it, e.g. http://localhost:3000/library/{page} → /library/cards for Teaser); on it
         every Figma variant of the block is the element [data-kit-component="<variant id>"] (its .<EDS
         block> child when it holds one; the whole element for default content), screenshot at 1440 (a mobile/tablet variant at its own width) against the variant's
         render. PASS when share ≤ --bar and |width|, |height| delta ≤ --size-tol px (default 2); a
         variant missing from the page, or a page that does not load, is FAIL. --block limits the run.
         Prints per block "PASS|FAIL <block> <n>/<m> variants · similarity <pct>%", then failing rows.
         Writes <dir>/.work/reskin/gates/_library/summary.json (--out another directory).
Exit codes: 0 pass · 1 a blocking check failed · 2 usage or setup (missing input or capture)
            · 3 bot challenge on a live target · 124 no verdict: a step crashed or timed out; re-run once, the
            same 124 twice is a residual (needs-owner), never a fix iteration.`;

// The regime flags of the steps that take a --url.
const TARGET_VALUES = ['--target', '--reskin'];

const SPEC = {
  exact: { values: ['--page', '--url', '--bar', '--height-tol', '--dir'], bools: [], positional: [] },
  library: { values: ['--url-pattern', '--block', '--bar', '--size-tol', '--dir', '--out'], bools: [], positional: [] },
  boxes: { values: ['--module', '--node', '--depth', '--dir'], bools: [], positional: [] },
  join: { values: ['--page', '--url', ...TARGET_VALUES, '--dir'], bools: [], positional: [] },
  geometry: { values: ['--page', '--url', ...TARGET_VALUES, '--waiver-budget', '--dir'], bools: [], positional: [] },
  ramp: { values: ['--page', '--url', ...TARGET_VALUES, '--waiver-budget', '--dir'], bools: [], positional: [] },
  pixel: { values: ['--page', '--url', ...TARGET_VALUES, '--waiver-budget', '--dir'], bools: [], positional: [] },
  register: { values: ['--page', '--target', '--waiver-budget', '--dir'], bools: [], positional: [] },
  page: { values: ['--page', '--url', '--type', ...TARGET_VALUES, '--dir'], bools: [], positional: [] },
  all: { values: ['--page', '--url', '--type', ...TARGET_VALUES, '--waiver-budget', '--dir'], bools: [], positional: [] },
  'type-css': { values: ['--page', '--url', ...TARGET_VALUES, '--waiver-budget', '--dir'], bools: [], positional: [] },
};

// The name of an unknown flag, cut at the first character that cannot be part of one (`--flag=<value>`).
const flagName = (a) => a.match(/^--[\w-]+/)?.[0] ?? a;

export function parseArgs(argv, UsageError) {
  const [cmd, ...rest] = argv;
  if (!cmd) throw new UsageError(`no command\n${HELP}`);
  const spec = SPEC[cmd];
  if (!spec) throw new UsageError(`unknown command "${cmd}"\n${HELP}`);
  const opts = {};
  const positional = [];
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (spec.values.includes(a)) {
      const val = rest[i + 1];
      if (val === undefined || val.startsWith('--')) throw new UsageError(`${a} needs a value`);
      opts[a.slice(2)] = val;
      i += 1;
    } else if (spec.bools.includes(a)) opts[a.slice(2)] = true;
    else if (a.startsWith('--')) {
      const name = flagName(a);
      throw new UsageError(name === a ? `unknown flag ${a} for ${cmd}` : `unknown flag ${name} for ${cmd}: a flag and its value are separate arguments (${name} <value>)`);
    } else positional.push(a);
  }
  if (positional.length < spec.positional.length) throw new UsageError(`${cmd} needs ${spec.positional.join(' ')}`);
  if (positional.length > spec.positional.length) {
    throw new UsageError(`unexpected argument "${positional[spec.positional.length]}"`);
  }
  return { cmd, positional, opts };
}

// A partial copy of the scripts is a setup error with the fix, not a module stack trace.
async function helper(name, sub = 'figma-gate') {
  try { return await import(`./${sub}/${name}.mjs`); } catch (e) {
    if (e?.code !== 'ERR_MODULE_NOT_FOUND' || !String(e.message).includes(`${sub}/${name}.mjs`)) throw e;
    const err = new Error(`the ${sub}/ helpers are missing beside figma-gate.mjs: copy the reskin scripts recursively (cp -R <plugin>/skills/reskin/scripts/. stardust/scripts/reskin/)`);
    err.code = 2;
    throw err;
  }
}

async function boxesStep({ dir, opts, log, UsageError }) {
  const [{ loadBoxes, outline }, { readInputs, includedModules }] = await Promise.all([helper('boxes'), helper('io')]);
  const depth = opts.depth === undefined ? 3 : Number(opts.depth);
  if (!Number.isInteger(depth) || depth < 0) throw new UsageError(`--depth must be a non-negative integer, got "${opts.depth}"`);
  if (opts.module && opts.node) throw new UsageError('--module and --node are alternatives: pass one');

  if (opts.node) {
    const { roots, missing } = loadBoxes(dir, [opts.node]);
    if (missing.length) throw new UsageError(`node ${opts.node} is not in the capture, a narrowed one: re-capture the whole file with figma-donor.mjs capture <figma-url> --refresh (no --frames, no --max-frames)`);
    for (const line of outline(roots[opts.node].box, depth)) log(line);
    return 0;
  }

  const modules = includedModules(readInputs(dir, null, ['rules']).rules);
  if (opts.module) {
    const id = modules.get(opts.module);
    if (!id) throw new UsageError(`no included module ${opts.module} in ${dir}/reskin/curation-rules.json (included: ${[...modules.keys()].join(', ') || 'none'})`);
    const { roots, missing } = loadBoxes(dir, [id]);
    if (missing.length) throw new UsageError(`${opts.module} (${id}) is not in the capture, a narrowed one: re-capture the whole file with figma-donor.mjs capture <figma-url> --refresh (no --frames, no --max-frames)`);
    for (const line of outline(roots[id].box, depth)) log(line);
    return 0;
  }

  const { roots, missing } = loadBoxes(dir, [...modules.values()]);
  if (missing.length) {
    const lost = [...modules].filter(([, f]) => missing.includes(f)).map(([m, f]) => `${m} (${f})`);
    throw new UsageError(`included module frame(s) not in the capture: ${lost.join(', ')}: the capture was narrowed: re-capture the whole file with figma-donor.mjs capture <figma-url> --refresh (no --frames, no --max-frames)`);
  }
  for (const [m, f] of modules) log(`${m} ${f} ${roots[f].box.w}×${roots[f].box.h}`);
  return 0;
}

function logDrift(result, log) {
  log(`FAIL join: ${result.problems.length} problem(s), the page drifted from mapping.md`);
  for (const p of result.problems) log(`  ${p}`);
}

function logJoin(result, log) {
  if (!result.pass) { logDrift(result, log); return; }
  log(`PASS join: ${result.sections.length} section(s) joined to Figma modules (${result.sections.map((s) => `${s.slot} → ${s.module ?? 'new module'}`).join(', ')})`);
  for (const n of result.notes ?? []) log(`  note: ${n}`);
  for (const n of result.naming ?? []) log(`  naming: ${n}`);
}

// The Target of a step's --url: the reskin page (local) or a deployed preview.
async function targetFor(opts) {
  const { localTarget, previewTarget } = await helper('target');
  return opts.target === 'preview' ? previewTarget(opts.url, { reskin: opts.reskin }) : localTarget(opts.url);
}

async function joinStep({ dir, opts, log, UsageError }) {
  if (!opts.page) throw new UsageError('join needs --page <slug>');
  if (!opts.url) throw new UsageError('join needs --url <url|file>: the page to join');
  const [{ readInputs, workDir }, { runJoin }] = await Promise.all([helper('io'), helper('join')]);
  const inputs = readInputs(dir, opts.page, ['mapping', 'contentModel', 'rules']);
  const target = await targetFor(opts);
  const result = await runJoin({ target, inputs, out: workDir(dir, opts.page, target.regime), page: opts.page });
  logJoin(result, log);
  return result.pass ? 0 : 1;
}

// What prepare derived for the entries with no previewSelector (preview regime only): one line, then one warn line per
// entry left on its selector (it measures as before, so an unmeasurable one still fails).
function logSelectors(ready, log) {
  const s = ready?.selectors;
  if (!s || (!s.derived.length && !s.kept && !s.missed.length)) return;
  log(`previewSelector: derived ${s.derived.length}, kept ${s.kept}, not derived ${s.missed.length} (preview-selectors.json)`);
  for (const m of s.missed) log(`  warn: ${m.key}: ${m.why}`);
}

async function geometryStep({ dir, opts, log, UsageError, ready: given }) {
  if (!opts.page) throw new UsageError('geometry needs --page <slug>');
  if (!opts.url) throw new UsageError('geometry needs --url <url|file>: the page to measure');
  const [{ prepare }, { runGeometry }] = await Promise.all([helper('prepare'), helper('geometry')]);
  const ready = given ?? await prepare({ dir, slug: opts.page, url: opts.url, target: await targetFor(opts), waiverBudget: opts.waiverBudget });
  if (ready.drift) {
    logDrift(ready.join, log);
    return 1;
  }
  if (!given) logSelectors(ready, log);
  const { pass, results } = await runGeometry({ target: ready.target, join: ready.join, checks: ready.checks, boxes: ready.boxes, tokens: ready.tokens, out: ready.out });
  const failing = results.filter((r) => r.status === 'FAIL');
  const unasserted = results.filter((r) => r.status === 'UNASSERTED');
  const n = results.length - unasserted.length;
  const note = rampNote(unasserted.length, 0);
  const kit = kitNote(ready.join.sections);
  log(`geometry ${pass ? (n ? `PASS ${n}` : 'NOT CHECKED 0') : `FAIL ${failing.length}`}/${n}${note}${kit}`);
  for (const r of [...failing, ...unasserted]) log(`  ${r.slot} ${r.id} ${r.measure}${r.node ? ` (node ${r.node})` : ''}: ${r.detail}`);
  return pass ? 0 : 1;
}

async function rampStep({ dir, opts, log, UsageError, ready: given }) {
  if (!opts.page) throw new UsageError('ramp needs --page <slug>');
  if (!opts.url) throw new UsageError('ramp needs --url <url|file>: the page to probe');
  const [{ prepare }, { runRamp }] = await Promise.all([helper('prepare'), helper('ramp')]);
  const ready = given ?? await prepare({ dir, slug: opts.page, url: opts.url, target: await targetFor(opts), waiverBudget: opts.waiverBudget });
  if (ready.drift) {
    logDrift(ready.join, log);
    return 1;
  }
  if (!given) logSelectors(ready, log);
  const { pass, results, literals } = await runRamp({ target: ready.target, join: ready.join, checks: ready.checks, boxes: ready.boxes, tokens: ready.tokens, rules: ready.rules, out: ready.out });
  const failing = results.filter((r) => r.status === 'FAIL');
  const unasserted = results.filter((r) => r.status === 'UNASSERTED');
  const unserved = results.filter((r) => r.status === 'UNSERVED');
  const asserted = results.length - unasserted.length - unserved.length;
  const note = rampNote(unasserted.length, unserved.length);
  const kit = kitNote(ready.join.sections);
  log(`ramp ${pass ? (asserted ? `PASS ${asserted}` : 'NOT CHECKED 0') : `FAIL ${failing.length}`}/${asserted}${note}${kit}`);
  for (const r of failing) log(r.slot === null ? `  :root ${r.id}: ${r.detail}` : `  ${r.slot} ${r.id} ${r.property}${r.node ? ` (node ${r.node})` : ''}: ${r.detail}`);
  for (const r of unasserted) log(`  ${r.slot} ${r.id} ${r.property} (node ${r.node}): advisory, ${r.detail}`);
  for (const r of unserved) log(`  ${r.slot} ${r.id} ${r.property} (node ${r.node}): font.unserved, ${r.detail}`);
  if (failing.some((r) => r.slot !== null) && ready.target.regime === 'local') {
    const file = pageFile(ready.target.url);
    if (file && existsSync(file) && !/<style data-figma-type>/i.test(readFileSync(file, 'utf8'))) {
      log(`  hint: the page has no <style data-figma-type>: run figma-gate.mjs type-css --page ${opts.page} --url ${opts.url} --dir ${dir}`);
    }
  }
  if (literals.length) {
    const shown = literals.slice(0, 5).map((l) => `line ${l.line} ${l.literal} → ${l.token}`).join('; ');
    log(`advisory ramp: ${literals.length} token literal(s) outside :root (${shown}${literals.length > 5 ? '; …' : ''}): use var(<token>)`);
  }
  return pass ? 0 : 1;
}

// The file behind a file: URL, else null (a localhost page is served, not written).
const pageFile = (url) => (/^file:/i.test(url) ? fileURLToPath(url) : null);

async function typeCssStep({ dir, opts, log, UsageError }) {
  if (!opts.page) throw new UsageError('type-css needs --page <slug>');
  if (!opts.url) throw new UsageError('type-css needs --url <file|localhost url>: the reskin page');
  if (opts.target === 'preview') throw new UsageError('type-css writes the reskin page (local only); deploy lifts its <style data-figma-type> rules into block CSS');
  const [{ prepare }, { typeCss, typeCssPath, injectTypeCss }, { parseNormalizations }, { rootTokens }] = await Promise.all([
    helper('prepare'), helper('type-css'), helper('rules', 'figma'), helper('root-tokens', 'render'),
  ]);
  const ready = await prepare({ dir, slug: opts.page, url: opts.url, target: await targetFor(opts), waiverBudget: opts.waiverBudget });
  if (ready.drift) {
    logDrift(ready.join, log);
    return 1;
  }
  const norm = parseNormalizations(ready.rules.normalizations, []);
  const out = typeCss({ join: ready.join, checks: ready.checks, boxes: ready.boxes, norm, rootEntries: rootTokens(ready.tokens).entries, slug: opts.page });
  for (const c of out.conflicts) log(`FAIL type-css conflict ${c.width} ${c.selector}: ${c.a} vs ${c.b} (give them distinct selectors)`);
  const file = typeCssPath(dir, opts.page);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, out.css);
  const page = pageFile(ready.target.url);
  if (page) writeFileSync(page, injectTypeCss(readFileSync(page, 'utf8'), out.css));
  log(`type-css ${out.rules} rule(s) for ${out.entries} type entr${out.entries === 1 ? 'y' : 'ies'} → ${file}${page ? `, and in ${page}` : ' (re-render the page with stream-render.mjs to put it in)'}`);
  if (out.families.length) log(`fonts to serve: ${out.families.join(', ')}`);
  return out.conflicts.length ? 1 : 0;
}

async function pixelStep({ dir, opts, log, UsageError, ready: given }) {
  if (!opts.page) throw new UsageError('pixel needs --page <slug>');
  if (!opts.url) throw new UsageError('pixel needs --url <url|file>: the page to screenshot');
  const [{ prepare }, { pixelHeadline, runPixel }] = await Promise.all([helper('prepare'), helper('pixel')]);
  const ready = given ?? await prepare({ dir, slug: opts.page, url: opts.url, target: await targetFor(opts), waiverBudget: opts.waiverBudget });
  if (ready.drift) {
    logDrift(ready.join, log);
    return 1;
  }
  const { results } = await runPixel({ target: ready.target, join: ready.join, checks: ready.checks, boxes: ready.boxes, dir, out: ready.out });
  log(pixelHeadline(results));
  for (const r of results) {
    if (r.verdict === 'advisory') log(`  ${r.slot} ${r.pct.toFixed(2)}% (text ${r.textPct === null ? 'n/a' : `${r.textPct.toFixed(2)}%`}, Δh ${r.heightDelta})`);
    else log(`  ${r.slot} ${r.verdict === 'n/a' ? `n/a: ${r.reason}` : `no verdict: ${r.reason}`}`);
    const unserved = r.fonts.filter((f) => !f.served).map((f) => f.family);
    if (unserved.length) log(`  ${r.slot} advisory: font not served by the page: ${unserved.join(', ')}`);
  }
  return results.some((r) => r.verdict === 'no verdict') ? 124 : 0;
}

// The page-match gate (figma-gate/page-match.mjs). A skip (no binding file, an unbound type) writes page.json
// { skipped: true, reason } and exits 0; a type the binding lists but no template of the file fits adds review and
// exits 1. On --target preview the page sections are the join's (`all` hands it over as ready).
async function pageStep({ dir, opts, log, UsageError, ready: given }) {
  if (!opts.page) throw new UsageError('page needs --page <slug>');
  if (!opts.url) throw new UsageError('page needs --url <url|file>: the page to match');
  const [pm, { workDir, edsModules }, { readJsonIf, writeJson }] = await Promise.all([helper('page-match'), helper('io'), helper('io', 'figma')]);
  const readOpt = (file) => {
    try { return readJsonIf(file); } catch (e) { throw new UsageError(`${file} is not valid JSON: ${e.message}`); }
  };
  const regime = opts.target ?? 'local';
  const out = workDir(dir, opts.page, regime);
  const binding = readOpt(join(dir, 'reskin', 'template-binding.json'));
  // With no binding file a broken state.json is not this gate's concern: the type only names the skip.
  let state = null;
  try { state = readOpt(join(dir, 'state.json')); } catch (e) { if (binding) throw e; }
  const entry = Array.isArray(state?.pages) ? state.pages.find((p) => p?.slug === opts.page) : null;
  const type = opts.type ?? entry?.type ?? null;
  const bound = binding ? pm.resolveBinding(binding, type, opts.page) : { skip: `${type ?? opts.page} has no bound template (section approach)` };
  if (bound.skip) {
    const result = { page: opts.page, type, skipped: true, reason: bound.skip, ...(bound.review ? { review: bound.review } : {}) };
    writeJson(join(out, 'page.json'), result);
    for (const l of pm.pageLines(result)) log(l);
    return bound.review ? 1 : 0;
  }
  let joined = null;
  let target = given?.target;
  if (regime === 'preview') {
    let joinResult = given?.join;
    if (!joinResult) {
      const [{ readInputs }, { runJoin }] = await Promise.all([helper('io'), helper('join')]);
      target = await targetFor(opts);
      joinResult = await runJoin({ target, inputs: readInputs(dir, opts.page, ['mapping', 'contentModel', 'rules']), out, page: opts.page });
    }
    if (!joinResult.pass) { logDrift(joinResult, log); return 1; }
    joined = joinResult.sections;
  }
  target ??= await targetFor(opts);
  const rules = readOpt(join(dir, 'reskin', 'curation-rules.json'));
  const result = await pm.runPage({
    target,
    type,
    id: bound.id,
    template: bound.template,
    pins: pm.templateSectionsOf(readOpt(join(dir, 'reskin', 'mapping.json')), opts.page),
    kinds: pm.moduleKinds(binding, edsModules(rules)),
    joined,
    dir,
    out,
  });
  writeJson(join(out, 'page.json'), { page: opts.page, ...result });
  for (const l of pm.pageLines(result)) log(l);
  return result.pass ? 0 : 1;
}

// --target names which run's directory to read (local by default); `all` hands over its prepared checks as ready.
async function registerStep({ dir, opts, log, UsageError, ready: given }) {
  if (!opts.page) throw new UsageError('register needs --page <slug>');
  const [{ readInputs, workDir }, { loadBoxes }, { checksFor }, { buildRegister, countsLine, registerMd }, { readCurrent }, { canonicalFigmaUrl }, { readJsonIf, writeFileAtomic, writeJson }] = await Promise.all([
    helper('io'), helper('boxes'), helper('prepare'), helper('register'), helper('cache', 'figma'), helper('url', 'figma'), helper('io', 'figma'),
  ]);
  const regime = opts.target ?? 'local';
  const out = workDir(dir, opts.page, regime);
  const read = (name) => {
    try { return readJsonIf(join(out, name)); } catch (e) { throw new UsageError(`${join(out, name)} is not valid JSON: ${e.message}`); }
  };
  const joinResult = read('join.json');
  if (!joinResult) {
    const other = regime === 'preview' ? 'local' : 'preview';
    const hint = existsSync(join(workDir(dir, opts.page, other), 'join.json')) ? ` (there is a join.json for --target ${other})` : '';
    throw new UsageError(`no ${join(out, 'join.json')}: run the join first (node figma-gate.mjs all --page ${opts.page} --url <url|file>${regime === 'preview' ? ' --target preview --reskin <file>' : ''}, or join)${hint}`);
  }
  const inputs = readInputs(dir, opts.page, ['mapping', 'ledger', 'checks', 'donorTokens']);
  // The waivers and coverage of the checks file as it stands; a drifted join has no sections to check.
  const prepared = joinResult.pass === false ? null : given && !given.drift ? given : checksFor({ dir, slug: opts.page, inputs, join: joinResult, out, waiverBudget: opts.waiverBudget });
  const current = readCurrent(dir);
  const sectionNodes = [...new Set((joinResult.sections || []).map((s) => s.node).filter(Boolean))];
  const boxes = prepared?.boxes ?? (sectionNodes.length ? loadBoxes(dir, sectionNodes) : { roots: {} });
  const link = (nodeId) => (current?.confidential || !current?.fileKey ? null : canonicalFigmaUrl({ fileKey: current.fileKey, nodeId }));
  const register = {
    page: opts.page,
    ...buildRegister({
      join: joinResult,
      geometry: read('geometry.json'),
      ramp: read('ramp.json'),
      pixel: read('pixel.json'),
      mapping: (await helper('mapping')).parseMapping(inputs.mapping, opts.page),
      boxes,
      flags: inputs.ledger?.pages?.[opts.page]?.flags || [],
      link,
      checks: prepared?.checks,
      coverage: prepared?.coverage,
    }),
  };
  writeJson(join(out, 'register.json'), register);
  writeFileAtomic(join(out, 'register.md'), registerMd(register));
  log(`register written: ${countsLine(register.counts)}`);
  log(join(out, 'register.md'));
  return 0;
}

const STALE_FILES = ['page.json', 'geometry.json', 'ramp.json', 'pixel.json', 'register.json', 'register.md', 'summary.json', 'floor-problems.txt'];
// The per-width files of a ramp (ramp-spec.<w>.json, ramp.<w>.md, ramp.<w>.json): a width the checks file no longer has leaves its files behind.
const RAMP_WIDTH_FILE = /^ramp(?:-spec)?\.\d+\.(?:json|md)$/;
const NOT_RUN_DRIFT = 'not run: section drift';
const VERDICT_WORDS = { page: { 0: 'PASS', 1: 'FAIL' }, geometry: { 0: 'PASS', 1: 'FAIL' }, ramp: { 0: 'PASS', 1: 'FAIL' }, pixel: { 0: 'advisory', 124: 'no verdict' }, register: { 0: 'written' } };

// " (k of n sections out-of-kit)": the joined sections with no Figma module (new-module rows, fallback ladder step 2),
// which carry no checks. A verdict over no checks is NOT CHECKED, never PASS: the ledger shows it and does not block on it.
function kitNote(sections = []) {
  const out = sections.filter((s) => !s.module).length;
  return out ? ` (${out} of ${sections.length} sections out-of-kit)` : '';
}

function geometryFragment(file, sections) {
  const bad = file.results.filter((r) => r.status === 'FAIL').length;
  const unasserted = file.results.filter((r) => r.status === 'UNASSERTED').length;
  const n = file.results.length - unasserted;
  return `${bad ? `FAIL ${bad}` : n ? `PASS ${n}` : 'NOT CHECKED 0'}/${n}${rampNote(unasserted, 0)}${kitNote(sections)}`;
}

// " (k unasserted)", " (j unserved)" or both in one parenthesis: what a ramp verdict leaves out of its n.
function rampNote(unasserted, unserved) {
  const parts = [unasserted ? `${unasserted} unasserted` : null, unserved ? `${unserved} unserved` : null].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

function rampFragment(file, sections) {
  const unasserted = file.results.filter((r) => r.status === 'UNASSERTED').length;
  const unserved = file.results.filter((r) => r.status === 'UNSERVED').length;
  const asserted = file.results.length - unasserted - unserved;
  const bad = file.results.filter((r) => r.status === 'FAIL').length;
  return `${bad ? `FAIL ${bad}` : asserted ? `PASS ${asserted}` : 'NOT CHECKED 0'}/${asserted}${rampNote(unasserted, unserved)}${kitNote(sections)}`;
}

function pixelFragment(file) {
  return file.results.map((r) => {
    if (r.verdict === 'advisory') return `${r.slot} ${r.pct.toFixed(2)}%`;
    return r.verdict === 'n/a' ? `${r.slot} n/a: ${r.reason}` : `${r.slot} no verdict`;
  }).join(', ');
}

async function allStep({ dir, opts, env, log, warn, UsageError, steps }) {
  if (!opts.page) throw new UsageError('all needs --page <slug>');
  if (!opts.url) throw new UsageError('all needs --url <url|file>: the page to check');
  const [{ prepare }, { workDir }, { countsLine, coverageLine }, { readCurrent }, { provenance, readJsonIf, writeJson }] = await Promise.all([
    helper('prepare'), helper('io'), helper('register'), helper('cache', 'figma'), helper('io', 'figma'),
  ]);
  const target = await targetFor(opts);
  const regime = target.regime;
  const out = workDir(dir, opts.page, regime);
  for (const f of STALE_FILES) rmSync(join(out, f), { force: true });
  if (existsSync(out)) for (const f of readdirSync(out)) if (RAMP_WIDTH_FILE.test(f)) rmSync(join(out, f), { force: true });

  const isSetup = (e) => e instanceof UsageError || e?.code === 2;
  const recorded = {};
  const exits = [];
  const record = (name, verdict, exit, detail = []) => {
    recorded[name] = { verdict, exit, detail };
    if (exit !== null) exits.push(exit);
  };
  // Lines of a step with no verdict start with a word run-bg's default filter matches (FAIL, ERROR (exit …)).
  const notRun = (name, why, prefix) => {
    record(name, why, null);
    log(`${prefix} ${name} ${why}`);
  };
  // A step that threw: a bot challenge (code 3) is deterministic for the target, anything else but a setup error is a crash.
  const failureLine = (name, verdict, exit) => `ERROR (exit ${exit}) ${name} ${verdict}`;
  const failure = (e) => (e?.code === 3
    ? { verdict: `CHALLENGE: ${e.message}`, exit: 3 }
    : { verdict: `CRASH: ${e?.message ?? e}`, exit: 124 });
  // Runs one step function; its own log lines are kept as the step's detail.
  const exec = async (name, fn, extra = {}, { hide } = {}) => {
    const detail = [];
    const stepLog = (m) => { detail.push(m); if (m !== hide) log(m); };
    try {
      const exit = await fn({ dir, opts, env, log: stepLog, warn, UsageError, ...extra });
      record(name, VERDICT_WORDS[name]?.[exit] ?? `exit ${exit}`, exit, detail);
    } catch (e) {
      if (isSetup(e)) throw e;
      const { verdict, exit } = failure(e);
      log(failureLine(name, verdict, exit));
      record(name, verdict, exit, detail);
    }
  };

  let ready = null;
  try {
    ready = await prepare({ dir, slug: opts.page, url: opts.url, target, waiverBudget: opts.waiverBudget });
    const detail = [];
    logJoin(ready.join, (m) => { detail.push(m); log(m); });
    logSelectors(ready, log);
    record('join', ready.join.pass ? 'PASS' : 'FAIL', ready.join.pass ? 0 : 1, detail);
  } catch (e) {
    if (isSetup(e)) throw e;
    const { verdict, exit } = failure(e);
    log(failureLine('join', verdict, exit));
    record('join', verdict, exit);
  }

  const joinStopped = recorded.join.exit === 3 ? 'not run: join hit a bot challenge' : 'not run: join crashed';
  const joinStoppedPrefix = `ERROR (exit ${recorded.join.exit})`;
  const runnable = ready && !ready.drift;
  // The page-match gate, when the project binds page types to Figma templates (template-binding.json): a page whose
  // type is unbound records n/a, or needs-review when the file has templates and none fit. With no binding file it
  // still writes page.json (skipped) but stays out of the summary and the fragment. A preview measures the joined
  // sections, so drift stops it there.
  const bindingFile = existsSync(join(dir, 'reskin', 'template-binding.json'));
  if (!bindingFile) await steps.page({ dir, opts, env, log, warn, UsageError, ready });
  else if (ready && (runnable || regime !== 'preview')) {
    await exec('page', steps.page, { ready });
    const done = readJsonIf(join(out, 'page.json'));
    if (done && recorded.page.exit !== null && !/^(CRASH|CHALLENGE)/.test(recorded.page.verdict)) {
      const { pageFragment } = await helper('page-match');
      recorded.page.verdict = pageFragment(done);
    }
  } else if (ready) notRun('page', NOT_RUN_DRIFT, 'FAIL');
  else notRun('page', joinStopped, joinStoppedPrefix);
  for (const name of ['geometry', 'ramp', 'pixel']) {
    if (runnable) await exec(name, steps[name], { ready });
    else if (ready) notRun(name, NOT_RUN_DRIFT, 'FAIL');
    else notRun(name, joinStopped, joinStoppedPrefix);
  }
  const registerPath = join(out, 'register.md');
  if (ready) await exec('register', steps.register, { ready }, { hide: registerPath });
  else notRun('register', joinStopped, joinStoppedPrefix);

  const read = (name) => readJsonIf(join(out, name));
  const files = { geometry: read('geometry.json'), ramp: read('ramp.json'), pixel: read('pixel.json'), register: read('register.json') };
  const fragmentOf = (name, make) => (/^(CRASH|CHALLENGE)/.test(recorded[name].verdict) || recorded[name].exit === null || !files[name] ? recorded[name].verdict : make(files[name]));
  const current = readCurrent(dir);
  const preview = regime === 'preview' ? ` --target preview --reskin ${opts.reskin}` : '';
  const raised = opts.waiverBudget === undefined ? '' : ` --waiver-budget ${opts.waiverBudget}`;
  const typed = opts.type === undefined ? '' : ` --type ${opts.type}`;
  const invocation = `figma-gate.mjs all --page ${opts.page} --url ${opts.url}${typed}${preview}${raised} --dir ${dir}`;
  const ledgerFragment = {
    regime: ready?.join.regime ?? regime,
    figmaVersion: current?.version ?? null,
    join: recorded.join.verdict,
    ...(recorded.page ? { page: recorded.page.verdict } : {}),
    geometry: fragmentOf('geometry', (f) => geometryFragment(f, ready?.join.sections)),
    ramp: fragmentOf('ramp', (f) => rampFragment(f, ready?.join.sections)),
    pixel: fragmentOf('pixel', pixelFragment),
    register: fragmentOf('register', (f) => countsLine(f.counts)),
    coverage: runnable ? coverageLine(ready.coverage) : ready ? NOT_RUN_DRIFT : joinStopped,
    literals: files.ramp ? files.ramp.literals?.length ?? 0 : null,
    ...(raised ? { waiverBudget: opts.waiverBudget } : {}),
    invocation,
  };
  writeJson(join(out, 'summary.json'), {
    _provenance: provenance({ at: new Date().toISOString(), readArtifacts: Object.keys(files).filter((k) => files[k]).map((k) => `${k}.json`), note: 'figma-gate.mjs all', writtenBy: 'stardust:reskin/figma-gate.mjs' }),
    page: opts.page,
    url: opts.url,
    regime: ledgerFragment.regime,
    figma: { version: ledgerFragment.figmaVersion },
    steps: recorded,
    ...(ready?.budget ? { waiverBudget: { ...ready.budget, raised: Boolean(raised) } } : {}),
    ledgerFragment,
    invocation,
  });
  log(`ledger fragment for pages.${opts.page}.gates.${regime === 'preview' ? 'deployed.figma' : 'figma'} in ledger.json:`);
  log(JSON.stringify(ledgerFragment, null, 2));
  if (files.register) log(registerPath);
  return [2, 3, 124, 1].find((c) => exits.includes(c)) ?? 0;
}

// --target names the regime of --url: local (the default) or preview. A flag of the other regime is a usage error.
function checkTarget(opts, UsageError) {
  const regime = opts.target ?? 'local';
  if (regime !== 'local' && regime !== 'preview') throw new UsageError(`--target is local or preview, got "${opts.target}"`);
  if (regime === 'preview') return;
  if (opts.reskin !== undefined) throw new UsageError('--reskin applies to --target preview');
}

const numOpt = (opts, name, dflt, UsageError) => {
  if (opts[name] === undefined) return dflt;
  const n = /^\d+(\.\d+)?$/.test(opts[name]) ? Number(opts[name]) : NaN;
  if (!(n >= 0)) throw new UsageError(`--${name} is a non-negative number, got "${opts[name]}"`);
  return n;
};

async function exactStep({ dir, opts, log, UsageError }) {
  if (!opts.page) throw new UsageError('exact needs --page <slug>');
  if (!opts.url) throw new UsageError('exact needs --url <url|file>: the page to screenshot');
  const { runExact, gateRow, DEFAULT_BAR, DEFAULT_HEIGHT_TOL } = await helper('exact');
  const s = await runExact({ dir, slug: opts.page, url: opts.url, bar: numOpt(opts, 'bar', DEFAULT_BAR, UsageError), heightTol: numOpt(opts, 'height-tol', DEFAULT_HEIGHT_TOL, UsageError), out: join(dir, '.work', 'reskin', 'gates', opts.page, 'exact') });
  log(`${s.pass ? 'PASS' : 'FAIL'} exact ${opts.page}: similarity ${s.similarity ?? 'n/a'}% over ${s.rows.length} breakpoint(s), bar ${s.bar}%`);
  for (const r of s.rows) log(`  ${gateRow(r)}`);
  if (s.fonts?.unserved?.length) log(`  donor font not served by the page: ${s.fonts.unserved.join(', ')}${s.pass ? '' : ' — residual class font.unserved (reskin-ledger residual --gate exact --cause font.unserved)'}`);
  if (s.rows.some((r) => r.verdict === 'NO VERDICT')) return 124;
  return s.pass ? 0 : 1;
}

async function libraryStep({ dir, opts, log, UsageError }) {
  if (!opts['url-pattern']) throw new UsageError('library needs --url-pattern <url with {block} or {page}>');
  const { runLibrary, gateRow, DEFAULT_BAR, DEFAULT_SIZE_TOL } = await helper('exact');
  const blocks = opts.block ? opts.block.split(',').map((x) => x.trim()).filter(Boolean) : null;
  const s = await runLibrary({ dir, urlPattern: opts['url-pattern'], blocks, bar: numOpt(opts, 'bar', DEFAULT_BAR, UsageError), sizeTol: numOpt(opts, 'size-tol', DEFAULT_SIZE_TOL, UsageError), out: opts.out || join(dir, '.work', 'reskin', 'gates', '_library') });
  for (const [b, e] of Object.entries(s.blocks)) {
    log(`${e.pass ? 'PASS' : 'FAIL'} ${b} ${e.rows.filter((r) => r.verdict === 'PASS').length}/${e.rows.length} variants · similarity ${e.similarity ?? 'n/a'}%`);
    for (const r of e.rows.filter((x) => x.verdict !== 'PASS')) log(`  ${gateRow(r)}`);
  }
  log(`library: ${Object.values(s.blocks).filter((e) => e.pass).length}/${Object.keys(s.blocks).length} block(s) pass · similarity ${s.similarity ?? 'n/a'}% · bar ${s.bar}%`);
  if (s.rows.some((r) => r.verdict === 'NO VERDICT')) return 124;
  return s.pass ? 0 : 1;
}

// steps lets a test replace a step function.
export async function main(argv, { env = process.env, log = console.log, warn = (m) => process.stderr.write(`${m}\n`), steps = {} } = {}) {
  if (argv.includes('--help') || argv.includes('-h')) { log(HELP); return 0; }
  const { UsageError } = await helper('errors', 'figma');
  const { cmd, opts } = parseArgs(argv, UsageError);
  const dir = opts.dir || 'stardust';
  checkTarget(opts, UsageError);
  if (opts['waiver-budget'] !== undefined) {
    const pct = /^\d+(\.\d+)?$/.test(opts['waiver-budget']) ? Number(opts['waiver-budget']) : NaN;
    if (!(pct >= 0 && pct <= 100)) throw new UsageError(`--waiver-budget is a percentage from 0 to 100, got "${opts['waiver-budget']}"`);
    opts.waiverBudget = pct;
  }
  const table = { boxes: boxesStep, join: joinStep, geometry: geometryStep, ramp: rampStep, pixel: pixelStep, register: registerStep, page: pageStep, all: allStep, 'type-css': typeCssStep, exact: exactStep, library: libraryStep, ...steps };
  const { confidentialGuard } = await helper('io');
  confidentialGuard(dir);
  return table[cmd]({ dir, opts, env, log, warn, UsageError, steps: table });
}

function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && SELF === safeRealpath(process.argv[1])) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    console.error(`figma-gate: ${String(e?.message ?? e)}`);
    process.exitCode = e?.exitCode ?? (Number.isInteger(e?.code) ? e.code : 124);
  });
}
