# Check once: how a page is judged

One command judges a page, at 360, 768, 1024, 1440 and 2560 px, on the preview host (`aem.page`). It comes first: detailed
instruments, and scripts or pictures of your own that compare, only where it flagged something. This page is enough to use it. `source-fidelity-gate.md` explains the instruments behind it;
where the two differ on when something is measured, this page wins.

```bash
C=stardust/scripts/replica/check-once.mjs; BG=stardust/scripts/replica/run-bg.mjs
# as soon as the roster is known: the live side of every page, in the background, while you build
node $BG start --name freeze -- node $C freeze
# a prototype
node $BG start --name <slug>-proto -- node $C --stage prototype --proto-base "$PROTO_BASE" --only <slug>
# delivered pages, after their code is pushed and their documents are previewed (without --only: every page with a document in content/)
node $BG start --name <unit> -- node $C --only <slug,…> --eds-host https://<branch>--<repo>--<org>.aem.page
node $BG wait <unit> # not `freeze`: it says NOW when there is something to check
```

**One `run-bg.mjs wait` per step.** It returns after two minutes at the latest, and at once at a new `NOW` line or when a
job wrote nothing for five minutes (`no sign of life since …`: read its log, and start it again if it hangs);
while it says `still going`, call it again as your next step. Never put several waits or a `sleep` in one command, and
never run a check in the foreground: the shell's time limit stops it half way. After about 5 minutes without a step of yours, everything you have read so far is paid for again.

A stopped `freeze` or check keeps what it finished: start the same command again and it does the rest. A check judges
page by page and writes each result at once (`gates/check/pages/<slug>.json`; the log names it), so read and fix the
first failures while the others are still being judged. Where a page fails again, a `NOW` line names what you can repair at
once, before the live page is looked at again for the rest. A page whose check has not ended passes nowhere. Every
page type gets its first result before any page but the home page gets a second round, and every page before any but
the home page gets a third: with `--only` too, the check takes along what was built and never judged, and says so.

All captures, second looks and checks of the project share one queue of three browsers, at most two of them on the live
site. One check runs at a time: a second one says so and starts when the first has ended. Start one for all pages that are
published, and the next as soon as it has ended and something new is there. The last lines name the pages that can be checked by then.

**The home page does not wait for the others.** When it fails, the check says `NOW: the home page failed` with its causes and
goes on. Repair it first, publish it, shared code too, and check it alone beside that check
(`run-bg.mjs start --slots 9 … --only <home>`); nobody comes along then. It has the same three rounds as every page. After
the third the line names `--again`: one more check, as soon as it is repaired. If that fails too, it gets one more at once, this
once only; then go on with the others.
A check whose home page failed ends with `NEXT: the home page`: do that before you build or check anything else. `run-bg.mjs status` and `wait` say it
again, with the command, until that check runs or the hour is over.
A check that judges the home page again begins with `NOW: do not wait for this check` and the page type to build meanwhile, while one has no page.

A page of yours is photographed as soon as it is still: no open request, no block loading, no timer up to 12 s left to
fire, nothing moving. A page that never gets still costs many seconds at every width (`restless` in
`gates/check/log.jsonl` says why): a script of yours that changes the page all the time, or a request without an answer.
Reading a page stops after 30 s, is tried once more, and then the page counts as `not read`: it passes nowhere and uses
up no round. Look for the same two causes. Where a text, link or alt text is missing, the page is read once more, whole, when
it is still, after 12 s at most: a block that comes late is no fault (`read again` in the log: seconds waited, how many came).

**A page passes** when at every width at most 1 % of the pixels differ after alignment (a large area in a slightly
wrong colour counts), the height is within 1 %, nothing scrolls sideways, no text of the live page is missing, changed
or cut off, every link goes where the live one goes, every image keeps its alt text and every action does what it does
on the live page. Cut off = a visitor cannot get
to a part of it, however small, and the live page does not cut it the same way: let it wrap, or give it
the live page's type size; a box that scrolls sideways hides the end of it and is right only where the live page has one. The `-webkit-font-smoothing` of the text is compared by its value: only a Mac draws it, no picture made on Linux
shows that it is missing. A page that passed is not measured again until its content, its code, its host or the live reference change: the
script decides that, never you. After such a change it loads the page and compares what is drawn: every box, style,
text, image and font. Where nothing differs from what passed, the picture stands and only text, links and overflow are
judged again; any difference is photographed. The read waits up to five seconds for pictures that are
on their way; one that has not come is in the record of its width, under `late`.
A page is judged only with the scripts and styles that are here: push first.
Run it as often as you like. Never delete its records to have every page photographed again: that shows nothing new.

**Fix by cause, not by page.** Check every type once, then read all failures together and group them. Fix every
cause once, publish once, check once. **While a few pages still fail, check only those** (`--only <slug,…>`), until they
pass; then everything once, without `--only`. The output names the pages that were not checked with the
code of now, and `record-delivery` every page whose document or code changed after its last check, however small the change:
one more check without `--only`, before you finish. A change in a block's own file touches fewer pages than one in `styles.css`:
prefer it when the cause is in the block.

**What you compare by hand, you compare once, before the last check.** Swipes without a control, what reacts to the
pointer, what starts by itself, films, forms (their size, their fields, the address they open) and dialogs, open and
closed: go through all of it on one page of every type, at 1440 and 360, while the check runs that says so in its first lines (`NOW: this
check judges a page of every type`, once in a run). Enter at once what you compared, before you repair (`by-hand.mjs --did …`): every later
check, and `close-run.mjs`, then name only what is left or changed since, also after a change of session. That check also names what `blocks-check.mjs` finds. What the pointer and the
keyboard focus change at 1440, and which links open a new tab, is read already: it stands in the page file under "Pointer and keyboard
focus", and `page-file.mjs off` names what is different on ours. Write no script for it and don't load the live page for it. Left for you: 360,
and what a script does when the mouse comes. **On
the live page press only what opens, turns, closes or shows something. Never what sends, saves, adds, removes from a list, orders,
books, votes, rates, signs in or up, also not with empty fields**: it reaches the customer's own systems. If you aren't sure, don't
press it. Compare such a control by reading its markup and its script, a form's messages too, and name it in the report as `not pressed
on live`. The same on ours when it would reach the real outside service: there only `form-flow` presses a send button, empty or filled,
never you by hand. Put
the faults in one list, fix them together with what the check found, publish once, check once: each late change to
shared code makes every page that uses it due again. A fault you still find after that check is fixed too: again all of
them together, then one check.

**A flagged page:**

1. Read the output line: it names the width, the missing strings, the element that sticks out, or the offset steps and
   worst bands (`gates/check/detail/<slug>-<width>.json`). Where the picture differs, look at
   `gates/all-<width>/<slug>/failing.jpg`: the rows that differ most, live | ours | difference.
2. Fix every cause it names, at all widths, in one edit. An offset step near the top explains the bands below it. The
   same cause on several pages of a template is one block fix.
3. Only when the cause is still unknown, run ONE instrument for that width: `check-once.mjs detail <slug> --width <px>`
   (what is missing, too much or elsewhere, part by part), `measure.mjs --against` (boxes and computed styles),
   `chrome-parity.mjs` (header or footer bands), `gate.sh … --full` (everything). Never on a page that passed.
4. Check again. After three failed rounds at a width the script sets the page aside and goes on with the others. Stop
   adjusting it: when the others pass, rebuild the block that causes it from the source's own boxes and rules
   (`source-spec.mjs compare`, `css-rules.mjs`), then `check --again --only <slug>`, once. **The home page does not wait
   for the others**: rebuild and check it that way as soon as you know its cause. If it fails there too, it gets one more
   check at once, as soon as it is changed: `check --only <slug>`, this once only. When you find a page's cause after
   that, fix it and check: a page that draws something else at every failed width, with its text right, is judged once
   more by the whole gate. The output says what still stands in the way. If it fails that one too and you change it since,
   it gets **one final check**: with the check of all pages, without `--only`, when nothing else is open. So repair all its
   causes in one go; nothing comes after it, pass or not. All of these are kept while
   another page is in work, and the output names it: fix all of them first, then check without `--only`. A page whose
   film, map or widget is refused to our address cannot pass: use the features before the last checks
   (`dynamics-check.mjs --require-operated`), then it holds up no other page. Its other faults are yours.

**The live page is captured once, and looked at again where a page fails a second time.** `check` does that by itself,
after it has measured your fix: a page that is right now costs the live site nothing. Only when a difference looks like
the live page's own (text or a part it may have changed), look before you fix: `recheck <slug> --width <w>`. Rows that
vary by themselves are masked, text that is gone is no longer asked for, a page that changed (a third capture confirms
it) becomes the new reference, twice at most. When the live page has not changed it says so: the difference is in the
build. No other way to excuse a difference exists; a written reason does not pass a page.
**A live page that loads in two states by chance** (a share count that is there on some loads only and moves what is
below it): both loads are kept, and yours, whole, may be right against either, by the same limits; never one part against one
and another part against the other. Build one of them. A kept load is tried first; the live page is looked at once more in
a later round, twice in all. `summary.md` names each such page, the load yours was right against and what differs: say it in
the report too. It excuses nothing that changes while one looks: a card that turns on the live page turns on yours.
A note that opens by itself is closed on both sides: on yours by the words of the one that was closed on the live page,
whatever you call it. A note only yours has stays, and is a difference.

**A page that cannot pass stays `failed`.** Never delete it, hide it or lower the bar. After its last round, list it
first in the report with its widths, numbers and cause. The site is not ready while one is left. When the check says
`nothing left that this run may do`, finish the report and stop: no further check or session changes the result.

**When the check itself looks wrong** (the page says what the live page says and it is still flagged): do not change
right content or code to please it: no invisible characters, no reworded text, no hidden copy. Leave the page `failed`
and write in the report what the check says and what is really there. The same for a page that is right at 1000 and 1050
px and flagged at 1024: never write a rule for one checked width, the check stops on one. Some live pages load in one of
two layouts by chance; `recheck` looks up to three more times when the height is what fails (not when it fails at
three or more widths: that is the build), and takes the layout the build has if the live page shows it.

**An image that differs everywhere, a little:** compare the file each side loads at that width before touching CSS. The
source often serves a smaller rendition to small screens, and the platform serves its own sizes.

**Do not wait for the whole `freeze`.** It takes the home page first and says `NOW` when its pictures are there: build, publish and
check that page alone, before you write anything for the others. Then it takes the first page of every type and prints `NOW: …` with their names
when they are ready (`run-bg.mjs status` shows it): check those while the rest is still being captured. A check leaves out
a page without live pictures and says why: neither passed nor failed. When it ends, it names the pages whose pictures came
meanwhile: check those next, do not wait for the capture of the others. A page that stopped advancing for 90 s is taken once more by itself; `NOW` says which
page and width is missing. Where only its menus and actions are
missing, its pictures are judged, and it cannot pass: start `freeze` again, it takes only what is missing.
`freeze` also compares the widths of a page: what the live page shows on some loads only (a share count) is loaded again, twice
at most, until the widths agree. It names each capture it replaced, `summary.md` too: list them in the report.

**A server that holds several sites** answers now and then with a sister site's page: nearly the same words, other colours, another
address in `canonical` or `og:url`. The crawl and `freeze` ask for such a page again after all others, three times, five minutes apart, and
never use it. A `NOW` line says when only that is left: go on with the other pages, do not wait for it. One that stays wrong is not captured:
start the crawl for it and `freeze` once more before the report, then report it as open, which is no fault of yours or of the page. The one
exception is a page that lives on the other site and the source links to it, so that nothing in it names the asked host. Its row in `state.json` says why:
`"otherHost": { "host": "shop.example.com", "reason": "the shop's own page, the source links to it" }`, then the same command again.
A width that says another title, e-mail address or phone number than most others is asked for again the same way. When it stays so, it is not
captured either: the page is judged at its other widths and cannot pass. One that means it so: `"otherWords": { "width": 360, "reason":
"phones show the number of the hotline" }`. A saved page unlike all widths is asked for again too. Where `freeze` says it was replaced,
take the content from the new file; where it stays, say in the report which version is delivered. With one or two pages, or half of
them wrong, none of this can tell. It all stands in `stardust/current/other-site.json`.

**Pages are judged on `aem.page` only.** `aem.live` gets the same documents and the same code, and holds old files in its
cache for up to two hours after a push (`aem.page`: one minute). Do not run this check there. When all pages pass, run it
once without `--only` (what did not change costs nothing) and publish everything; `rollout/record-delivery.mjs` then
compares the two hosts without a browser: documents, menu and footer, indexes, redirects, code. Publish or push what it
names as `left`. An old file in the cache is a `note`: copy it to the report, never wait for it.

**What is not run:** a confirmation round after a pass, a second roster table, the wide report. The content-cap row
(`cap-probe.mjs`) and motion parity stay: once per archetype, on the prototype.

**Another company's player, form or map** is a plain area in both pictures: its place and size count, and its address
must be the live one. Embed it as the source does. That it really plays or loads is the job of its dynamics check.
A badge fixed to the edge of the window (a spam check) works only on the source's own address: it is a note in
`summary.md`. Do not copy it; put it in the report, for the owner to supply.
A picture that is broken on the live page itself (its file is missing) and shows on ours is no fault: its place is left
out of the comparison and `summary.md` names the file. Put it in the report, for the owner. Never break or drop yours to match.

**A film that plays by itself** (no controls, no sound) is a plain area too: which moment a picture catches decides
nothing. Text on it and all around it are compared as always, and the film itself by its file (same address, length in
bytes, or running time and shape), its place, its size and its fit. Where the live page plays one, a still picture fails.
Such a film is content, like a picture, also when an outside service plays it on the live page: put its file into the site's
own media (`da-media-upload.mjs`), play it with a block of your own, and name it with its service in the report. Not in the
service's player: that may refuse our address, and then the page fails. Take only the file the live page itself loads for
every visitor, as the freeze saw it, with one request; where the service refuses the file itself, try once, work round nothing and write
`refusedFiles: [{ on: "/path", address, status }]` into the feature's `outside`: only then is the film the owner's, else it is ours to repair. A film with controls stays with its service.

**A drawing that moves by itself** (a canvas, WebGL, a CSS animation without an end) is photographed twice, a second apart, on both
sides at 1440 and 360. Where it moves on the live page and stands still on ours, the page fails and the line names the place.
So does a canvas that moves through other colours. Rebuild the movement with code of your own and do not copy the site's
script; a picture in its place fails. A still picture that code moves (on a canvas, with a filter) keeps a margin outside its card:
without one the picture's own border is pulled in at the edge, and no check sees that. Where the live page stands still for a visitor who asks for less motion
(`prefers-reduced-motion: reduce`), a canvas is compared in that state, on both sides: yours has to stand still then as well, with
the same drawing. A page without the movement does not pass; what you cannot rebuild stays open, and the report names it for the owner.
A pass says less than it seems: the colours are compared roughly, and beside a very lively drawing another one of similar brightness passes.
Only what the drawing itself paints counts, not a card or text in front of it. Whether these move is not asked at all, compare them by eye: a drawing in SVG or HTML that a script moves, one that SVG's own `<animate>` moves, and an animation inside a picture or mask file.
Nothing goes into a page only so that its picture compares better: no start further on, no other pace, no delay the source does not have. Both pictures show an
endless movement at its start, `<animate>` in SVG too: where they still differ, yours begins at another place or has another shape.

**A large drawing that is empty in the live picture is not seen** (`NOT SEEN`): a visitor's computer may draw it. The page does not
pass without an answer. Read in the live page's script what it draws and when, then enter it with `not-seen.mjs` and the words of the script that say it:
by itself it draws nothing (confetti after a press), and the page passes on your word alone, which the last line counts; or it draws something, you build that with the same
means (a canvas for a canvas) and name the block with `--built`, and a person looks at it once in an ordinary browser. An answer is for one drawing on
one page and falls when the page, that block or the live picture is new.

**A long page can fail because small differences add up**: a picture's room that is 0.14 px too high draws all that follows a pixel lower.
Where most of the difference goes away once strips of the page may move by 1 or 2 px, the pixel reason ends with a hint: the box that
causes most of it and both heights. Take the live height, best in the one rule that all such boxes share. The hint changes no verdict. Where the rows
fit and most of the difference lies inside pictures that are a part of a pixel higher or lower than on the live page, it says that: a probable cause. The source's own rule for
the frame follows where the saved styles give it: build it that way. A second one names pictures that ours draws from a file of
another width than the live page. It stands only where the difference lies mostly in pictures or a spot lies in one, and says which widths the live page loads.

**A black strip across our picture that no style of the page explains** was not drawn: without a graphics chip the browser can leave
it out around a picture with `transform: rotate(…)`, round corners and a very large shadow, in a section with `overflow: hidden` or
`clip`. `will-change: transform` on that very picture ends it; another `overflow`, or turning the box around it, does not. What the
check misses under the strip is there: don't look for it in the content.

**An icon, a logo or a picture that is wrong in its own box** does not pass, however little of the page it is. The line gives
the place, the live file, ours with its block, and what differs: the colour, the drawing or the size. It is asked where ours
has a drawing of its own at that place. Not seen: a small logo in a slightly paler colour on white, an icon a tenth smaller, a
filled one a third larger and a drawing in the ground of a box (dots, a pattern): compare those yourself when you build the
block. The words in a search or form field are compared by font and size too: a field does not take the page's font by itself.
A photo that is the same in other colours does not pass either: some live servers change the colours in the copies they make,
and a visitor sees that copy, not the original. The line gives the address of the copy the live page loads: take that file.

**A page that follows the hour or the date** (a sky by the time of day, what is on today) is compared at the moment its
live picture was taken: our page and every later look at the live page get that clock (`clock` in `baseline.json`), and it
runs on. So let the code follow the visitor's clock as the live page does; never fix the state the picture shows. What depends
on the day (open today, the next date) is worked out from stored hours or dates, never stored as today's answer: where our code
asks for today, the check opens ours a day and three weeks later too, and a card that has lost a text by the next day, with
nothing in its place, fails. Where the live page drops that text by itself too ("Last day"), enter with `not-seen.mjs` where
its rule or date stands. Not seen by the check: a copy that is wrong only at another hour. Read the hours from the live
page's script. Where the server chooses the state and not the browser, say so in your report.

**A card whose picture leads nowhere** while the live one opens the card's page is named as REPAIR and fails nothing. The title's link
is stretched over the card (`a::after { position: absolute; inset: 0 }`) and a positioned box between the two ends that layer or cuts it:
position the card, and nothing between it and the link. The line says so too when the link covers less than nine tenths of the picture,
or only its own words. The other way round, **a press on … does nothing**: something in the card lies over the link, mostly an arrow with a
`mask` or a positioned picture (one line for a kind of card; the cure is in SKILL.md, "What moves and what reacts"). It fails, for one of the kind was
pressed on ours and nothing came of it; a script on the card that answers makes it right. The result says how
many points were asked; a kind of card that was never asked is named: press it by hand, as what is lost only under the pointer.

**A link to a place in its own page that is not there** (`leads nowhere`) fails, also where the live page's link was not used, unless the
live page's own does the same. Mostly the address lost its page: the line says where the live link leads.

**What follows the reader** (`position: sticky` or `fixed`) is noted on both sides while the page is scrolled for its picture,
where a standing copy looks right. What stays in the window over 1200 px on the live page and stands on ours fails, with the
likely cause: mostly an `overflow` on `body` or another box around it, which switches sticky off (`overflow: clip` does not).

**A place with several designs, one of them seen** (a card that changes by itself, a carousel, tabs) looks right as a still picture,
because every capture holds the page's timers. The freeze watches each such place on the live page once more, untouched, for 30 s
and says what came; the page file names it, with pictures of the designs. Where the live page changes by itself, ours is watched
too, at every width, and fails until it changes between the same designs. "It stood still" is said only when no other design was
drawn and no more than 1 % of the picture changed. It proves nothing (on a busy machine a card that changes every few seconds stood
still, and a design that stays for more than 30 s is not noticed). The page does not pass before you have read in the live page's script whether the place changes
by itself, and entered it with `not-seen.mjs`, as for an empty drawing above: it changes by a control only, and the page passes; or it changes by itself, you build that and name the block with `--built`. A place that could not be watched stays open: look at the live page by hand, or tell the owner.

**A place that follows the visitor's clock** is compared at the hour of the frozen picture only. Where the live page keeps several
designs in one place and our code reads the hour, the check opens ours once at every hour, without a live load, and names as REPAIR
when two are seen on each other, with the hours and our rule that keeps one on, when none is seen, or when a block that reads the
hour shows the same all day. It fails nothing. Whether the other designs look like the live ones it cannot say: tell the owner.

**What a visitor can use is checked too**, at 1440 and 360, menus first: every menu, tab, accordion, filter, slider, dialog and
player of the live page is used on both sides. A page fails when an action is missing or does nothing, shows other words or
links, goes elsewhere, does not close, opens more than 8 px from its place, has a text that ends past the screen there and
not on the live page, or when a control in what it opens starts or ends more than 8 px elsewhere and a visitor sees it
(`shows controls that start or end elsewhere` names one, both edges and how far; how wide the unseen area of a link is
doesn't count). The menus of a header that several pages
share are used on the first one, and fail that page. A page's actions are used once its pictures and texts pass at every
width, or when it fails a second time, the home page's in its first check already, as those of the first page with
another menu, so that you can repair both in one round; and again when its document, a fragment (menu, footer), a script, a block's own style or the host changed: a
script can break without a pixel changing. When only `styles/` changed since the page passed, it is `actions owed`: not
passed, no round used, nothing for you to fix. The check that finds every page built and nothing failing uses them by
itself, but not while a page that was set aside still has its `--again` (the home page's it uses all the same). So end
with one without `--only`. Notes (`actions.notes` in `gates/check/pages/<slug>.json`) fail nothing.
`DRAWN DIFFERENTLY` is one of them: in an opened panel a word is right, but its button, colour or place is not. Look at the two pictures it names and
repair what a visitor would see, with the next change of that code.
A filter, a day choice or a tab is tried on ours at 1440, in a load of its own: `finds nothing` means that none of its choices
leaves anything of the list. Give the data the column it asks for. A calendar in which 28 days in a row find nothing fails only where
the live page's record has a day that showed something; else it is a note, `NOT JUDGED`: choose a day on both. `not all tried` fails
nothing and says why; a panel with a field to write in, and a filter that asks another host, are left alone: try them by hand.
What the live page itself had no time for, `freeze` uses in more loads, after all first records and as long as a load
brings something (only the check of that page waits); where the live page is another one each time, or it is still too much, those controls stay open: no round, no pass, and the closing line names them for your report.
What the time did not suffice for on ours is used once more, alone. If that is not enough either, the page stays open: `no fault of the page`
means what it says, no round is used, and after two such checks you list it in the report and go on. `has to be used on the live page
once more`: start `freeze`, it does only that, and check again.
A control named `NOT CHECKED` changes, on the live page, only what also moves there by itself (a slider that turns on its
own): the check cannot tell what it does. Use each one on ours, and on the live page as far as the rule above lets you, repair ours where it does less, and
say in your report what you saw. `Not checked, 213 alike` counts entries of long lists (cards, questions, pins on a map) the time did not
reach: at least three of each list were used on both sides, and on the live page those all did the same. Such a page can pass. Take the
sentence with its number into the report, and write no script of your own for them. `choice(s) NOT TRIED` names choices the check left alone: do the same with them. `action(s) NOT TRIED` are controls no check presses,
because a press changes something for the site (a vote, a basket), or whose request was stopped: the page does not pass without an answer. Don't press
them on the live page. Read in its script what each does, build that, and enter it with `not-seen.mjs --built <block>`; without `--built` you say that
a press shows a visitor nothing there. One call can name several controls and several pages where the same script serves them. `BY NAME ONLY`
names lists of which only the first entries were opened (a third menu level, a long list of choices): look at the others.
What repeats every two seconds or more stands still while a page is used, on both sides. A slider that turns faster, or
by CSS alone, goes on: beside it "does something" can be wrong for a control that does nothing, and no line says so.
A text counts only where a visitor sees it at that width: `it is in our page, but a visitor does not see it` means it is
hidden, see-through, folded shut or beside the page. A text without two letters or digits in a row (`<`, `1`, `...`) is
never asked for: only the picture shows that it is missing. Nothing is opened at 768, 1024 and 2560: a text that is in a
closed part there and missing on ours at that width alone is not found. Nor are words that stand in an element without a
box of its own (`display: contents`) themselves, not in a child.
`freeze` records the live side in the load it makes anyway, the home page first: **before you write the header, read
`gates/all-1440/<home>/actions/header.md` and the one at 360** (what opens, its words, links and place) and look at the
pictures beside it. What the page itself has is in `record.md`. Ours are in `actions-here/`.

**Know what updates a feature.** Give each one `updates: { source, here }` in `parity.json`: `nobody` (a menu, a
player), `author`, or the address that feeds it (an index, a sheet, an API). A list fed by an address gets a `new-entry`
check: it adds a made-up entry to that address's answer, in the browser only, and the page must show it. A list that
updates itself on the source and is typed here is `interim`, with what the owner must provide. A list that only moves on
with the calendar gets a `by-date` check; a typed list without any behaviour is content, not a feature: leave it out. What
has a control on the source is used through that control, whatever else it does.

**What comes from another host is named.** A feature that runs the customer's own widget, or reads another service, gets
`outside: [{ host, kind: "embedded" | "data", owner: "what the owner has to allow" }]`. `--require-operated` finds every
such host and tries it on both of our hosts; nothing may come from the source's own address, not even a picture. A service
that refuses our address is the owner's: write `dynamics-report.md`'s part "For the owner" at the top of what the owner
has to do in your report, and never call that feature done.
An embedded widget has a link to the service's own page. Show it when the script does not load, and when what the widget
should show (its list, its map entries: the block names the selector) is not there after 8 s: that covers data that is
refused and data that never comes, however the widget words it. Keep watching: take the link away when the widget comes late after all. The check loads the page once more with the data refused
and lists a missing link as `REPAIR`: ours, repair it. Where the service refuses our address, a missing link fails the
page's feature (`service-link`): it has to stand in that place and lead to the film, map or form itself, not to the
service's home page. A service without a public page of it: `page: null` and `noPage: "why"` in `outside`, and it is
told to the owner.
"Depends on the place" in the report means: answered here, but a cache may keep the answer and its permission may not be
the same for everyone, so some visitors may see the feature empty. Say that to the owner as it stands there. **Never ask
such a service without an origin** (`curl` does): a cache could keep that answer and refuse the customer's own visitors.

**A number the live page changes is not text.** A share count, places left, a price or a date of today: load it from where
the live page gets it, or type it and name it in `parity.json`'s `fixed: [{ value, on, source }]`, for the owner. The
check finds the ones that differ between the live pictures; numbers of one digit, and prices and dates that change by the
day, only you can see.

**Dynamic features are used, not counted.** Every feature marked `done` or `interim` has a check that clicks, types or
plays it, at 1440, and at 360 where the control differs; `dynamics-check.mjs --require-operated` fails the rest. A form
that has no endpoint yet is marked `interim` and gets `form-flow` with `sends: false`: at its end it tells the visitor that
nothing was sent, on an element with `data-not-sent`, and never shows the source's thank-you.