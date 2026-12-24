# Check once: how a page is judged

One command judges a page, at 360, 768, 1024, 1440 and 2560 px, on the host visitors use. Detailed instruments run only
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

A stopped `freeze` or check keeps what it finished: start the same command again and it does the rest. A check judges
page by page and writes each result at once (`gates/check/pages/<slug>.json`; the log names it), so read and fix the
first failures while the others are still being judged. A page whose check has not ended passes nowhere.

All captures, second looks and checks of the project share one queue of three browsers. Starting several checks at once
makes none of them faster: start one for all pages that are ready.

**A page passes** when at every width at most 1 % of the pixels differ after alignment (a large area in a slightly wrong
colour counts), the height is within 1 %, nothing scrolls sideways, no text of the live page is missing, changed or cut
off, every link goes where the live one goes and every image keeps its alt text. A page that passed is not measured
again until its content, its code, its host or the live reference change: the script decides that, never you. After such
a change it loads the page and compares what is drawn: every box, style, text, image and font. Where nothing differs
from what passed, the picture stands and only text, links and overflow are judged again; any difference is photographed.
A page is judged only with the scripts and styles that are here: push first.
Run it as often as you like. Never delete its records to have every page photographed again: that shows nothing new.

**Fix by cause, not by page.** Check all pages of a type, then read all failures together and group them. Fix every
cause once, publish once, check once. A change in a block's own file touches fewer pages than one in `styles.css`:
prefer it when the cause is in the block.

**A flagged page:**

1. Read the output line: it names the width, the missing strings, the element that sticks out, or the offset steps and
   worst bands (`gates/check/detail/<slug>-<width>.json`).
2. Fix every cause it names, at all widths, in one edit. An offset step near the top explains the bands below it. The
   same cause on several pages of a template is one block fix.
3. Only when the cause is still unknown, run ONE instrument for that width: `measure.mjs --against` (boxes and
   computed styles), `chrome-parity.mjs` (header or footer bands), `gate.sh … --full` (everything). Never on a
   page that passed.
4. Check again. After three failed rounds at a width the script sets the page aside and goes on with the others. Stop
   adjusting it: when the others pass, rebuild the block that causes it from the source's own boxes and rules
   (`source-spec.mjs compare`, `css-rules.mjs`), then `check --again --only <slug>`, once.

**The live page is captured once, and looked at again when a page fails.** Start `check-once.mjs recheck` in the
background as soon as a check reports failures, and fix meanwhile. A page that failed once passes only after its second
look; `check` takes the looks that are missing. For a page that already had one: `recheck <slug> --width <w>`. Rows that
vary by themselves are masked, text that is gone is no longer asked for, a page that changed (a third capture confirms
it) becomes the new reference, twice at most. When the live page has not changed it says so: the difference is in the
build. No other way to excuse a difference exists; a written reason does not pass a page.

**A page that cannot pass stays `failed`.** Never delete it, hide it or lower the bar. After its last round, list it
first in the report with its widths, numbers and cause. The site is not ready while one is left.

**When the check itself looks wrong** (the page says what the live page says and it is still flagged): do not change
right content or code to please it: no invisible characters, no reworded text, no hidden copy. Leave the page `failed`
and write in the report what the check says and what is really there. The same for a page that is right at 1000 and 1050
px and flagged at 1024: never write a rule for one checked width, the check stops on one. Some live pages load in one of
two layouts by chance; `recheck` looks up to three more times when the height is what fails, and takes the layout the
build has if the live page shows it.

**An image that differs everywhere, a little:** compare the file each side loads at that width before touching CSS. The
source often serves a smaller rendition to small screens, and the platform serves its own sizes.

**Do not wait for the whole `freeze`.** It takes the first page of every type first: check those as soon as their
pictures are there (`--only <slug,…>`), while the rest is still being captured. A pass on `aem.page` counts
on `aem.live` when the page draws the same there: one check on `aem.live` at the end tells, and that is the last one.

**Old code on `aem.live`.** That host may hand out a script or style from its cache for up to two hours after a push,
`aem.page` for one minute. The check clears such files; where that is refused, it loads a page that already passed with
the file the platform has now, and does not judge the others ("not judged: the host does not serve …"). Never wait for
the cache to run out. Fix and check on `aem.page`, and go to `aem.live` when all pages pass there.

**What is not run:** a confirmation round after a pass, a second roster table, the wide report. The content-cap row
(`cap-probe.mjs`) and motion parity stay: once per archetype, on the prototype.

**Another company's player, form or map** is a plain area in both pictures: its place and size count, and its address
must be the live one. Embed it as the source does. That it really plays or loads is the job of its dynamics check.

**Open states are not in the picture.** The check sees the page at rest. Open every menu, drawer, dialog and tab on both
sides, at 1440 and 360, take a screenshot of each and compare them before you call the page done.

**Know what updates a feature.** Give each one `updates: { source, here }` in `parity.json`: `nobody` (a menu, a
player), `author`, or the address that feeds it (an index, a sheet, an API). A list fed by an address gets a `new-entry`
check: it adds a made-up entry to that address's answer, in the browser only, and the page must show it. A list that
updates itself on the source and is typed here is `interim`, with what the owner must provide.

**Dynamic features are used, not counted.** Every feature marked `done` or `interim` has a check that clicks, types or
plays it, at 1440, and at 360 where the control differs; `dynamics-check.mjs --require-operated` fails the rest. A form
that has no endpoint yet cannot pass `form-flow`: check its validation message with `click-changes`, mark it `interim`.