# Check once: how a page is judged

One command judges a page, at 360, 768, 1024 and 1440 px, on the host visitors use. Detailed instruments run only
where it flags something. This page is enough to use it. `source-fidelity-gate.md` explains the instruments behind it;
where the two differ on when something is measured, this page wins.

```bash
C=stardust/scripts/replica/check-once.mjs; BG=stardust/scripts/replica/run-bg.mjs
# as soon as the roster is known: the live side of every page, in the background, while you build
node $BG start --name freeze -- node $C freeze
# a prototype
node $BG start --name <slug>-proto -- node $C --stage prototype --proto-base "$PROTO_BASE" --only <slug>
# delivered pages, after publish
node $BG start --name <unit> -- node $C --only <slug,…> --eds-host https://<branch>--<repo>--<org>.aem.live
node $BG wait
```

A stopped `freeze` keeps what it finished: start it again and it does the rest.

**A page passes** when at every width at most 1 % of the pixels differ after alignment, the height is within 5 %,
nothing scrolls sideways and no text of the live page is missing. A page that passed is not measured again until its
content, its blocks, the shared code or the live reference change: the script decides that, never you. Run it as
often as you like; it costs only the pages that changed.

**A flagged page:**

1. Read the output line: it names the width, the missing strings, the element that sticks out, or the offset steps and
   worst bands (`gates/check/detail/<slug>-<width>.json`).
2. Fix every cause it names, at all widths, in one edit. An offset step near the top explains the bands below it. The
   same cause on several pages of a template is one block fix.
3. Only when the cause is still unknown, run ONE instrument for that width: `measure.mjs --against` (boxes and
   computed styles), `chrome-parity.mjs` (header or footer bands), `gate.sh … --full` (everything). Never on a
   page that passed.
4. Check again. After three failed checks of a page at a width, decide: `check-once.mjs accept <slug> --width <w>
   --reason "<cause>"` for a residual of at most 10 %, or re-prototype. Text that changes on the live site by itself
   (a date, a counter): `accept <slug> --text "<string>" --reason "<why>"`. Overflow is never accepted.

**An image that differs everywhere, a little:** compare the file each side loads at that width before touching CSS. The
source often serves a smaller rendition to small screens, and the platform serves its own sizes.

**What is not run:** a confirmation round after a pass, a preview-host pass before the live one, a second roster table,
the wide report. The content-cap row (`cap-probe.mjs`) and motion parity stay: once per archetype, on the prototype.

**Open states are not in the picture.** The check sees the page at rest. Open every menu, drawer, dialog and tab on both
sides, at 1440 and 360, take a screenshot of each and compare them before you call the page done.

**Dynamic features are used, not counted.** Every feature marked `done` or `interim` has a check that clicks, types or
plays it, at 1440, and at 360 where the control differs; `dynamics-check.mjs --require-operated` fails the rest. A form
that has no endpoint yet cannot pass `form-flow`: check its validation message with `click-changes`, mark it `interim`.
