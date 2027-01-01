#!/usr/bin/env node
/**
 * skills/replica/scripts/stitch-shot.mjs
 *
 * Scroll-and-stitch full-page screenshot for the stardust:replica
 * source-fidelity gate. Chromium's fullPage:true (captureBeyondViewport)
 * renders lazy-decoded images as gray placeholders on JS-heavy live sites —
 * a fullPage shot of a page whose DOM says "loaded" can still be visually
 * wrong. This tool scrolls viewport by viewport, waits for in-viewport image
 * completeness per chunk, screenshots each chunk, and stitches the PNG.
 *
 * Run it IDENTICALLY on the live page and on the served prototype so the
 * instrument is symmetric — an asymmetric capture (fullPage on one side,
 * stitch on the other) manufactures pixel diffs that aren't there.
 *
 * Hardening baked in (each one is a recorded false-measurement trap; the
 * live-navigation pieces live in the shared ../../stardust/scripts/browser.mjs):
 *   - real Chrome headless with ITS OWN identity by default (live-session
 *     launchLiveBrowser; bundled Chromium only when Chrome is missing) plus the
 *     STANDARD REQUEST HEADERS on document requests: a bare context still 403s
 *     on Akamai (F-R1) — the headers are the other half of the fix. No user
 *     agent is set unless --ua says so; no stealth flag by default.
 *   - a bot-management challenge/blocked interstitial FAILS LOUD (exit 3),
 *     never captured as if it were the source (the Access-Denied trap). So
 *     does a 2xx DENIAL PAGE (live-session's pageDenial owns the rule): gotoLive
 *     reads the entry, and the page is read once more after the dismissal
 *     sweep(s), before the capture (a denial page a script renders after
 *     domcontentloaded). The message names the signature and says "origin
 *     blocked"; a re-check that cannot read the page is one stderr line
 *     (`denial-page check skipped`), never a pass. Escalate with --headed
 *     (real Chrome with the challenge-solve window).
 *   - waitUntil 'domcontentloaded' (never 'networkidle'): live sites with
 *     analytics beacons never reach networkidle — hard timeout otherwise.
 *   - TWO overlay classes dismissed: cookie consent (CLICKED accept, not DOM
 *     removal, so consent-gated layout settles the way a real visit does)
 *     AND timed marketing/newsletter interstitials (CH-1: an undismissed
 *     "Sign up!" modal bakes a pixel-diff contributor into the live capture
 *     that no prototype fidelity can null out). The mouse is PARKED
 *     afterwards (bottom-left): a dismissal click leaves the cursor over the
 *     page, and any :hover-styled element under it would be silently
 *     captured in hover state. --consent / --dismiss add a site's own
 *     selectors; --no-dismiss turns both classes off (gate.sh passes all
 *     three through to BOTH captures, so the live side is dismissed exactly
 *     like the build side).
 *   - --locale pins Accept-Language + context locale: geo-redirecting sites
 *     (recorded: a car brand → /ch-de/, a fashion brand → /ww/) otherwise capture
 *     a different locale per run — nondeterministic live side.
 *   - animation/transition freeze is injected AFTER the lazyload settle
 *     pass: injecting it before breaks some lazy loaders' swap logic. The
 *     freeze also pauses every <video> at t=0 (one that plays by itself is a
 *     plain area in the picture: coverFilms) and clears all pending JS
 *     timeouts/intervals (CSS-only freezing stops neither <video> playback
 *     nor slick-style autoplay timers — the same page never pixel-matched
 *     itself), then clicks the first slick-convention carousel dot so both
 *     sides capture slide 1 deterministically. All symmetric — applied
 *     identically to live and prototype, so it cannot bias the diff. The
 *     freeze CSS is a CONSTRUCTED stylesheet (document.adoptedStyleSheets,
 *     applyFreeze): a strict Content-Security-Policy (style-src with a nonce,
 *     no 'unsafe-inline') rejects an injected <style>, and the capture used to
 *     exit 1 there. A freeze that cannot be applied is a WARNING and the
 *     record's freeze 'failed: <msg>', never an exit.
 *   - FONT-LOAD assertion before capture (F-B2 companion): a face that
 *     failed to load renders the capture in fallback type — the same
 *     silent-false-measurement class as capturing a challenge page. After
 *     document.fonts.ready every DEAD FACE (deadFontFaces: status 'error'
 *     with no loaded face of the same family, weight and style — a fetch
 *     that failed, or a local() source this browser lacks) is reported
 *     LOUDLY and recorded as the capture record's fontsFailed; a check that
 *     could not run is fontsFailed null + fontCheck, never "every face
 *     loaded". The operator decides: instrument-induced (fix the capture)
 *     or real on the live site (capture-state — log it).
 *   - page height is measured AFTER the settle pass: entrance-animated
 *     sites inflate scrollHeight until elements go inview, so the
 *     pre-settle height is fake. It is RE-MEASURED after every chunk's scroll
 *     (heightNow): a document that shrinks or grows during the capture (a
 *     sticky header a scroll class makes 8 px shorter) is captured to its
 *     settled height — targets clamp to the current height, the next chunk
 *     starts where the last one ended (nextChunkStart), and the record says
 *     heightChange { initial, final }. Growth is followed up to heightCap (an
 *     endless feed: a WARNING, capped: true).
 *   - FIXED / STICKY layers are captured ONCE: chunk 1 shows the page's top
 *     as a visitor sees it; from chunk 2 on, a fixed layer is made
 *     transparent (opacity, so layout never moves) and a sticky one too while
 *     it is stuck (displaced from its own place). Where a later chunk reaches
 *     back into chunk 1 (a page under two windows high), chunk 1's rows stay
 *     (stitchRows; fixedLayers.top: 'kept' on the record). A repeated header
 *     covered a band of content at every seam on both sides, and a defect
 *     under a seam scored 0 % (layerAction). The scan re-runs after every
 *     chunk's scroll, so a header a scroll class makes fixed, or a widget
 *     injected later, is caught where it appears (a WARNING names it). A
 *     backdrop (negative z-index, or ≥ 90 % of the viewport) is never hidden
 *     (isBackdrop). Not seen: a fixed element inside a shadow root. A fixed
 *     layer still showing after the dismissal sweeps whose text reads like
 *     consent / sign-up copy is printed as a WARNING (overlaySuspects) — an
 *     overlay no candidate closed.
 *
 * Usage:
 *   node skills/replica/scripts/stitch-shot.mjs <url> <out.png> [options]
 *     --width <px>        viewport width                    (default 1440)
 *     --vh <px>           viewport height / chunk size      (default 900)
 *     --settle            slow-scroll lazyload settle pass before capture
 *                         (use on live JS-heavy pages; harmless elsewhere)
 *     --consent <sel>     extra consent-accept selector, tried before the
 *                         built-in candidates (OneTrust, "Accept all", …)
 *     --dismiss <sel,...> extra overlay-dismiss selectors (marketing modals
 *                         with non-standard close controls)
 *     --hide <sel,...>    remove the matched elements from the capture
 *                         (display:none, applied before the settle pass): no
 *                         band at their place, no space they reserved, and a
 *                         fixed bar is not repeated in every chunk. --dismiss
 *                         CLICKS its selectors and leaves layout as it was;
 *                         this one removes. Space reserved outside the
 *                         element (a body or main offset) stays.
 *     --no-dismiss        dismiss no overlay at all (gate.sh --no-dismiss)
 *     --headed            escalation: real Chrome + the challenge-solve window
 *     --locale <tag>      pin Accept-Language + locale (e.g. en-GB)
 *     --ua <string>       user agent                        (default: the browser's own)
 *     --wait <ms>         initial post-load wait            (default 1200; 3000 with --settle)
 *     --timeout <ms>      goto timeout                      (default 60000)
 *     --hold-timers       repeating timers of --hold-min ms or more never tick (default OFF; § Timer hold below)
 *     --hold-min <ms>     a higher threshold for the hold; implies --hold-timers (default and floor 2000)
 *     --freeze-baseline   origin baseline (opt-in, default OFF): the capture is
 *                         frozen as <dir>/baseline.png + baseline.json beside
 *                         <out.png>, for gate.sh --gate-against-baseline (below)
 *     --check-baseline    print a fresh shot's Δheight vs the frozen baseline
 *     --force             re-freeze over an existing baseline
 *     --snapshot <file>   also write the LIVE SNAPSHOT of this load to <file> (reference.mjs freeze asks for it on the
 *                         capture that becomes baseline.png): after the stitch, on the same page, its fixed layers
 *                         shown again — ../../diff/scripts/live-snapshot-capture.mjs (the DOM, the element table and
 *                         each gate probe's own live-side measurement; live-snapshot.mjs --help). No navigation.
 *     --sheets            with --snapshot: the page's style sheets and font files, from the answers it got for them (live-sheets.mjs)
 *     --snapshot-spec <json>  what the snapshot covers ({ contentDiff, visualDiff, chromeParity } — live-snapshot.mjs
 *                         specFor / mergeSpec); default content-diff and visual-diff at --main main, chrome-parity's
 *                         header and footer
 *   node skills/replica/scripts/stitch-shot.mjs baseline <dir> [--url <u>] [--width <px>]
 *   node skills/replica/scripts/stitch-shot.mjs record <live.json> --origin live|baseline …
 *                         the gate's bookkeeping, no browser (HELP § Origin baseline)
 *
 * Timer hold (--hold-timers, default OFF — without it a capture is what it was): an auto-advancing carousel is
 * captured on whatever slide the timer clear catches, and the clear moves by seconds between identical captures (a
 * consent click that reloads the page restarts the carousel's clock after --wait is spent). The hold is an init
 * script — it runs before any page script in every document, a reload included — that wraps setInterval and
 * setTimeout (installTimerHold):
 *   - a setInterval of --hold-min ms or more is registered (a real id) and its callback never runs;
 *   - a setTimeout of --hold-min ms or more fires ONCE as the page asked (anti-flicker reveals, delayed script
 *     loading and late consent UI are one-shot timeouts of that length); the NEXT link of a chain is held: one
 *     armed while such a callback runs, or the same callback code with the same delay as one that already fired on
 *     this document (a carousel that re-arms from a transition-end handler; another callback with that delay still
 *     fires; the same code armed twice with one delay, and bound functions, which share one source text, read as a
 *     chain). Not held: a timeout that is only ever started inside a press (a message that goes after some seconds, by one
 *     function for all of them). A chain is not known before its first tick, so a
 *     timeout-driven carousel has advanced once then, an interval-driven one stands on its first slide;
 *   - so on a live page, when everything is written, each chain that was caught is run once by hand, with the network shut
 *     (turnsByHand). What moves nothing is a service that asks again, and the capture stands as it was made. Where something
 *     moves, the page is loaded once more with the first timeouts of that delay held too, and everything is taken from
 *     that load: the first slide, as a visitor finds it. The record says timers.turns [{ every, at, y }]. A chain that
 *     goes to another page or opens a dialog moves nothing. --hold-first <baseline.json> holds the same delays on our
 *     page and in a second look at the live one, from the first load on. Any one-shot timeout of that delay is held with them;
 *   - after the actions, last of all, each interval and each script animation that was running when the picture was taken is run
 *     once in the same way, and no second load follows (they never ran before). What turns is added to timers.turns with `by`
 *     ('interval', 'animation'), and `small` where only something smaller than 20 x 10 px changed; timers.loops = how many were tried;
 *   - an element.animate() that ends after --hold-min ms or more runs and is drawn to its end, but the page is not told
 *     that it finished (onfinish, the finish event, `finished`): a slideshow whose clock is such an animation stays on
 *     its first slide. What a page shows only after it is not in the picture either: `animations` in the record;
 *   - shorter timers and requestAnimationFrame are untouched.
 * The record says timers { hold, held, intervals, chains, animations (when there are any), delays } for the captured document. A hold that was
 * asked for and is not installed there is exit 1, no PNG — never a capture that reads as held.
 *
 * Example:
 *   node skills/replica/scripts/stitch-shot.mjs https://www.example.com \
 *     stardust/replica/gates/home-1440/live.png --width 1440 --settle
 *
 * Writes <out.png> and <stem>.capture.json beside it (live.png →
 * live.capture.json): { writtenBy, seconds (per step), still (--still: true, or what the page was still doing after today's pause), looks (--still: how often a look found it not still yet, by what it was doing), url, width, vh, height (the PNG's),
 * chunks, denialCheck ('ok' | 'skipped: <reason>' — the denial-page read
 * after the dismissal sweeps), freeze ('applied' | 'failed: <msg>'), fontsFailed ([] | the dead faces' families |
 * null + fontCheck "failed: <msg>"), fixedLayers ('once', the count, late = those
 * that appeared after scroll 0), heightChange ({ initial, final[, capped] } — only
 * when the document's height changed during the capture), timers (only with --hold-timers), closedNotes (their words), popups (those of an outside service among them: { service, says }), stuckNotes (those that stayed open: their control closed nothing)
 * and overlays ([{ what, after, at }]: what was closed, not there yet at second `after` and found at second `at`), at }. Removed when a capture starts, written
 * with the PNG — a failed or refused capture leaves none. A --freeze-baseline
 * capture writes baseline.json instead (HELP § Origin baseline), fixedLayers included.
 *
 * Requires: playwright, pngjs (project devDependencies; imported lazily, so
 * --help and the two subcommands need neither), and the master skill's scripts
 * dir alongside (browser.mjs — the replica Setup copies both).
 * Exit codes: 0 written, 1 error (also a layout overflow, #602: the page's own CSS at Chrome's layout
 * maximum, refused before the settle pass — no PNG), 2 a baseline refusal (exists without --force,
 * fonts failed, a check aimed at baseline.png), 3 bot challenge (live side
 * blocked — an edge interstitial or a 2xx denial page; fail loud, never
 * captured, no PNG and no capture.json; escalate with --headed).
 */

/* eslint-disable import/no-extraneous-dependencies, import/extensions, no-await-in-loop, no-restricted-syntax, brace-style, object-curly-newline, max-len */
/* standalone dev tool: sequential page ops use awaited loops by design */
import { writeFileSync, mkdirSync, existsSync, readFileSync, realpathSync, renameSync, rmSync } from 'fs';
import { basename, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { hasPicture } from './live-pictures.mjs';
import { readPng, writePng } from './png-fast.mjs';
import { clockNow, clockOf, clockScript, clockZone } from './capture-clock.mjs';
import { FAR, OURS_FAR, followEnd, followStep, topLost } from './capture-follow.mjs';
import { MOVE_WIDTHS, drawingsNow, emptyItems, endlessAtStart, inEveryScreen, inRows, isBig, lessArgs, lookOf, lower, measureDrawings, measureOurs, movesIn, otherwise, paste, placesNow, rowsOf, stripsOf, visit, withStill } from './capture-moves.mjs';
import { brokenIn, brokenPictures, leavesOf, pictureAnswers } from './capture-broken.mjs';
import { watchPhotos } from './photo-sums.mjs';
import { keepPoints, watchPoints } from './served-from.mjs';
import { FONTS_DIR, SHEETS_DIR, facesInPage, facesOf, saveFonts, saveSheets, scriptedInPage, watchSheets } from './live-sheets.mjs';

// browser.mjs lives in the master skill's scripts dir. Two layouts exist:
// the plugin tree (skills/replica/scripts ↔ skills/stardust/scripts) and the
// documented project copy (scripts/replica ↔ scripts/stardust) — resolve either,
// so a project re-copy can't silently sever the shared hardening.
const HERE = dirname(fileURLToPath(import.meta.url));
const BROWSER = ['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!BROWSER) {
  console.error('stitch-shot: browser.mjs not found (looked in ../../stardust/scripts/ and ../stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
  process.exit(1);
}
const liveSession = await import(BROWSER.href);
const { isLiveHttpUrl, openBrowser, newLiveContext, gotoLive, dismissOverlays, pageSizeInPage, layoutOverflow, isSourceChange, sourceChangedLine, SOURCE_CHANGED_EXIT } = liveSession;

const HELP = `stitch-shot — scroll-and-stitch full-page screenshot (symmetric capture instrument)

Usage: node stitch-shot.mjs <url> <out.png> [options]
  --width <px>      viewport width (default 1440)
  --vh <px>         viewport height / chunk size (default 900)
  --settle          slow-scroll lazyload settle pass before capture
  --consent <sel>   extra consent-accept selector (clicked, not removed)
  --dismiss <sel,…> extra overlay-dismiss selectors (marketing modals etc.)
  --hide <sel,…>    remove the matched elements from the capture (display:none, before the settle
                    pass: no band, no reserved space, a fixed bar not repeated per chunk); --dismiss
                    only clicks. Default none; selectors are comma-separated, so none holds a comma
  --no-dismiss      dismiss no overlay at all (gate.sh --no-dismiss pass-through)
  --headed          real Chrome with the challenge-solve window (escalation for bot-managed sites)
  --locale <tag>    pin Accept-Language + locale (e.g. en-GB) for geo determinism
  --ua <string>     user agent (default: the browser's own — real Chrome's; the standard headers ride either way)
  --wait <ms>       initial post-load wait (default 1200; 3000 with --settle)
  --still           with --build --settle only, a page of ours: take the picture as soon as the page is still instead of
                    after fixed pauses. Still = no open request of the page, no change of its elements for a moment, no
                    block loading, no announced timer up to 12 s (one that sets itself again and again counts until nothing
                    else happened for 3 s), no running transition, fonts loaded. It scrolls in the same steps, only faster, after the
                    timers up to 1.5 s the page set at its top. A page that does not get still is captured after today's
                    pauses, never later. The live side keeps its pauses.
  --when-still      with --settle, the live page: each of the two long waits, before the scroll and after it, ends as soon as the
                    page is still, and at the latest when it ends without this flag; no picture is taken before 9 s after the
                    load. Still = for 2 s no request of the page open or just ended and no box, picture, colour or word of it
                    changed, no timer to fire that the picture without this flag would have seen, no running transition, fonts
                    loaded. Pop-ups are looked for all the time, during the scroll too. Once one was closed the wait before
                    the scroll is over, still or not, as it is without this flag. The record says (waits) what ended
                    each wait, and when. On a local address no pop-up is waited for, so neither are the 9 s
  --as-live         a local address is a saved live page: pop-ups are waited for as on a live one
  --timeout <ms>    goto timeout (default 60000)
  --clock <t>@<z>   the page's Date starts at the moment <t> (ISO) in the time zone <z> and runs on; default: now. Every
                    capture records the clock it used (clock { at, zone }); capture-clock.mjs says what it leaves alone
  --expect-url <u>  the page <url> must land on, checked after the load and again before the capture (live-session
                    checkLanding). Default <url> itself on a live http(s) URL, nothing on localhost. Pass the page
                    record's finalUrl when <url> is a recorded redirect source (gate.sh and gate-all do)
  --build           <url> is the build, not the source: no landing compared, an HTTP error is exit 1 (gate.sh and gate-all
                    pass it on the build capture)
  --notes <file>    a page of ours: close the notes that were closed on the live page (closedNotes in this baseline.json)
                    by their words, whatever their class, and no other. Without it, or in a record without closedNotes: by class
  --hold-timers     hold autoplay-class timers from document start, in every document (a reload included); default OFF.
                    A setInterval of --hold-min ms or more never ticks. A setTimeout of that length fires once; the next
                    link of a chain (armed inside such a callback, or the same callback code and delay as one that fired) is held —
                    so an interval carousel is captured on its first slide. A live page with a chain that moves something
                    is loaded once more, with its first turn held too: timers.turns [{ every, at, y }] in the record.
                    What an interval or a script animation turns there is run once at the very end and added (by, small).
                    Shorter timers and requestAnimationFrame are untouched. The record gets timers { hold, held,
                    intervals, chains, delays }; a hold that is not installed in the captured document is exit 1, no PNG.
                    Pass it to BOTH sides (gate.sh / gate-all / reference.mjs carry it and record it on the reference).
  --follows <file>  a page of ours: which of the elements that follow the reader on the live page (follows in this baseline.json)
                    stand here: stands [{ name, why }] in the record (capture-follow.mjs). With --settle only
  --moving <file>   a page of ours: the drawings that move by themselves on the live page (moves in this baseline.json, capture-moves.mjs). Ours are
                    asked at 1440 and 360 whether they move as well, and a canvas is shown as it stands when less motion is asked for
  --less-motion <rows>  the page as a visitor sees it who asks for less motion (prefers-reduced-motion: reduce), only the screens with these rows (0-900,4000-4600);
                    this file calls itself with it, for a canvas that moves
  --broken <file>   a page of ours: the pictures that are broken on the live page itself (broken in this baseline.json). Where a
                    loaded picture of ours stands in the place of one: leaves [{ src, x, yA, yB, w, h, share }] (capture-broken.mjs)
  --read <file>     a page of ours: what it says (words, links, names, what is cut), read right after the picture in this very load, as
                    --snapshot reads the live page, for check-once.mjs. { error } where it could not be read
  --hold-first <file>  the delays in timers.turns of this baseline.json are held from their first timeout on
  --hold-min <ms>   a higher threshold for the hold; implies --hold-timers (default 2000, which is also the floor:
                    below it are the timers pages render with, and the capture's own in-page waits)
  --freeze-baseline freeze this capture as the origin baseline (opt-in; default OFF): it is ALWAYS written as
                    baseline.png in <out.png>'s dir (+ baseline.json: capturedAt, url, width, vh, height, settle,
                    chunks, fontsFailed[, timers]), both atomic — <out.png> names the dir only; a freeze aimed at live.png
                    writes baseline.png beside it and never touches live.png (one stderr line). Refused (exit 2,
                    nothing written) when a baseline exists (pass --force) or the capture's fonts failed.
  --check-baseline  capture a fresh shot to <out.png> and print its Δheight vs the frozen baseline in <out.png>'s
                    dir — no verdict; never writes baseline.png: <out.png> named baseline.png is refused (exit 2)
  --force           re-freeze over an existing baseline (with --freeze-baseline)
  --snapshot <file> also write the live snapshot of this very load to <file>, after the stitch, on the same page
                    (diff/scripts/live-snapshot-capture.mjs: the DOM, the element table, each gate probe's own
                    measurement — live-snapshot.mjs --help); no navigation. A snapshot that cannot be taken is exit 1
                    (no capture record). The capture record names it: snapshot { file, capturedAt, contentHash }
  --sheets          with --snapshot: keep the page's style sheets in stardust/current/assets/css and its font files in assets/fonts beside it, from the
                    answers it got for them, each once per content; the capture record lists them (live-sheets.mjs)
  --snapshot-spec <json>  what it covers: { contentDiff: [{ profile, main, chrome }], visualDiff: [{ main }],
                    chromeParity: [{ regions }] } (default: --main main, chrome-parity's header and footer)
  --actions <dir>   then use everything a visitor can use on this very page, menus first, and record what each does
                    (actions-use.mjs → <dir>/record.json, record.md and header.md to read, a picture of every open state). It starts when all
                    other files are written and changes none of them; no navigation. No form is sent. A failure is one
                    line and no record, never another exit code
  --menus <dir> --page <name>   the headers used so far, one file each: menus of the same header are not used again
  --missing <record.json>   only what that record had no time for, and the way to it
  --help            this text

Origin baseline (opt-in, default OFF — gate.sh --gate-against-baseline): one frozen origin per page and width,
so the live site changing between rounds cannot move the pixel gate's target. Two subcommands carry the gate's
bookkeeping — no browser, no network:
  node stitch-shot.mjs baseline <dir> [--url <u>] [--width <px>]
                    is a usable frozen baseline there? baseline.png AND baseline.json (a lone PNG is not one),
                    readable, frozen for this URL and width when given → its capturedAt on stdout, exit 0;
                    else the one-line reason (missing, lone file, unreadable, stale: another URL or width) on
                    stdout, exit 1 — a caller captures one line either way
  node stitch-shot.mjs record <live.json> --origin live|baseline --url <u> --width <px>
                    [--baseline <baseline.json>] [--at <iso>]
                    write the round's live.json beside live.png (atomic): writtenBy, origin, url, width, at —
                    "baseline" (the frozen origin copied over live.png: --baseline required, at = its capturedAt,
                    plus originBaseline { capturedAt, height }) or "live" (a fresh capture, at = --at).
                    A round without the flag retakes a live.png whose record says "baseline". Exit 0; 1 usage.

Writes <out.png> and <stem>.capture.json beside it (live.png → live.capture.json; removed when a capture starts, so a
failed or refused one leaves none): { writtenBy, url, width, vh, height, chunks, denialCheck, freeze, fontsFailed, deadFaces (family|weight|style of each), fixedLayers,
[heightChange,] [timers,] at } — denialCheck = 'ok' | 'skipped: <reason>' (the denial-page read after the dismissal sweeps); freeze =
'applied' | 'failed: <msg>' (the animation / transition freeze, a constructed stylesheet so a strict style-src CSP cannot
reject it; a failure is a WARNING, never an exit); heightChange = { initial, final[, capped] }, present only when the
document's height changed during the capture (the PNG is the settled height; growth past the cap is a WARNING); fontsFailed = [] (every declared face loaded), or the
dead faces' families (status error with no loaded face of the same family, weight and style: a file that failed to fetch,
or a local() source this browser cannot resolve), or null + fontCheck "failed: <msg>" when the check could not run (one
stderr line — never a pass). gate.sh prints it per side, gate-all fails the row. A --freeze-baseline capture writes
baseline.json instead. Fixed/sticky layers are captured once: chunk 1, or where one turns fixed later (a WARNING); a backdrop
(negative z-index, or ≥ 90 % of the viewport) stays in every chunk. A fixed layer left showing that reads like
consent / sign-up copy is a WARNING.
Run the SAME command shape against the live page and the served prototype.
Exit codes: 0 written, 1 error (also a layout overflow: the page's own CSS at Chrome's layout maximum, refused before
the settle pass, no PNG), 2 baseline refusal, 3 bot challenge (live side blocked — an edge interstitial or a
2xx denial page, read by live-session's pageDenial at the entry and after the dismissal sweeps; fail loud, never
captured: no PNG, no capture.json; escalate --headed), 8 the source changed (never with --build): <url> lands on another page than
--expect-url, or answers HTTP 404 / 410 (the last stderr line is \`stitch-shot: SOURCE CHANGED: <url> now <final URL |
HTTP n>\`, no PNG, nothing to retry).`;
export { HELP };
if (process.argv.includes('--help') || process.argv.includes('-h')) { console.log(HELP); process.exit(0); }
export class UsageError extends Error { constructor(msg) { super(msg); this.name = 'UsageError'; } }

export function parseArgs(argv) {
  const rest = argv.slice(2);
  const pos = [];
  const opts = { width: 1440, vh: 900, settle: false, consent: null, dismiss: [], hide: [], noDismiss: false, headed: false, locale: null, ua: null, wait: null, timeout: 60000, expectUrl: null, build: false, holdTimers: null, freezeBaseline: false, checkBaseline: false, force: false, snapshot: null, snapshotSpec: null, actions: null, menus: null, page: null, missing: null };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (a === '--width') { opts.width = Number(rest[i += 1]); }
    else if (a === '--vh') { opts.vh = Number(rest[i += 1]); }
    else if (a === '--settle') { opts.settle = true; }
    else if (a === '--still') { opts.still = true; }
    else if (a === '--when-still') { opts.whenStill = true; }
    else if (a === '--as-live') { opts.asLive = true; }
    else if (a === '--consent') { opts.consent = rest[i += 1]; }
    else if (a === '--dismiss') { opts.dismiss = (rest[i += 1] || '').split(',').map((s) => s.trim()).filter(Boolean); }
    else if (a === '--hide') { opts.hide = (rest[i += 1] || '').split(',').map((s) => s.trim()).filter(Boolean); }
    else if (a === '--no-dismiss') { opts.noDismiss = true; }
    else if (a === '--headed') { opts.headed = true; }
    else if (a === '--locale') { opts.locale = rest[i += 1]; }
    else if (a === '--ua') { opts.ua = rest[i += 1]; }
    else if (a === '--wait') { opts.wait = Number(rest[i += 1]); }
    else if (a === '--timeout') { opts.timeout = Number(rest[i += 1]); }
    else if (a === '--stuck') { opts.stuck = Number(rest[i += 1]); }
    else if (a === '--clock') { opts.clock = clockOf(rest[i += 1]); if (!opts.clock) throw new UsageError('--clock needs <moment>@<time zone>, as in 2026-05-04T17:05:00.000Z@Europe/London'); }
    else if (a === '--expect-url') { opts.expectUrl = rest[i += 1]; if (!opts.expectUrl) throw new UsageError('--expect-url needs a URL'); }
    else if (a === '--build') { opts.build = true; }
    else if (a === '--notes') { const f = rest[i += 1]; if (!f) throw new UsageError('--notes needs <baseline.json>'); opts.notes = closedNotesIn(f); }
    else if (a === '--read') { opts.read = rest[i += 1]; if (!opts.read) throw new UsageError('--read needs <file>'); }
    else if (a === '--follows') { const f = rest[i += 1]; if (!f) throw new UsageError('--follows needs <baseline.json>'); opts.follows = followsIn(f); }
    else if (a === '--moving') { const f = rest[i += 1]; if (!f) throw new UsageError('--moving needs <baseline.json>'); opts.moving = movesIn(f); }
    else if (a === '--less-motion') { opts.lessMotion = rest[i += 1]; if (!/^\d+-\d+(,\d+-\d+)*$/.test(opts.lessMotion || '')) throw new UsageError('--less-motion needs <rows>, as in 0-900,4000-4600'); }
    else if (a === '--broken') { const f = rest[i += 1]; if (!f) throw new UsageError('--broken needs <baseline.json>'); opts.places = brokenIn(f); }
    else if (a === '--hold-first') { const f = rest[i += 1]; if (!f) throw new UsageError('--hold-first needs <baseline.json>'); opts.turns = turnsIn(f); opts.holdTimers = opts.holdTimers ?? HOLD_MIN_DEFAULT; }
    else if (a === '--hold-timers') { opts.holdTimers = opts.holdTimers ?? HOLD_MIN_DEFAULT; }
    else if (a === '--hold-min') { opts.holdTimers = holdMinOf(rest[i += 1]); }
    else if (a === '--freeze-baseline') { opts.freezeBaseline = true; }
    else if (a === '--check-baseline') { opts.checkBaseline = true; }
    else if (a === '--force') { opts.force = true; }
    else if (a === '--snapshot') { opts.snapshot = rest[i += 1]; if (!opts.snapshot) throw new UsageError('--snapshot needs <file>'); }
    else if (a === '--sheets') opts.sheets = SHEETS_DIR;
    else if (a === '--snapshot-spec') { try { opts.snapshotSpec = JSON.parse(rest[i += 1]); } catch (e) { throw new UsageError(`--snapshot-spec needs JSON (${e.message})`); } }
    else if (['--actions', '--menus', '--page', '--missing'].includes(a)) { opts[a.slice(2)] = rest[i += 1]; if (!opts[a.slice(2)]) throw new UsageError(`${a} needs a value`); }
    else if (a.startsWith('--')) { throw new UsageError(`unknown flag ${a}`); }
    else pos.push(a);
  }
  const [url, out] = pos;
  if (!url || !out) { throw new UsageError('need <url> and <out.png>'); }
  if (opts.wait == null) opts.wait = opts.settle ? 3000 : 1200;
  if (opts.still && !(opts.build && opts.settle)) throw new UsageError('--still needs --build and --settle: only a page of ours says when it is ready');
  if (opts.whenStill && (opts.build || !opts.settle)) throw new UsageError('--when-still needs --settle and is for the live page: a page of ours has --still');
  if (opts.read && !opts.build) throw new UsageError('--read needs --build: the live page is read with --snapshot');
  if (opts.build && opts.expectUrl) throw new UsageError('--build compares no landing: drop --expect-url');
  if (opts.menus && !(opts.actions && opts.page)) throw new UsageError('--menus needs --actions and --page: whose menus are recorded?');
  return { url, out, opts };
}

// The extra selectors handed to dismissOverlays: the consent selector first, then the dismiss list.
export const overlayExtras = (opts) => [...(opts.consent ? [opts.consent] : []), ...opts.dismiss];
// Scroll target of the chunk starting at y, clamped so the last chunk ends at the document's bottom.
export const chunkTarget = (y, totalH, vh) => Math.max(0, Math.min(y, totalH - vh));
// Scroll-stall guard (chunk loop below): the window did not advance although the target is > 4 px away. The target
// passed in is the one clamped to the document's CURRENT height (heightNow), so a document that shrank under the
// scroll is not a stall, and a scroll-jacked page (still tall, scrollY stuck) is.
export const scrollStalled = (prevActualY, actualY, target) => prevActualY !== null && actualY <= prevActualY && target - actualY > 4;
// How far a document may grow during the capture and still be followed: twice its height at the start, or four more
// viewports for a short one. An endless feed stops there.
export const heightCap = (initialH, vh) => Math.max(2 * initialH, initialH + 4 * vh);
// The document height the chunk loop works with after a re-measure: the measured one, capped (heightCap); a measure
// that failed or reads as blank (< 10 px) keeps the height known so far.
export const heightNow = (currentH, measuredH, initialH, vh) => (Number.isFinite(measuredH) && measuredH >= 10 ? Math.min(Math.round(measuredH), heightCap(initialH, vh)) : currentH);
// Where the next chunk starts: one viewport on — from where the window actually landed when that is short of the
// chunk's start (the document shrank, or scroll anchoring pulled the window back), so no row is left uncaptured.
export const nextChunkStart = (y, actualY, vh) => Math.min(y, Math.floor(actualY)) + vh;
// The chunk loop without a browser — the tests' model of it, and the rule main() follows step by step. `scrollTo(target,
// chunkIndex)` → { actualY, height } (where the window landed, the document height measured after the scroll).
// → { chunks: [{ target, actualY }], height (settled), stalled: null | { target, actualY, height } }.
export function planCapture(initialH, vh, scrollTo) {
  const chunks = []; let h = initialH; let y = 0; let prev = null;
  const maxChunks = Math.ceil(heightCap(initialH, vh) / vh) * 2 + 2;
  while (y < h) {
    const r = scrollTo(chunkTarget(y, h, vh), chunks.length);
    h = heightNow(h, r.height, initialH, vh);
    const target = chunkTarget(y, h, vh);
    if (scrollStalled(prev, r.actualY, target) || chunks.length >= maxChunks) return { chunks, height: h, stalled: { target, actualY: r.actualY, height: h } };
    prev = r.actualY;
    chunks.push({ target, actualY: r.actualY });
    y = nextChunkStart(y, r.actualY, vh);
  }
  return { chunks, height: h, stalled: null };
}
// capture.json's heightChange: null when the height the capture started with is the one it ended with.
export const heightChangeOf = (initialH, finalH, capped = false) => (initialH === finalH && !capped ? null : { initial: initialH, final: finalH, ...(capped ? { capped: true } : {}) });

// ── Still (--still) ─────────────────────────────────────────────────────────────────────────────
// Runs IN THE PAGE before any page script, and before the timer hold (which then wraps this setTimeout, so a held timer
// is not one the page waits for). Knows the one-shot timers that are still to fire and when the document last changed.
// A timer set from inside a timer is one link of a chain; from the 4th link on it is kept apart (`again`): a player that
// looks every 100 ms whether it is wanted does so for ever. A shadow root (a map, a widget) is noted when it is made: neither an observer
// of the document nor its list of animations reaches into one, and nobody has to search the page for them.
export function installStill(win, longest = 12000) {
  let link = 0; const st = { timers: new Map(), again: new Map(), due: new Map(), roots: [], changed: Date.now() }; const set = win.setTimeout; const clear = win.clearTimeout;
  win.setTimeout = function setTimeout(cb, delay, ...args) {
    const d = Number(delay) || 0; if (typeof cb !== 'function' || d < 50 || d > longest) return set.call(win, cb, delay, ...args);
    const own = link + 1; const list = own > 3 ? st.again : st.timers;
    const id = set.call(win, function announced(...a) { list.delete(id); st.due.delete(id); const before = link; link = own; try { return cb.apply(this, a); } finally { link = before; } }, delay, ...args); list.set(id, d); st.due.set(id, Date.now() + d); return id;
  };
  win.clearTimeout = function clearTimeout(id) { st.timers.delete(id); st.again.delete(id); st.due.delete(id); return clear.call(win, id); };
  const observer = win.MutationObserver && new win.MutationObserver((records) => {
    const seen = new Map(); const differs = (m) => { // an attribute that ends as it began is no change: many pages write the same class again at every scroll
      if (m.type !== 'attributes') return true; const names = seen.get(m.target) || new Set(); seen.set(m.target, names); if (names.has(m.attributeName)) return false;
      names.add(m.attributeName); return m.target.getAttributeNS(m.attributeNamespace, m.attributeName) !== m.oldValue;
    };
    if (records.some(differs)) st.changed = Date.now();
  });
  const watch = (root) => { if (observer) observer.observe(root, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true }); }; watch(win.document);
  const proto = win.Element && win.Element.prototype; const attach = proto && proto.attachShadow;
  if (attach) proto.attachShadow = function attachShadow(...args) { const root = attach.apply(this, args); st.roots.push(root); st.changed = Date.now(); watch(root); return root; };
  Object.defineProperty(win, '__sdStill', { value: st }); return st;
}
/** Before the scroll: a page may start something once the reader stays for a moment, a film for example. The scroll would pass it too fast. */
const SHORT_TIMER_MS = 1500;
export const stillScript = (longest = 12000) => `(${installStill})(window, ${Number(longest)});`;
/** In the page: why it is not still yet, or null. `timers` = wait for those it set: true, or only for those of at most so many ms. `since` = ms since its last request. A chain of timers counts until page and requests were quiet for `chainMs`. */
export function restlessInPage({ quiet, timers, since = Infinity, chainMs = 3000 }) {
  const st = window.__sdStill; if (!st) return 'not watched';
  if (document.readyState !== 'complete') return 'loading';
  if (document.querySelector('[data-block-status="loading"],[data-section-status="loading"],[data-block-status="initialized"]')) return 'a block is loading';
  if (timers === true ? st.timers.size || (st.again.size && Math.min(since, Date.now() - st.changed) < chainMs) : [...st.timers.values()].some((ms) => ms <= timers)) return 'a timer is to fire';
  if (document.fonts.status !== 'loaded') return 'a font is loading';
  if ([document, ...st.roots].flatMap((r) => r.getAnimations()).some((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))) return 'something moves';
  return Date.now() - st.changed < quiet ? 'it changed a moment ago' : null;
}
/**
 * Runs before the page's own scripts: which requests only report. A fetch with `keepalive` outlives its page, and with `no-cors` the page cannot read the
 * answer: it is made to tell something, as a beacon is, and nothing on the page can come from it.
 * Under Playwright's routes one that is sent on to another address never ends (its second step is not made), so that the wait for it always took its longest.
 */
export function installReports(win) {
  const kept = new Set(); const native = win.fetch; if (!native) return kept; const doc = win.document;
  win.fetch = function fetch(input, init) {
    try { const how = (k) => (init && init[k] !== undefined ? init[k] : input && input[k]); if (how('keepalive') && how('mode') === 'no-cors') { const u = new win.URL(input && input.url ? input.url : input, doc.baseURI); u.hash = ''; kept.add(u.href); } } catch { /* the page hears of its mistake from its own call */ }
    return native.apply(this, arguments); // eslint-disable-line prefer-rest-params
  };
  Object.defineProperty(win, '__sdReports', { value: kept }); return kept;
}
/** Is `host` another site than the one of `url`? Its subdomains are the site itself. Pure. */
export const otherSite = (host, url) => { try { const own = new URL(url).hostname.replace(/^www\./, ''); return host !== own && !host.endsWith(`.${own}`); } catch { return false; } };
/**
 * The page's own open requests: films, sockets, beacons and frames of others are not waited for. With `url`, neither are the reports to other sites (installReports).
 * → { open(), since(), oldest(), passed(): the reports still open, [{ host, kind, s }] }
 */
export function watchRequests(page, url = null) {
  const open = new Set(); const reports = new Map(); let last = Date.now();
  const asked = (q) => { let first = q; while (first.redirectedFrom()) first = first.redirectedFrom(); const u = new URL(first.url()); u.hash = ''; return u; };
  const report = async (q) => { const u = asked(q); if (!otherSite(u.hostname, url) || !await page.evaluate((k) => !!window.__sdReports && window.__sdReports.has(k), u.href)) return; if (open.delete(q)) reports.set(q, Date.now()); };
  const ours = (q) => { try { return q.frame() === page.mainFrame() && !/^(media|websocket|eventsource|ping)$/.test(q.resourceType()); } catch { return false; } };
  page.on('request', (q) => { if (ours(q)) { open.add(q); last = Date.now(); if (url && q.resourceType() === 'fetch') report(q).catch(() => { /* it is waited for */ }); } });
  for (const e of ['requestfinished', 'requestfailed']) page.on(e, (q) => { reports.delete(q); if (open.delete(q)) last = Date.now(); });
  return { open: () => open.size, since: () => Date.now() - last, oldest: () => { try { return new URL([...open][0].url()).hostname; } catch { return ''; } },
    passed: () => { const by = new Map(); for (const [q, from] of reports) { const { hostname: host } = asked(q); by.set(host, Math.max(by.get(host) || 0, Math.round((Date.now() - from) / 100) / 10)); } return [...by].map(([host, s]) => ({ host, kind: 'keepalive, no-cors', s })); } };
}
/** One step of a scroll through a live page: at least `min` ms, and up to `max` while a request is open or just ended. */
export async function loadedStep(page, requests, { min, max, quiet = 80 }) {
  const end = Date.now() + max; await page.waitForTimeout(min);
  while ((requests.open() || requests.since() < quiet) && Date.now() < end) await page.waitForTimeout(20);
}
/** Wait until the page is still, at most `max` ms (today's pause). → null, or what it was still doing then. */
export async function untilStill(page, net, { max, quiet = 250, timers = false, everyMs = 40, seen = {} }) {
  const end = Date.now() + max;
  for (;;) {
    const why = net.open() ? 'a request is open' : net.since() < quiet ? 'a request just ended' : await page.evaluate(restlessInPage, { quiet, timers, since: net.since() }).catch(() => 'it navigates');
    if (!why) return null; seen[why] = (seen[why] || 0) + 1;
    if (Date.now() + everyMs >= end) { await page.waitForTimeout(Math.max(0, end - Date.now())); return why; }
    await page.waitForTimeout(everyMs);
  }
}

// ── The timer hold (--hold-timers; header § Timer hold) ────────────────────────────────────────
export const HOLD_MIN_DEFAULT = 2000;
// The floor is the default: the hold was measured at 2000 ms, pages render with shorter timers, and the capture's own
// in-page waits are timeouts of up to 1500 ms — a threshold at or below them could hold the instrument.
export const HOLD_MIN_FLOOR = HOLD_MIN_DEFAULT;
export function holdMinOf(v) {
  const n = Number(v);
  if (v == null || String(v).trim() === '' || !Number.isFinite(n) || n < HOLD_MIN_FLOOR) throw new UsageError(`--hold-min needs a number of ms, at least ${HOLD_MIN_FLOOR} (got ${v})`);
  return n;
}
// Runs IN THE PAGE before any page script (timerHoldScript serializes it), and in the tests on a stub window: wraps
// win.setInterval and win.setTimeout as the header says. A held timer still returns a real, unique id, so the page's
// clearInterval / clearTimeout work. → the state the capture reads back (win.__sdTimerHold, not enumerable):
// { min, held, intervals, chains, delays (the held delays: unique, at most 20) }.
export function installTimerHold(win, min, first = []) {
  const LOOP = 30; const shorts = new Map(); // so many links of short timeouts or frames are a clock of the page's own
  if (win.__sdTimerHold) return win.__sdTimerHold;
  const state = { min, held: 0, intervals: 0, chains: 0, delays: [] };
  const nativeTimeout = win.setTimeout; const nativeInterval = win.setInterval;
  const noop = () => {};
  const ms = (d) => { const n = Number(d); return Number.isFinite(n) ? n : 0; };
  const fired = new Set(); // delay + callback source of the long timeouts that ran on this document
  const source = (cb) => Function.prototype.toString.call(cb); const sig = (cb, d) => `${d}|${source(cb)}`;
  // a message that goes after some seconds: its timeout starts inside a press, every time. It is no chain, and it is not held when one function takes away several of them.
  // One that was started outside a press as well (`alone`) is a slideshow's, which a press only starts anew
  const alone = new Set(); const pressed = () => { const e = win.event; return !!e && e.isTrusted === true && /^(click|(key|mouse|pointer)(down|up)|touch(start|end))$/.test(e.type); };
  let running = 0; let runs = null; // > 0 while the callback of a long timeout runs; runs = that callback and its delay
  // what turnsByHand runs: the chains whose first link has run, each once, with its latest callback. first = how many were held from the start.
  const again = new Map(); Object.defineProperty(state, 'again', { value: again }); if (first.length) state.first = 0;
  // and, once each, what repeats by an interval or by the end of a script animation, as far as it was running when the picture was taken (`mark`, before the capture clears all timers)
  const loops = new Map(); let marked = []; Object.defineProperty(state, 'loops', { get: () => marked }); const now = () => [...loops.values()].filter((x) => x.runs()); Object.defineProperty(state, 'mark', { value: () => { marked = now(); } });
  Object.defineProperty(state, 'ends', { value: () => [...new Set(now().filter((x) => x.by === 'animation').map((x) => x.d))].slice(0, 20) }); // the animations somebody waits for the end of
  for (const k of ['clearInterval', 'clearTimeout']) { const native = win[k]; if (native) win[k] = function clear(id) { loops.delete(id); return native.call(win, id); }; }
  if (first.length) { // does our page move something in another way? Then nobody can say that it stands still
    state.other = 0; const frame = win.requestAnimationFrame; let chain = null; // a loop asks for the next frame in the last one; a single frame, or two, is none. A busy machine draws few: then half a second counts, what LOOP frames take otherwise
    if (frame) win.requestAnimationFrame = function requestAnimationFrame(cb) { const c = { n: (chain ? chain.n : 0) + 1, from: chain ? chain.from : Date.now(), told: !!chain && chain.told }; if (!c.told && (c.n >= LOOP || (c.n >= 5 && Date.now() - c.from >= 500))) { c.told = true; state.other += 1; } return frame.call(win, (t) => { chain = c; try { return cb(t); } finally { chain = null; } }); };
    const css = (e) => { const all = e.target.getAnimations ? e.target.getAnimations() : []; if (all.some((x) => x.animationName && x.effect.getComputedTiming().endTime >= min)) state.other += 1; }; if (win.addEventListener) win.addEventListener('animationstart', css, true);
  }
  const hold = (kind, d) => {
    state.held += 1; state[kind] += 1;
    if (state.delays.length < 20 && !state.delays.includes(d)) state.delays.push(d);
    return nativeTimeout.call(win, noop, 0); // an id of the page's own timer pool
  };
  win.setInterval = function setInterval(cb, delay, ...args) {
    const d = ms(delay);
    if (d < min && first.length) state.other += 1;
    if (d < min) return nativeInterval.call(win, cb, delay, ...args); const id = hold('intervals', d); if (typeof cb === 'function') loops.set(id, { by: 'interval', d, runs: () => true, run: () => cb.apply(win, args) }); return id;
  };
  win.setTimeout = function setTimeout(cb, delay, ...args) {
    const d = ms(delay);
    if (d < min && first.length && typeof cb === 'function') { const n = (shorts.get(sig(cb, d)) || 0) + 1; shorts.set(sig(cb, d), n); if (n === LOOP) state.other += 1; }
    if (d < min || typeof cb !== 'function') return nativeTimeout.call(win, cb, delay, ...args);
    if (first.includes(d)) return hold('first', d);
    const own = running === 0 && pressed(); if (!own) alone.add(sig(cb, d));
    const link = own && !alone.has(sig(cb, d)) ? null : fired.has(sig(cb, d)) ? d : running > 0 && runs && source(runs.cb) === source(cb) ? runs.d : null;
    if (link !== null) again.set(sig(cb, link), { d: link, run: () => { running += 1; const was = runs; runs = { cb, d: link }; try { cb.apply(win, args); } finally { running -= 1; runs = was; } } });
    if (running > 0 || link !== null) return hold('chains', d);
    return nativeTimeout.call(win, function longTimeout(...a) {
      fired.add(sig(cb, d)); running += 1; const was = runs; runs = { cb, d };
      try { return cb.apply(this, a); } finally { running -= 1; runs = was; }
    }, delay, ...args);
  };
  // a slideshow whose clock is a script animation: it runs and is drawn as it is, but the page is not told that it ended
  const proto = win.Element && win.Element.prototype; const nativeAnimate = proto && proto.animate;
  if (nativeAnimate) proto.animate = function animate(...args) {
    const a = nativeAnimate.apply(this, args); const end = a.effect ? a.effect.getComputedTiming().endTime : Infinity;
    if (!Number.isFinite(end) || end < min) return a;
    state.held += 1; state.animations = (state.animations || 0) + 1; const listen = a.addEventListener; let told; const never = new Promise((ok) => { told = ok; }); let own = null; let asked = false; const ends = [];
    Object.defineProperties(a, { finished: { get: () => { asked = true; return never; } }, onfinish: { get: () => own, set: (f) => { own = f; } }, addEventListener: { value(type, ...rest) { if (type !== 'finish') listen.call(a, type, ...rest); else ends.push(rest[0]); } } });
    loops.set(a, { by: 'animation', d: Math.round(end), runs: () => /^(running|finished)$/.test(a.playState) && !!(own || asked || ends.length), run: () => { const e = { type: 'finish', target: a, currentTarget: a }; for (const f of [own, ...ends]) if (f) (f.handleEvent || f).call(f.handleEvent ? f : a, e); told(a); } });
    return a;
  };
  Object.defineProperty(win, '__sdTimerHold', { value: state });
  return state;
}
// The init script: installTimerHold itself, serialized (the tested rule is the rule that runs).
export const timerHoldScript = (min, first = []) => `(${installTimerHold})(window, ${Number(min)}, ${JSON.stringify(first.map(Number))})`;
/** The turns a live record names, and the delays to hold for them. Pure but for the read. */
export const turnsIn = (file) => { try { const t = JSON.parse(readFileSync(file, 'utf8')).timers.turns; return Array.isArray(t) ? t : []; } catch { return []; } };
/** What follows the reader on the live page, from its record; null for one that does not say. Pure but for the read. */
export const followsIn = (file) => { try { const l = JSON.parse(readFileSync(file, 'utf8')).follows; return Array.isArray(l) ? l : null; } catch { return null; } };
/** The delays of timeouts to hold from the first one on. The live page needs it for its chains only (an interval never runs); ours for all: it may do with a chain what the live page does with an interval. Pure. */
export const firstDelays = (turns, live = false) => [...new Set((turns || []).filter((t) => !live || !t.by).map((t) => t.every))];
/**
 * Runs IN THE PAGE when everything is written: runs each caught chain once and says which of them moved something. → [{ every, at, y }]
 * With `loops`: the intervals and script animations that were running when the picture was taken, `by` which it is. An animation counts only where its end
 * starts another one. `small`: what moved is less than the size that counts. An error of the page's own code moves nothing and is kept (state.errors).
 * Counted is an element in sight that has another place, picture, colour or other words 1.2 s later, or came or went,, on a page as high as before; not one that also moves
 * without them, nor what lies in such a one. `at` = the box that cuts it off (a slider's window), or what holds it.
 */
export async function turnsInPage({ settle = 1200, loops = false } = {}) {
  const state = window.__sdTimerHold; const chains = state ? (loops ? state.loops.slice(0, 12) : [...state.again.values()]) : []; const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }); const found = []; if (!chains.length) return found;
  const all = () => {
    const m = new Map(); const walk = (root, up) => {
      for (const e of root.children) {
        const cs = /^(script|style|link|meta|title|noscript|template)$/i.test(e.localName) ? null : getComputedStyle(e); if (cs && cs.display !== 'none') {
          const b = e.getBoundingClientRect(); const o = up * Number(cs.opacity); const shows = o > 0.5 && cs.visibility === 'visible' && b.width > 1 && b.height > 1; const seen = shows && b.width >= 20 && b.height >= 10;
          m.set(e, { seen, shows, is: `${Math.round(b.x + scrollX)} ${Math.round(b.y + scrollY)} ${seen} ${cs.backgroundColor} ${cs.backgroundImage} ${e.localName === 'img' ? e.src : ''} ${[...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join('')}` }); walk(e.shadowRoot || e, o);
        }
      }
    }; walk(document.body, 1); return m;
  };
  const changed = (a, b, how = 'seen') => [...b].filter(([e, v]) => { const w = a.get(e); return (v[how] || (w && w[how])) && (!w || w.is !== v.is); }).map(([e]) => e);
  // back at the top a page may move once more as a whole (a bar that opens): asked again until only what never rests is left
  let before = all(); let alone = []; for (let n = 0; n < 3; n += 1) { const was = before; await wait(settle); before = all(); alone = changed(was, before, loops ? 'shows' : 'seen'); if (!alone.length) break; }
  const cut = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (/hidden|clip|auto|scroll/.test(getComputedStyle(a).overflowX)) return a; return e.parentElement && e.parentElement !== document.body ? e.parentElement : e; };
  for (const { d, run, by } of chains) {
    const tall = document.documentElement.scrollHeight; const was = state.animations || 0; try { run(); } catch (e) { if (loops) state.errors = [...(state.errors || []), String((e && e.message) || e).slice(0, 120)].slice(0, 3); /* it moved nothing */ } await wait(settle); const after = all();
    const of = (how) => changed(before, after, how).filter((e) => !alone.some((a) => a.contains(e) || e.contains(a))); let moved = of('seen'); const small = loops && !moved.length; if (small) moved = of('shows'); before = after;
    if (by === 'animation' && (state.animations || 0) === was) continue; // the end of something that happens once
    if (moved.length && document.documentElement.scrollHeight === tall) { const box = cut(moved[0]); found.push({ ...(by ? { by } : {}), ...(small ? { small } : {}), every: d, at: `${box.localName}${box.id ? `#${box.id}` : box.classList.length ? `.${box.classList[0]}` : ''}`, y: Math.round(box.getBoundingClientRect().y + scrollY) }); }
  }
  return found;
}
/** Runs IN EVERY FRAME: what a route does not see. An open socket sends nothing, a beacon and a worker are asked for nothing; `off` false gives them back. */
export function muteInPage(off) {
  const all = [[window.WebSocket && WebSocket.prototype, 'send'], [window.RTCDataChannel && RTCDataChannel.prototype, 'send'], [window.Navigator && Navigator.prototype, 'sendBeacon'], [window.Worker && Worker.prototype, 'postMessage']];
  const was = window.__sdMute || (window.__sdMute = all.map(([o, k]) => o && o[k])); all.forEach(([o, k], i) => { if (o) o[k] = off ? () => true : was[i]; }); if (!off) delete window.__sdMute;
}
/** turnsInPage with the network shut: no request leaves the page, by no way, no dialog stays open, and a page that was to be left, or opened a window, says nothing. Never throws. */
async function turnsByHand(page, alive, loops = false) {
  let other = false; const shut = (r) => { if (r.request().isNavigationRequest() && r.request().frame() === page.mainFrame()) other = true; return r.abort().catch(() => {}); };
  const dialog = (d) => { other = true; d.dismiss().catch(() => {}); }; const popup = (p) => { other = true; p.close().catch(() => {}); };
  const leaves = (q) => { try { if (q.isNavigationRequest() && q.frame() === page.mainFrame()) other = true; } catch { /* of no frame of ours */ } }; page.on('request', leaves); // also where another route, the actions', answers it first
  const beat = setInterval(alive, 5000); page.on('dialog', dialog); page.on('popup', popup); await page.context().route('**/*', shut); const { inFrames } = await import(new URL('./actions-in-page.mjs', import.meta.url).href); const mute = (off) => inFrames(page, muteInPage, undefined, off); await mute(true);
  try { const found = await page.evaluate(turnsInPage, { loops }); return other ? [] : found; } catch { return []; } finally { clearInterval(beat); await mute(false); await page.context().unroute('**/*', shut).catch(() => {}); page.off('dialog', dialog); page.off('popup', popup); page.off('request', leaves); }
}
// What the capture read back from the captured document (win.__sdTimerHold) → the record's `timers`. A document
// without the state, or with another threshold, is not a held capture: throws (exit 1, nothing written).
export function timersOutcome(state, min) {
  if (!state || typeof state !== 'object' || state.min !== min || !Number.isInteger(state.held)) throw new Error(`--hold-timers: the timer hold is not installed in the captured document (${state ? JSON.stringify(state).slice(0, 80) : 'no state'}) — not captured: this capture would read as held`);
  return { hold: min, held: state.held, intervals: state.intervals, chains: state.chains, ...(state.animations ? { animations: state.animations } : {}), delays: [...state.delays].sort((a, b) => a - b), ...(Number.isInteger(state.first) ? { first: state.first, other: Math.floor(state.other), ...(state.ends?.length ? { ends: state.ends } : {}) } : {}) };
}
export const timersLine = (t) => `timers held: ${t.held} of ≥ ${t.hold} ms (${t.intervals} interval(s), ${t.chains} timeout chain link(s)${t.animations ? `, ${t.animations} script animation(s) whose end the page was not told` : ''}${t.delays.length ? `; delays ${t.delays.join(', ')} ms` : ''})${t.chains ? ' — a timeout chain is held after its first tick: that region shows the state after one advance' : ''}${t.first ? `; ${t.first} held from the first turn on` : ''}`;

// ── The animation / transition freeze ─────────────────────────────────────────────────────────
export const FREEZE_CSS = '*,*::before,*::after{animation-play-state:paused!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important;pointer-events:none!important;}[data-sd-own-place]{position:relative!important;inset:auto!important;isolation:isolate}html{scroll-behavior:auto!important}';
// Runs IN THE PAGE: the freeze as a constructed stylesheet adopted by the document. No element is inserted, so a
// Content-Security-Policy style-src without 'unsafe-inline' has nothing to reject (and reports no violation), and
// the page's mutation observers see nothing. → the number of rules adopted (0 = not applied).
function adoptFreezeSheet(css) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; document.__sdFreeze = sheet;
  return document.adoptedStyleSheets.includes(sheet) ? sheet.cssRules.length : 0;
}
const firstLine = (e) => String((e && e.message) || e).split('\n')[0];
// Apply the freeze: the constructed stylesheet first; a page where that cannot work (CSSStyleSheet replaced, an old
// engine) gets the injected <style> the script used before. → capture.json's freeze: 'applied' | 'failed: <msg>' —
// never throws: a capture without the freeze is a WARNING the operator reads, not a page that cannot be captured.
export async function applyFreeze(page, css = FREEZE_CSS) {
  let why;
  try {
    if (await page.evaluate(adoptFreezeSheet, css)) return 'applied';
    why = 'constructed stylesheet not adopted';
  } catch (e) { why = `constructed stylesheet: ${firstLine(e)}`; }
  try { await page.addStyleTag({ content: css }); return 'applied'; } catch (e) { return `failed: ${why}; <style>: ${firstLine(e)}`; }
}
export const freezeLines = (freeze) => (freeze === 'applied' ? [] : [`stitch-shot WARNING: the animation / transition freeze was not applied (${String(freeze).replace(/^failed: /, '')}) — CSS animations and transitions run during this capture: two captures of the same page may differ. The record says freeze: failed.`]);
/**
 * Runs IN THE PAGE after the freeze: the same rules for every open shadow root. No rule of the document matches what is in one: a widget's card kept its
 * transitions, and where it asks for the mouse itself it was drawn in its mouse-over state in the piece whose corner it lay in. Asked again for every
 * piece: a widget may start when it comes into view. → how many there are.
 */
export function freezeRoots() {
  const sheet = document.__sdFreeze; if (!sheet) return 0; const roots = []; let fresh = 0;
  const walk = (root) => root.querySelectorAll('*').forEach(({ shadowRoot: r }) => { if (!r) return; if (!r.adoptedStyleSheets.includes(sheet)) { r.adoptedStyleSheets = [...r.adoptedStyleSheets, sheet]; fresh += 1; } roots.push(r); walk(r); });
  walk(document); document.__sdRoots = roots; return fresh;
}
/**
 * Runs IN THE PAGE after the freeze: an animation that has an end is shown at its end, as a visitor sees it a moment later. Many sites start an entrance
 * whenever a part comes into view: started under the freeze it stayed at its first frame, and the picture showed a gap or words cut off by
 * their box. Its end is set, not reached: no animationend, so no autoplay goes on. Endless ones, those the page holds itself and those driven by
 * scrolling stay as they are. → the elements it was done for.
 */
export function endEntrances() {
  const sheet = document.__sdFreeze; if (!sheet) return []; const done = (window.__sdEnded ??= new WeakSet());
  const list = [...new Set([document, ...(document.__sdRoots || [])].flatMap((r) => r.getAnimations()))].filter((a) => a instanceof CSSAnimation && !done.has(a) && a.playState === 'paused' && a.timeline === document.timeline && a.effect?.target && Number.isFinite(a.effect.getComputedTiming().endTime));
  if (!list.length) return []; sheet.disabled = true; // for a moment: what the page itself says about them
  const own = list.map((a) => { const s = getComputedStyle(a.effect.target, a.effect.pseudoElement); const i = s.animationName.split(', ').lastIndexOf(a.animationName); return i >= 0 && s.animationPlayState.split(', ')[i % s.animationPlayState.split(', ').length] !== 'paused'; });
  sheet.disabled = false; getComputedStyle(document.body).animationPlayState; // eslint-disable-line no-unused-expressions
  return list.filter((a, i) => own[i]).map((a) => {
    done.add(a); const { fill, endTime } = a.effect.getComputedTiming(); if (fill === 'both' || fill === 'forwards') a.currentTime = endTime; else a.cancel();
    const e = a.effect.target; return `${e.localName}${e.id ? `#${e.id}` : e.classList[0] ? `.${e.classList[0]}` : ''}`;
  });
}
// Copy each decoded chunk ({ y, img: { width, height, data } }) into one RGBA buffer of width × totalH;
// rows past totalH and columns past width are dropped. What the piece at the page's top has stays: it alone shows the
// fixed layers. On a page under two windows high the second piece reaches back into it and wiped out the header.
export function stitchRows(chunks, width, totalH) {
  const out = Buffer.alloc(width * totalH * 4); let top = 0;
  for (const [i, { y: cy, img }] of chunks.entries()) {
    const from = Math.max(0, Math.ceil(top - cy)); if (i === 0 && cy === 0) top = img.height;
    for (let row = from; row < img.height; row += 1) {
      const destY = cy + row;
      if (destY >= totalH) break;
      img.data.copy(out, (destY * width) * 4, (row * img.width) * 4, (row * img.width + Math.min(img.width, width)) * 4);
    }
  }
  return out;
}

// ── Origin baseline (opt-in, default OFF) ─────────────────────────────────────────────────────
// One frozen, provenance-stamped origin capture per page × width (baseline.png + baseline.json in the gate
// dir), so a gate round can compare against it instead of a live site that may have changed since the
// last round. The capture itself is the stitch flow in main(); everything here is pure bookkeeping — no
// browser — shared by --freeze-baseline / --check-baseline, the `baseline` and `record` subcommands and
// the tests. Without the flags stitch-shot behaves exactly as before.
export const BASELINE_PNG = 'baseline.png';
export const BASELINE_JSON = 'baseline.json';
export const BASELINE_SCHEMA = 1;
export const BASELINE_WRITER = 'skills/replica/scripts/stitch-shot.mjs --freeze-baseline';
export const LIVE_RECORD_WRITER = { live: 'gate.sh', baseline: 'gate.sh --gate-against-baseline' };

// --freeze-baseline / --check-baseline resolve their targets from <out.png>: a freeze ALWAYS lands in
// <dir>/baseline.png whatever <out.png> was named (a freeze aimed at live.png would otherwise leave the
// round's live shot as the only copy and nothing for baselineExists to find), and a check NEVER writes
// baseline.png (its fresh shot would overwrite the very baseline it compares against — refused before any
// capture). → { out, baselineDir, redirected, refusal }; baselineDir is null without the flags.
export function baselineTargets(out, { freezeBaseline = false, checkBaseline = false } = {}) {
  if (!freezeBaseline && !checkBaseline) return { out, baselineDir: null, redirected: false, refusal: null };
  const baselineDir = dirname(out);
  if (freezeBaseline) {
    const target = join(baselineDir, BASELINE_PNG);
    return { out: target, baselineDir, redirected: target !== out, refusal: null };
  }
  if (basename(out) === BASELINE_PNG) {
    return { out, baselineDir, redirected: false, refusal: `--check-baseline captures a fresh shot to compare against ${BASELINE_PNG} and never writes it — name another output (e.g. ${join(baselineDir, 'live.png')})` };
  }
  return { out, baselineDir, redirected: false, refusal: null };
}

// Both files must exist — a lone baseline.png (an interrupted freeze) is not a baseline.
export function baselineExists(dir) {
  return Boolean(dir) && hasPicture(join(dir, BASELINE_PNG)) && existsSync(join(dir, BASELINE_JSON));
}
export function readBaselineProvenance(dir) {
  try { const p = JSON.parse(readFileSync(join(dir, BASELINE_JSON), 'utf8')); return p && typeof p === 'object' ? p : null; } catch { return null; }
}

// baseline.json: when the origin was frozen, for which page (url, width) and under which capture settings
// (vh, settle), what it measured (height, chunks) and whether every declared font face loaded.
export function baselineProvenance({ url, width, vh, height, settle = false, chunks = null, fontsFailed = [], fixedLayers = null, timers = null, embeds = null, films = [], entrances = 0, drawn = liveSession.DRAWN, shaders = null, clock = null, servedFrom = null, follow = null, broken = null, overlays = null, waits = null, moves = null, empty = null, photos = null, capturedAt = new Date().toISOString() }) {
  return {
    writtenBy: BASELINE_WRITER,
    schema: BASELINE_SCHEMA,
    capturedAt,
    url,
    width: Number(width),
    vh: vh == null ? null : Number(vh),
    height: Number(height),
    settle: Boolean(settle),
    chunks: chunks == null ? null : Number(chunks),
    fontsFailed: Array.isArray(fontsFailed) ? fontsFailed : [],
    fixedLayers,
    ...(waits ? { waits } : {}), // --when-still: what ended each wait, and when
    ...(overlays ? { overlays } : {}), // what was closed before the picture, and at which second it had come
    ...(embeds && embeds.length ? { embeds } : {}),
    films, // always: a picture without this list was taken before films were covered
    entrances, // always, 0 too: without it, before entrances were shown at their end (endEntrances)
    drawn, // by the chip's work in software, the same on every machine (live-session.mjs DRAW_ARGS): a picture without it is not compared with one that has it
    ...(shaders ? { shaders } : {}), // the page's shaders whose limits were put in order: { changed, refused, left } (shader-limits.mjs)
    ...(clock ? { clock } : {}), // when and where the page was opened (capture-clock.mjs)
    ...(servedFrom ? { servedFrom } : {}), // the delivery point nearest to us, or 'not known' (served-from.mjs)
    ...(follow ? { follows: follow.follows } : {}), // what keeps its place in the window (capture-follow.mjs)
    ...(broken ? { broken } : {}), // the pictures that are broken on the live page itself, [] = none (capture-broken.mjs)
    ...(empty ? { empty } : {}), // the large drawings that show nothing, [] = none (capture-moves.mjs)
    ...(moves ? { moves } : {}), // the drawings that move by themselves, [] = none (capture-moves.mjs)
    ...(timers ? { timers } : {}), // only a capture taken with --hold-timers has it
    ...(photos ? { photos } : {}), // a checksum of the bytes of each photo (photo-sums.mjs)
  };
}

// A JSON file written atomically (sibling temp + rename, pretty, trailing newline): a crash mid-write never
// leaves a half-written record for a later round to read. Used for baseline.json and the round's live.json.
export function writeJsonAtomic(file, obj) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(obj, null, 2)}\n`);
  renameSync(tmp, file);
  return file;
}

// Two URLs name the same page when they parse to the same href (a missing trailing slash on an origin, host
// case); unparseable ones compare as strings.
const sameUrl = (a, b) => { try { return new URL(a).href === new URL(b).href; } catch { return a === b; } };

// Is there a usable frozen baseline in `dir` for this round? → { ok: true, provenance } or { ok: false, why }
// — the one line gate.sh prints when it refuses: missing, a lone file, unreadable, or stale (frozen for
// another URL or width than the round's, when those are given). A frozen baseline is meant to be old;
// "stale" is only ever "not this page at this width".
export function baselineStatus(dir, { url = null, width = null } = {}) {
  const png = join(dir, BASELINE_PNG); const json = join(dir, BASELINE_JSON);
  const hasPng = hasPicture(png); const hasJson = existsSync(json);
  if (!hasPng && !hasJson) return { ok: false, why: `no frozen baseline in ${dir} (${BASELINE_PNG} + ${BASELINE_JSON})` };
  if (!hasJson) return { ok: false, why: `${png} has no ${BASELINE_JSON} beside it (an interrupted freeze) — re-freeze with --force` };
  if (!hasPng) return { ok: false, why: `${json} has no ${BASELINE_PNG} beside it — re-freeze with --force` };
  const provenance = readBaselineProvenance(dir);
  if (!provenance) return { ok: false, why: `${json} is unreadable — re-freeze with --force` };
  if (url && typeof provenance.url === 'string' && !sameUrl(provenance.url, url)) return { ok: false, why: `stale: ${json} was frozen for ${provenance.url}, this round's live URL is ${url} — re-freeze with --force` };
  if (width != null && provenance.width != null && Number(provenance.width) !== Number(width)) return { ok: false, why: `stale: ${json} was frozen at ${provenance.width}px, this round is ${width}px — re-freeze with --force` };
  // the one capture-method change that also makes a baseline stale: frozen before fixed/sticky layers were captured
  // once, it would be compared with a build captured the new way
  if (!provenance.fixedLayers) return { ok: false, why: `stale: ${json} was frozen before fixed/sticky layers were captured once (no fixedLayers) — re-freeze with --force` };
  if (topLost(provenance)) return { ok: false, why: `stale: ${json} is of a page under two windows high and was frozen when its second piece was laid over the header (no fixedLayers.top) — re-freeze with --force` };
  if (provenance.drawn !== liveSession.DRAWN) return { ok: false, why: `stale: ${json} was drawn as this machine's own Chrome draws, photos look otherwise there than to a visitor (no "drawn": "${liveSession.DRAWN}") — re-freeze with --force` };
  if (liveSession.drawingUnsure(dir, provenance)) return { ok: false, why: `stale: ${json} was frozen when a drawing of the page could come out empty here though a visitor sees it (no "shaders") — re-freeze with --force` };
  return { ok: true, provenance };
}

// --check-baseline: a fresh shot's height against the frozen baseline. No verdict — it only says how far the
// origin moved.
export function compareBaseline(baseline, fresh) {
  const bh = typeof baseline?.height === 'number' ? baseline.height : null;
  const fh = typeof fresh?.height === 'number' ? fresh.height : null;
  return { baselineHeight: bh, freshHeight: fh, dHeight: bh != null && fh != null ? fh - bh : null };
}

// The round's live.json — gate.sh's record of which origin live.png is: "baseline" (the frozen origin copied
// over live.png; at = its capturedAt, originBaseline carries its figures) or "live" (a fresh capture). A round
// without --gate-against-baseline retakes a live.png whose record says "baseline"; a live.png with no record is a
// live capture, as it always was.
export function liveRecord({ origin, url, width, at = null, baseline = null }) {
  const rec = { writtenBy: LIVE_RECORD_WRITER[origin], origin, url, width: Number(width) };
  if (origin === 'baseline') {
    const b = baseline && typeof baseline === 'object' ? baseline : {};
    return { ...rec, at: b.capturedAt ?? null, originBaseline: { capturedAt: b.capturedAt ?? null, height: typeof b.height === 'number' ? b.height : null } };
  }
  return { ...rec, at };
}

// `stitch-shot.mjs baseline <dir> [--url <u>] [--width <px>]` (HELP § Origin baseline): the capturedAt or the
// one-line reason on stdout; exit 0 usable, 1 not.
export function baselineCommand(argv) {
  const [dir, ...rest] = argv;
  const usage = (msg) => { console.error(`stitch-shot baseline: ${msg}\n\n${HELP}`); return 1; };
  if (!dir || dir.startsWith('--')) return usage('needs <dir>');
  const o = { url: null, width: null };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i]; const v = rest[i + 1];
    if (v === undefined || v.startsWith('--')) return usage(`${a} needs a value`);
    if (a === '--url') o.url = v; else if (a === '--width') o.width = v; else return usage(`unknown flag ${a}`);
    i += 1;
  }
  if (o.width != null && !/^\d+$/.test(o.width)) return usage('--width needs a whole number of px');
  const s = baselineStatus(dir, o);
  process.stdout.write(`${s.ok ? String(s.provenance.capturedAt || 'unknown') : s.why}\n`);
  return s.ok ? 0 : 1;
}

// `stitch-shot.mjs record <live.json> --origin live|baseline --url <u> --width <px> [--baseline <json>] [--at <iso>]`
// (HELP § Origin baseline): the round's live.json, written atomically. Exit 0 written; 1 usage.
export function recordCommand(argv) {
  const [file, ...rest] = argv;
  const usage = (msg) => { console.error(`stitch-shot record: ${msg}\n\n${HELP}`); return 1; };
  if (!file || file.startsWith('--')) return usage('needs <live.json>');
  const o = { origin: null, url: null, width: null, baseline: null, at: null };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i]; const v = rest[i + 1];
    if (v === undefined || v.startsWith('--')) return usage(`${a} needs a value`);
    if (a === '--origin') o.origin = v; else if (a === '--url') o.url = v; else if (a === '--width') o.width = v;
    else if (a === '--baseline') o.baseline = v; else if (a === '--at') o.at = v;
    else return usage(`unknown flag ${a}`);
    i += 1;
  }
  if (!LIVE_RECORD_WRITER[o.origin]) return usage('--origin must be live or baseline');
  if (!o.url || !o.width || !/^\d+$/.test(o.width)) return usage('--url <u> and --width <px> are required');
  if (o.origin === 'baseline' && !o.baseline) return usage('--origin baseline needs --baseline <baseline.json>');
  let baseline = null;
  if (o.baseline) {
    try { baseline = JSON.parse(readFileSync(o.baseline, 'utf8')); } catch (e) { return usage(`cannot read ${o.baseline} (${e.message})`); }
  }
  writeJsonAtomic(file, liveRecord({ origin: o.origin, url: o.url, width: o.width, at: o.at, baseline }));
  return 0;
}

// ── The font check (header § FONT-LOAD assertion) — pure, no browser: the tests read these ──────────────────────────

/** Family names for the record: surrounding quotes stripped, trimmed, empties dropped, unique, sorted. */
export function fontFamilies(list) {
  const names = (list || []).map((f) => String(f ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim());
  return [...new Set(names.filter(Boolean))].sort();
}

/**
 * A face's identity for the dead-face rule: family (unquoted, case-folded) + weight + style — normal = 400, bold = 700,
 * an absent descriptor is the default. `f` is { family, weight, style } (a FontFace's descriptors) or a bare family.
 */
export function faceKey(f) {
  const face = typeof f === 'string' ? { family: f } : f || {};
  const family = fontFamilies([face.family])[0] || '';
  const w = String(face.weight ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const weight = !w || w === 'normal' ? '400' : w === 'bold' ? '700' : w;
  const style = String(face.style ?? '').trim().toLowerCase() || 'normal';
  return `${family.toLowerCase()}|${weight}|${style}`;
}

/**
 * Another company's player, form or map (a frame of at least 50×50 px from another origin) is not the page's own work and draws
 * when its server likes: the picture shows a plain area in its place, on both sides, so its position and size still count. What it
 * shows is judged by its address: → [{ src, aside? }] in document order, the record's `embeds` (check-once compares the two sides).
 * aside: a badge at the edge, not content: fixed to the window and mostly outside it, or hidden and no higher than a badge (a spam
 * check). It is left out of the picture, with the box around it.
 */
export async function coverEmbeds(page) {
  return page.evaluate(() => [...document.querySelectorAll('iframe')].flatMap((el) => {
    let f = el; while (f && getComputedStyle(f).position !== 'fixed') f = f.parentElement;
    const isAside = (b) => {
      if (!f) return false;
      const w = Math.max(0, Math.min(b.right, innerWidth) - Math.max(b.left, 0)); const h = Math.max(0, Math.min(b.bottom, innerHeight) - Math.max(b.top, 0)); const hidden = !el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      return hidden ? b.height <= 100 : w * h < (b.width * b.height) / 2;
    };
    const src = el.getAttribute('src') || el.dataset.src || ''; const b = el.getBoundingClientRect(); let url;
    try { url = new URL(src, location.href); } catch { return []; }
    if (!src || !/^https?:$/.test(url.protocol) || url.origin === location.origin || b.width < 50 || b.height < 50) return [];
    const aside = isAside(b); const keep = (n) => (window.__sdEmbeds ||= []).push([n, n.getAttribute('src'), n.getAttribute('style')]);
    if (aside) { const box = f.innerText.trim() ? el : f; keep(box); box.style.setProperty('visibility', 'hidden', 'important'); if (box !== el) { keep(el); el.style.setProperty('visibility', 'hidden', 'important'); } return [{ src: url.href, aside }]; }
    keep(el);
    el.style.setProperty('background', '#8a7f96', 'important'); el.src = 'about:blank';
    return [{ src: url.href }];
  }));
}
/**
 * Many pages play a film while it is in view and stop it when it leaves: a scroll that passes faster than it starts would call it
 * one that does not play. So the reader stops where a film without controls has not played yet, until the page
 * asked it to, STAY_MS at most and once for all films of that screen. One that was not asked by then does not play by itself.
 * Muted or not says nothing of a film that a script starts: many players try with sound first and mute it only where the browser refuses.
 * It refuses until the visitor has clicked, and every call of ours into the page counts as a click. Nobody clicks a film here: what plays was
 * started by the page. One with the attribute autoplay and sound is another matter: it stands still for a visitor, whatever it does here.
 */
const STAY_MS = 1500;
export async function meetFilms(page) {
  const from = await page.evaluate(() => window.scrollY); let stops = 0;
  while (await page.evaluate((stay) => new Promise((done) => {
    const met = (window.__sdMet ||= new Set()); const plays = (window.__sdPlays ||= []); const add = (list) => { for (const v of list) if (!plays.includes(v) && (!v.paused || v.played.length > 0)) plays.push(v); };
    add(document.querySelectorAll('video')); // also those of this screen: they stop when it moves on
    const waits = () => [...document.querySelectorAll('video')].filter((v) => { const b = v.getBoundingClientRect(); return !met.has(v) && !v.controls && !v.autoplay && !plays.includes(v) && (v.currentSrc || v.src || v.querySelector('source')) && b.width >= 50 && b.height >= 50 && v.checkVisibility({ opacityProperty: true, visibilityProperty: true }); });
    const first = waits()[0]; if (!first) { done(false); return; }
    met.add(first); const b = first.getBoundingClientRect(); window.scrollTo({ top: window.scrollY + b.top - Math.max(0, (innerHeight - b.height) / 2), behavior: 'instant' }); const end = performance.now() + stay;
    const here = [first, ...waits().filter((v) => { const r = v.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })];
    const look = () => { add(here); if (performance.now() < end && !here.every((v) => plays.includes(v))) requestAnimationFrame(look); else { here.forEach((v) => met.add(v)); done(true); } }; requestAnimationFrame(look);
  }), STAY_MS)) stops += 1;
  if (stops) await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), from); return stops;
}
/**
 * A film that plays by itself (no controls; the page started it, or it has autoplay and is muted) shows another moment in every picture, and rewinding fails on a slow host. The
 * picture shows a plain area in its place, on both sides: what lies on it and around it is still compared. The film itself is
 * compared by this record (check-once filmProblems): → [{ src, seconds, size: [w, h], bytes, area, frame }] in document order;
 * area = what is visible of its box, frame = where its whole picture lies (object-fit, object-position), both [x, y, w, h] px in the
 * page. seconds, size, bytes and frame are null when unknown. Playing is what the page asked for, not what the load allowed: call
 * markFilms before anything stops the films. object-position moves the film out of its own box: no layout and no layer changes.
 */
export const markFilms = (page) => page.evaluate(() => { window.__sdFilms = [...document.querySelectorAll('video')].filter((v) => !v.controls && (v.autoplay ? v.muted || v.defaultMuted : !v.paused || v.played.length > 0 || (window.__sdPlays || []).includes(v)) && (v.currentSrc || v.src || v.querySelector('source'))); });
/** A film of these whose address answered with something else, or with nothing that can be played, is asked for once more, a second later. What follows waits for it (its first frame), 8 s at most. → how many. */
export async function askFilms(page) {
  const failed = (again) => page.evaluate((load) => { // not one without an address: its page gives it one later
    const l = (window.__sdFilms || []).filter((v) => (v.error || v.networkState === 3) && (v.getAttribute('src') || v.querySelector('source')?.getAttribute('src'))); if (load) l.forEach((v) => v.load()); return l.length;
  }, again); if (!await failed(false)) return 0; await new Promise((r) => { setTimeout(r, 1000); }); return failed(true);
}
export async function coverFilms(page, bytes = new Map()) {
  const films = await page.evaluate(() => (window.__sdFilms || []).flatMap((v) => {
    const b = v.getBoundingClientRect(); const cs = getComputedStyle(v); if (!v.isConnected || cs.visibility === 'hidden' || !b.width || !b.height) return [];
    for (let n = v; n; n = n.parentElement) if (Number(getComputedStyle(n).opacity) === 0) return [];
    let { left, top, right, bottom } = b; let pos = cs.position;
    for (let a = v.parentElement; a && a !== document.body && a !== document.documentElement && pos !== 'fixed'; a = a.parentElement) {
      const c = getComputedStyle(a); if (c.display === 'contents' || (pos === 'absolute' && c.position === 'static' && c.transform === 'none')) continue; // without a box it cuts nothing
      if (c.overflowX !== 'visible' || c.overflowY !== 'visible') { const o = a.getBoundingClientRect(); left = Math.max(left, o.left); right = Math.min(right, o.right); top = Math.max(top, o.top); bottom = Math.min(bottom, o.bottom); }
      pos = c.position;
    }
    left = Math.max(left, 0); right = Math.min(right, document.documentElement.clientWidth); if (right - left < 50 || bottom - top < 50) return [];
    const px = (k) => parseFloat(cs[k]) || 0; const round = (l) => l.map((n) => Math.round(n)); const X = b.left + px('borderLeftWidth') + px('paddingLeft'); const Y = b.top + px('borderTopWidth') + px('paddingTop');
    const W = b.right - px('borderRightWidth') - px('paddingRight') - X; const H = b.bottom - px('borderBottomWidth') - px('paddingBottom') - Y; const [vw, vh] = [v.videoWidth, v.videoHeight]; let frame = null;
    if (vw && vh) {
      const inside = Math.min(W / vw, H / vh); const k = { contain: inside, cover: Math.max(W / vw, H / vh), none: 1, 'scale-down': Math.min(1, inside) }[cs.objectFit]; const [w, h] = k ? [vw * k, vh * k] : [W, H];
      const at = (t, room) => { const m = /^(-?[\d.]+)(%|px)$/.exec(t || ''); return m ? (m[2] === '%' ? (room * m[1]) / 100 : Number(m[1])) : room / 2; }; const [ox, oy] = cs.objectPosition.split(' ');
      frame = round([X + at(ox, W - w), Y + at(oy, H - h) + window.scrollY, w, h]);
    }
    window.__sdFilmStyles = [...(window.__sdFilmStyles || []), [v, v.getAttribute('style')]];
    for (const [n, t] of [['object-fit', 'none'], ['object-position', '-99999px 0'], ['background', '#8a7f96']]) v.style.setProperty(n, t, 'important');
    return [{ src: v.currentSrc || v.src || v.querySelector('source').src, seconds: Number.isFinite(v.duration) ? Math.round(v.duration * 100) / 100 : null, size: vw && vh ? [vw, vh] : null, area: round([left, top + window.scrollY, right - left, bottom - top]), frame }];
  }));
  return films.map((f) => ({ ...f, bytes: bytes.get(f.src) ?? null }));
}
/** Notes the whole length in bytes of every film the page asks for, under the address the page wrote. An answer of another type is no film: an error page has a length too. */
export function filmBytes(page) {
  const bytes = new Map(); page.on('response', (r) => {
    let q = r.request(); if (q.resourceType() !== 'media' || r.status() >= 300) return; const h = r.headers(); if (h['content-type'] && !/^(video|audio)\/|octet-stream|mpegurl|\/mp4/i.test(h['content-type'])) return; const n = Number((/\/(\d+)$/.exec(h['content-range'] || '') || [])[1] || (r.status() === 200 && !h['content-encoding'] ? h['content-length'] : 0));
    if (n) for (; q; q = q.redirectedFrom()) bytes.set(q.url(), n);
  });
  return bytes;
}
/** The attributes as the page wrote them, for the snapshot that is read after the picture. */
const uncoverEmbeds = (page) => page.evaluate(() => { for (const [el, src, style] of window.__sdEmbeds || []) for (const [k, v] of [['src', src], ['style', style]]) if (v == null) el.removeAttribute(k); else if (el.getAttribute(k) !== v) el.setAttribute(k, v); delete window.__sdEmbeds; for (const [v, style] of window.__sdFilmStyles || []) if (style == null) v.removeAttribute('style'); else v.setAttribute('style', style); delete window.__sdFilmStyles; });

/**
 * The dead faces of a capture. `faces` = every FontFace of document.fonts after document.fonts.ready, as
 * { family, weight, style, status }. A face is dead when its status is 'error' and no face with the same key (faceKey:
 * family + weight + style) has status 'loaded' — a file that failed to fetch, or a local() source naming a font this
 * browser does not have (a FontFace does not say which; the family is what the fix needs). A failed declaration beside
 * a loaded twin is not dead (the text in that weight and style renders in the family); an 'unloaded' face was never
 * needed by any text and is not dead either. → the dead faces' families: unquoted, unique, sorted (fontFamilies).
 */
export function deadFaceKeys(faces) {
  const list = Array.isArray(faces) ? faces.filter((f) => f && typeof f === 'object') : [];
  const loaded = new Set(list.filter((f) => f.status === 'loaded').map(faceKey));
  return [...new Set(list.filter((f) => f.status === 'error' && !loaded.has(faceKey(f))).map(faceKey))].sort();
}
export function deadFontFaces(faces) {
  const list = Array.isArray(faces) ? faces.filter((f) => f && typeof f === 'object') : [];
  const loaded = new Set(list.filter((f) => f.status === 'loaded').map(faceKey));
  return fontFamilies(list.filter((f) => f.status === 'error' && !loaded.has(faceKey(f))).map((f) => f.family));
}

/**
 * The font check's outcome for the capture record: a face list → { fontsFailed } (checked; [] = every declared face
 * loaded, else the dead faces); an evaluate error, or no list → { fontsFailed: null, fontCheck: 'failed: <first line>' }
 * — a check that could not run is recorded as not checked, never as [].
 */
export function fontCheckOutcome(faces, error) {
  if (error == null && Array.isArray(faces)) return { fontsFailed: deadFontFaces(faces), deadFaces: deadFaceKeys(faces) };
  const why = error != null ? String((error && error.message) || error).split('\n')[0] : 'no face list returned';
  return { fontsFailed: null, fontCheck: `failed: ${why}` };
}

/**
 * The stderr lines for a font check's outcome (fontCheckOutcome): one WARNING naming the dead faces, or one saying the
 * check could not run (the record says fontsFailed: null); none when every declared face loaded.
 */
export function fontCheckLines({ fontsFailed, fontCheck } = {}) {
  if (!Array.isArray(fontsFailed)) return [`stitch-shot WARNING: font-load check failed (${String(fontCheck || 'failed: unknown').replace(/^failed: /, '')}) — the record says fontsFailed: null (not checked): no face is known to have loaded`];
  if (!fontsFailed.length) return [];
  return [`stitch-shot WARNING: FONT LOAD FAILED for declared face(s) ${fontsFailed.join(', ')} — this capture renders fallback type for them (silent false measurement, F-B2 class): the file failed to fetch, or a local() source names a font this browser does not have (recreation-procedure.md § Fonts policy). Verify the face loads in a real browser: instrument-induced → fix the capture before gating; genuinely broken on the live site → log as capture-state.`];
}

// Dismiss both overlay classes (consent + timed marketing modals) via
// live-session, log what was closed, and note that the mouse is parked by
// dismissOverlays itself (bottom-left — rule 10).
const SWEEP_MS = 6000; const CONSENT_MS = 1500; // what acceptConsent waits after the answer
/** Two frames: what a scroll sets off is laid out. */
const frames = (page) => page.evaluate(() => new Promise((ok) => { requestAnimationFrame(() => requestAnimationFrame(ok)); })).catch(() => {});
/** The words of the notes that were closed on the live page (baseline.json closedNotes); null for a record from before they were written down: then ours are closed by their class, as there. */
export const closedNotesIn = (file) => { try { const n = JSON.parse(readFileSync(file, 'utf8')).closedNotes; return Array.isArray(n) ? n : null; } catch { return null; } };
/** When what dismissOverlays closed had come: → [{ what, after, at }], seconds since the page was loaded. It was not there yet at `after`, the look before, and was found at `at`. Pure. */
export function cameWhen({ looks = [], seen = [] }, loaded, looked = null) {
  const s = (ms) => Math.max(0, Math.round((ms - loaded) / 100) / 10);
  // a note is looked for in every look but the first, which is the start of the call; the rest only there. looked = the looks of the call before
  return seen.map(({ what, at }) => { const note = what === 'note'; const own = note ? looks.slice(1).filter((t) => t <= at) : []; const before = own.length > 1 ? own[own.length - 2] : looked && looked[note ? looked.length - 1 : 0]; return { what, after: before ? s(before) : 0, at: s(at) }; });
}
/** Does the page have the timed pop-ups of a live one? A page served here does not, unless it is a saved live page (--as-live). */
const livePage = (url, opts) => opts.asLive || isLiveHttpUrl(url);
async function dismissAndLog(page, url, opts, settled = false) {
  const extra = overlayExtras(opts);
  // late-modal poll window only on live targets — the served prototype's
  // overlays are not timed third-party scripts, they render immediately.
  // --still: a timed pop-up of our own page is a timer it announced; one that was closed on the live page and is not there yet is waited for, once, after the settle
  const left = opts.notes && opts.notes.filter((n) => !(opts.closed || []).includes(n));
  // at the bottom of the page a header that leaves on the way down has hidden its note: it is looked for at the top, where the picture shows it
  const y = settled && left && left.length ? await page.evaluate(() => { const at = window.scrollY; window.scrollTo({ top: 0, behavior: 'instant' }); return at; }) : 0; if (y) { await frames(page); await page.waitForTimeout(150); }
  const d = await dismissOverlays(page, { ...(opts.rest ? { settleMs: 0 } : {}), extra, notes: left, lateWindowMs: left ? (settled && left.length ? liveSession.NOTE_MS : 0) : livePage(url, opts) && !opts.still && !opts.whenStill ? SWEEP_MS : 0 });
  if (opts.rest && d.consent) await opts.rest(); // --still: what the answer sets off, until the page is still, and at most as long as on a live page
  if (y) { await page.evaluate((at) => window.scrollTo({ top: at, behavior: 'instant' }), y); await frames(page); }
  opts.closed = [...new Set([...(opts.closed || []), ...d.notes])]; opts.popups = [...(opts.popups || []), ...d.popups]; opts.unclosed = d.stuck; for (const n of d.stuck) console.error(`stitch-shot: the note "${n.slice(0, 60)}" stays open, its control to close it did nothing`);
  opts.came = [...(opts.came || []), ...cameWhen(d, opts.loadedAt, opts.looked)]; opts.looked = d.looks;
  if (d.consent) console.log(`consent dismissed via ${d.consent}`);
  for (const sel of d.extra) console.log(`overlay dismissed via extra selector ${sel}`);
  for (const sel of d.marketing) console.log(`marketing modal dismissed via ${sel}`);
  return d;
}

// ── The live page when it is still (--when-still) ──────────────────────────────────────────────
/**
 * How long nothing may have happened: as long as a timer the hold stops at the least. What repeats more slowly stands still in the picture anyway, and what
 * repeats faster is seen in this time. What happens once has announced itself, as a timer or a request, and is waited for by name.
 */
export const CALM_MS = HOLD_MIN_DEFAULT;
/** No picture before this, counted from the load: pop-ups come 5 to 9 s after it (live-session dismissOverlays), and not all of them by a timer one can see. */
export const FIRST_PICTURE_MS = 9000;
/** Runs IN THE PAGE: its height, and of every element that shows its box, picture, colours and own words, as one number. What an endless animation moves is left out: the freeze stops it. */
export function boxesInPage() {
  let h = 5381; const add = (s) => { for (let i = 0; i < s.length; i += 1) h = ((h * 33) ^ s.charCodeAt(i)) | 0; }; const roots = [document, ...((window.__sdStill || {}).roots || [])];
  const endless = new Set(roots.flatMap((r) => r.getAnimations()).filter((a) => a.playState === 'running' && !Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.effect.target));
  const walk = (root, free) => {
    for (const e of root.children) {
      if (/^(script|style|link|meta|title|noscript|template)$/i.test(e.localName)) continue; const cs = getComputedStyle(e); if (cs.display === 'none') continue; const f = free || endless.has(e);
      if (!f) { const b = e.getBoundingClientRect(); add(`${Math.round(b.x + scrollX)} ${Math.round(b.y + scrollY)} ${Math.round(b.width)} ${Math.round(b.height)} ${cs.visibility} ${Math.round(cs.opacity * 20)} ${cs.color} ${cs.backgroundColor}`); }
      add(`${cs.backgroundImage} ${e.localName === 'img' ? `${e.currentSrc} ${e.complete} ${e.naturalWidth}` : e.localName === 'video' ? e.poster : ''} ${e.localName === 'svg' ? e.childElementCount : ''}`);
      for (const n of e.childNodes) if (n.nodeType === 3 && n.data.trim()) add(n.data);
      walk(e.shadowRoot || e, f);
    }
  };
  add(String(document.documentElement.scrollHeight)); if (document.body) walk(document.body, false); return h;
}
/** Runs IN THE PAGE: what it is still to do by itself in the next `left` ms, or null: no moment of ours, for the page can have another clock (--clock). `quiet` = for how long nothing happened: a chain of short timers counts until that is 3 s. */
export function busyInPage({ left, quiet, chainMs = 3000 }) {
  const st = window.__sdStill; if (!st) return 'not watched'; if (document.readyState !== 'complete') return 'loading';
  const next = [...st.timers].filter(([id]) => st.due.get(id) - Date.now() <= left).map(([, ms]) => ms); if (next.length) return `a timer of ${Math.max(...next)} ms is to fire`;
  if (st.again.size && quiet < chainMs) return 'a chain of short timers'; if (document.fonts.status !== 'loaded') return 'a font is loading';
  return [document, ...st.roots].flatMap((r) => r.getAnimations()).some((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime)) ? 'something moves' : null;
}
/**
 * Wait until the live page is still, from `first` on and until `last` at the latest (moments; `last` moves on by the time `look` takes, for a pop-up is
 * closed in its own time). `look` closes what came up, from `lookFrom` on, and says whether it did.
 * `enough` = a pop-up was closed: then the wait is over, still or not.
 * → { by: 'still' | 'latest' | 'closed', at, since (the last change), why (what it waited for last), held (each such thing, until when), spent (ms in `look`) }
 */
export async function untilCalm(page, net, { lookFrom, first, last, look, enough = () => false, everyMs = 250, calm = CALM_MS }) {
  let is = null; let since = Date.now(); let why = null; let spent = 0; const held = {};
  for (;;) {
    const looked = Date.now() >= lookFrom; if (looked) { const from = Date.now(); if (await look()) is = null; spent += Date.now() - from; if (enough()) return { by: 'closed', at: Date.now(), since: Date.now(), why, held, spent }; }
    const now = await page.evaluate(boxesInPage).catch(() => null); if (now === null || now !== is) { is = now; since = Date.now(); }
    const quiet = Math.min(Date.now() - since, net.since());
    const busy = net.open() ? `a request is open (${net.oldest()})` : await page.evaluate(busyInPage, { left: last + spent - Date.now(), quiet }).catch(() => 'it navigates') || (quiet < calm ? (net.since() < Date.now() - since ? 'a request just ended' : 'it changed a moment ago') : null);
    const at = Date.now(); if (busy) { why = busy; held[busy] = at; }
    if (!busy && looked && at >= first) return { by: 'still', at, since, why, held, spent };
    if (at >= last + spent) return { by: 'latest', at, since, why, held, spent };
    await page.waitForTimeout(Math.max(20, Math.min(everyMs, (busy ? last + spent : first) - at)));
  }
}
/** One wait for the record, in seconds since the load: what ended it and when, when the page changed last, until when each thing kept it waiting, and the reports that were still open. Pure. */
export const waitRecord = (wait, loaded, { by, at, since, why, held, passed }, latest) => { const s = (ms) => Math.max(0, Math.round((ms - loaded) / 100) / 10); return { wait, at: s(at), by, ...(by === 'latest' ? { why } : {}), latest: s(latest), changed: s(since), ...(passed && passed.length ? { passed } : {}), held: Object.fromEntries(Object.entries(held).map(([k, t]) => [k, s(t)])) }; };

/** The longest timer --when-still knows of: more than the picture without it would ever wait. */
const LONGEST_MS = 60000;
/** So many full looks for pop-ups while it waits: on a page where something comes and goes without end they would take all the time. */
const LOOKS = 12;
/** The two long waits of a live capture with --when-still, and the look for pop-ups between them. The latest ends are those of the fixed pauses: `wait` and a sweep window, then 3 s and another. */
function calmly(page, opts, net, loaded, url) {
  const late = livePage(url, opts) && !opts.noDismiss; const sweep = late ? SWEEP_MS : 0; let tried = null; let tries = 0; let skipped = 0; let spent = 0; let closed = false; let gone = loaded + opts.wait + sweep; opts.waits = []; // gone: when the scroll begins with the fixed pauses
  const look = async (full = false) => { // the full look, which presses what it finds, only when something came: and once in any case, for it moves the mouse, which some pages wait for
    if (opts.noDismiss) return false; const at = Date.now(); const now = await liveSession.overlaysShowing(page, overlayExtras(opts));
    if (!full && tried !== null && (!now || now === tried || tries >= LOOKS)) { if (now && now !== tried) skipped += 1; tried = now; opts.looked = [at, at]; return false; }
    tries += 1; const d = await dismissAndLog(page, url, opts); tried = await liveSession.overlaysShowing(page, overlayExtras(opts)); if (d.seen.some((x) => x.what === 'note')) closed = true; return d.seen.length > 0;
  };
  const until = async (name, how) => { const r = await untilCalm(page, net, { ...how, first: Math.min(how.first, how.last), look: () => look() }); spent += r.spent; opts.waits.push({ ...waitRecord(name, loaded, { ...r, passed: net.passed() }, how.last + r.spent), looks: tries, ...(skipped ? { skipped } : {}) }); return r; };
  return {
    look: () => look(),
    // once a pop-up was closed the fixed pauses wait for no other: nor does this, so that no page takes longer than with them. A second one is closed during
    // the scroll, or by the looks after it
    beforeScroll: async () => { const r = await until('before the scroll', { lookFrom: loaded + opts.wait, first: loaded + opts.wait, last: gone, enough: () => closed }); if (r.by === 'closed') gone = r.at - spent; },
    // the last look before the picture is always the full one: the cheap one does not see a pop-up that took the place of another. What it
    // closed may have kept the page from scrolling: it is passed once more, and waited out again
    afterScroll: async (scrollMs, through) => {
      for (let n = 0; n < 4; n += 1) {
        await until(n ? 'after a pop-up at the last look' : 'after the scroll', { lookFrom: 0, first: late ? loaded + FIRST_PICTURE_MS : 0, last: gone + spent + scrollMs + 3000 + sweep });
        const from = Date.now(); const came = await look(true); if (came) await through(); spent += Date.now() - from; if (!came) return;
      }
    },
  };
}

// The page's scroll size (live-session pageSizeInPage); a layout overflow throws LayoutOverflowError (exit 1, no PNG and
// no capture.json): a defect on the page itself, so a retry cannot help — record it, never stitch it.
export class LayoutOverflowError extends Error { constructor(msg) { super(msg); this.name = 'LayoutOverflowError'; } }
export function checkPageSize(size, width = 1440, vh = 900) {
  const overflow = layoutOverflow(size);
  if (overflow) throw new LayoutOverflowError(`${overflow}. Not captured: stitching it would take ${Math.ceil(size.h / vh)} chunks and a ${Math.round((width * size.h * 4) / 1e9)} GB buffer. Record the page as gate-blocked, and the intended layout in stardust/replica/inconsistency-register.md — the replica does not copy the overflow.`);
  return size;
}
const refuseLayoutOverflow = async (page, opts) => checkPageSize(await page.evaluate(pageSizeInPage), opts.width, opts.vh);

// Fixed / sticky layers, captured once. A layer is { kind: 'fixed' | 'sticky' | other, top0, backdrop } (top0 = the
// document top it has in its own place, measured as position: static — the sticky offset dropped, nothing else moves). Chunk 1 shows every
// layer; from chunk 2 a fixed layer is hidden, a sticky one while it is stuck (displaced from top0), so a sticky element
// still in its own place mid-page stays in the capture. A backdrop is never hidden; a layer a scroll class took back
// into the flow (neither fixed nor sticky now) shows. Runs in the page too (layerPassScript) — this is the rule there.
export const layerAction = (layer, chunkIndex, docTopNow) => {
  if (chunkIndex === 0 || layer.backdrop) return 'show';
  if (layer.kind === 'fixed') return 'hide';
  if (layer.kind === 'sticky') return Math.abs(docTopNow - layer.top0) > 1 ? 'hide' : 'show';
  return 'show';
};
// A layer that is the page's backdrop, not chrome: a negative z-index, or ≥ 90 % of the viewport covered (a
// `position: fixed; inset: 0` background or video) — hiding it would show the body background from chunk 2 on.
export const isBackdrop = (layer, vw, vh) => {
  if (layer.z < 0) return true;
  const w = Math.max(0, Math.min(layer.x + layer.w, vw) - Math.max(layer.x, 0));
  const h = Math.max(0, Math.min(layer.y + layer.h, vh) - Math.max(layer.y, 0));
  return w * h >= 0.9 * vw * vh;
};
// Runs IN THE PAGE, once per chunk after its scroll (layerPassScript serializes it with layerAction and isBackdrop, so
// the rule the tests check is the rule that runs): tags the outermost fixed / sticky elements not tagged yet — at chunk
// 1 every one at scroll 0; later a header a scroll class made fixed, a widget injected since — then applies the rule
// to every tagged layer: opacity 0 (layout never moves), the page's own inline opacity and its priority kept aside and
// restored. Tagging is idempotent (data-sd-layer). A stuck sticky element whose own place reaches into this piece — a
// card that crosses the edge between two pieces — is drawn at its own place instead (data-sd-own-place, FREEZE_CSS):
// hidden, the rest of it was a white box. → the layers tagged in this pass.
function layerPass(chunkIndex, action, backdropOf) {
  const vw = window.innerWidth; const vh = window.innerHeight;
  const docTop = (el) => Math.round(el.getBoundingClientRect().top + window.scrollY);
  const inFlowTop = (el) => {
    const s = el.style; const v = s.getPropertyValue('position'); const p = s.getPropertyPriority('position');
    s.setProperty('position', 'static', 'important'); const t = docTop(el);
    if (v) s.setProperty('position', v, p); else s.removeProperty('position');
    return t;
  };
  const tagged = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.hasAttribute('data-sd-layer')) continue;
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    if (el.parentElement && el.parentElement.closest('[data-sd-layer]')) continue; // the outermost layer only
    const r = el.getBoundingClientRect();
    const l = { kind: cs.position, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), z: parseInt(cs.zIndex, 10), visible: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && cs.visibility !== 'hidden', text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160), name: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}` };
    l.backdrop = backdropOf(l, vw, vh);
    el.setAttribute('data-sd-layer', l.backdrop ? 'backdrop' : '');
    tagged.push(l);
  }
  // A backdrop is also judged on this chunk's geometry, not only where the layer was tagged: a pinned scroll stage
  // (a sticky / fixed full-viewport canvas or video that the page scrubs as you scroll) is tagged at scroll 0 while it
  // is still parked below the fold, a sliver on screen — and once stuck it IS the viewport. Hidden as chrome, the
  // capture showed the stage empty, and a build that never drew it matched (a car-maker replica run, 2026-12-11).
  const backdropNow = (el, cs) => {
    const r = el.getBoundingClientRect();
    return backdropOf({ x: r.left, y: r.top, w: r.width, h: r.height, z: parseInt(cs.zIndex, 10) }, vw, vh);
  };
  for (const el of document.querySelectorAll('[data-sd-layer]')) {
    el.removeAttribute('data-sd-own-place'); // judged as the page has it
    const cs = getComputedStyle(el);
    const kind = cs.position;
    const sticky = kind === 'sticky';
    const backdrop = el.getAttribute('data-sd-layer') === 'backdrop' || backdropNow(el, cs);
    const top0 = sticky ? inFlowTop(el) : null;
    const stuck = action({ kind, top0, backdrop }, chunkIndex, sticky ? docTop(el) : null) === 'hide';
    const own = stuck && sticky && top0 < window.scrollY + vh && top0 + el.getBoundingClientRect().height > window.scrollY + 1;
    if (own) el.setAttribute('data-sd-own-place', '');
    const hide = stuck && !own;
    const hidden = el.hasAttribute('data-sd-opacity');
    if (hide && !hidden) {
      el.setAttribute('data-sd-opacity', el.style.getPropertyValue('opacity')); el.setAttribute('data-sd-opacity-priority', el.style.getPropertyPriority('opacity'));
      el.style.setProperty('opacity', '0', 'important');
    }
    if (!hide && hidden) {
      const o = el.getAttribute('data-sd-opacity'); const p = el.getAttribute('data-sd-opacity-priority') || '';
      el.removeAttribute('data-sd-opacity'); el.removeAttribute('data-sd-opacity-priority');
      if (o) el.style.setProperty('opacity', o, p); else el.style.removeProperty('opacity');
    }
  }
  return tagged;
}
// The expression page.evaluate runs for chunk `chunkIndex`: layerPass with the exported rule passed in as source (a
// string, so the page's CSP never sees an eval).
export const layerPassScript = (chunkIndex) => `(${layerPass})(${Number(chunkIndex)}, ${layerAction}, ${isBackdrop})`;
// A fixed layer still on screen after the dismissal sweeps, sized like an overlay (≥ 5 % of the viewport; below the top
// bar, or a full-viewport one) and reading like consent / sign-up copy: an overlay no candidate closed (pass --consent
// / --dismiss). A full-viewport one is a backdrop, kept in every chunk — the WARNING matters most there.
const OVERLAY_TEXT = /cookie|consent|privacy|gdpr|newsletter|subscribe|sign up|sign-up/i;
export function overlaySuspects(layers, vw, vh) {
  return layers.filter((l) => l.kind === 'fixed' && l.visible && l.w * l.h >= 0.05 * vw * vh && (l.y > 0.1 * vh || l.backdrop) && OVERLAY_TEXT.test(l.text || ''));
}
// <out.png> → the record beside it (live.png → live.capture.json).
export const sidecarOf = (out) => `${out.replace(/\.png$/i, '')}.capture.json`;

// gotoLive reads the entry for a 2xx denial page; this reads the page once more after the dismissal sweep(s) — a
// denial page a script renders after domcontentloaded. A marker → BotChallengeError (exit 3), with the entry's
// status. Returns capture.json's denialCheck: 'ok' (read, no marker) | 'skipped: <reason>' (the probe failed twice)
// — a skip is one stderr line AND on the record, never a silent pass.
export async function recheckDenial(session, page, url, status, { captureStyle = null } = {}) {
  if (captureStyle && session.DENIAL_CAPTURE_STYLE_OPTION !== 1) {
    throw new Error('stitch-shot: live-session.mjs cannot check denial pages safely with --hide; copy the updated stardust skill scripts alongside');
  }
  const { marker, skipped, captcha } = await session.pageDenial(page, captureStyle ? { captureStyle } : undefined);
  if (skipped) console.error(`stitch-shot: denial-page check skipped (${skipped})`);
  if (marker) throw session.botChallengeError(url, `HTTP ${status} ${marker}`, { denial: true, captcha });
  return skipped ? `skipped: ${skipped}` : 'ok';
}

// exit 3 = bot challenge on the live side (an edge interstitial or a 2xx denial page). exit 8 = the source changed
// (live-session isSourceChange). A gate runner tells both apart from a broken capture (exit 1).
export const exitCodeFor = (e) => (e && e.name === 'BotChallengeError' ? 3 : isSourceChange(e) ? SOURCE_CHANGED_EXIT : 1);
// The page a navigation must land on: --expect-url, else the URL itself on the live side (never localhost, never --build).
export const expectUrlFor = (url, opts) => (opts.build ? null : opts.expectUrl || (isLiveHttpUrl(url) ? url : null));

// --snapshot: the snapshot library sits in the diff skill's scripts dir (either layout); chrome-parity's measurement
// beside this file. Loaded only when a snapshot is asked for. The fixed layers the chunk loop made transparent are
// shown again first (the chunk-0 pass at scroll 0), so the probes measure the page a visitor sees.
const SNAPSHOT_LIB = ['../../diff/scripts/live-snapshot-capture.mjs', '../diff/live-snapshot-capture.mjs'].map((p) => new URL(p, import.meta.url));
async function takeSnapshot(page, url, opts, { html, status, tier, alive }) {
  const lib = SNAPSHOT_LIB.find((u) => existsSync(u));
  if (!lib) throw new Error(`--snapshot: live-snapshot-capture.mjs not found (looked in ../../diff/scripts/ and ../diff/) — copy the diff skill's scripts dir alongside this one (replica SKILL.md § Setup)`);
  const { captureSnapshot, writeSnapshot } = await import(lib.href);
  const { measureChrome, PROBE_VERSION } = await import(new URL('./chrome-parity.mjs', import.meta.url).href);
  const { specFor } = await import(new URL('live-snapshot.mjs', lib).href);
  const snap = await captureSnapshot(page, {
    url, width: opts.width, vh: opts.vh, html, status, tier, alive,
    flags: { consent: opts.consent, dismiss: opts.dismiss.length ? opts.dismiss.join(',') : null, noDismiss: opts.noDismiss, locale: opts.locale, holdTimers: opts.holdTimers },
    spec: opts.snapshotSpec || specFor({}),
    measureChrome: (p, regions, said) => measureChrome(p, regions, true, said), chromeProbe: PROBE_VERSION,
    beforeMeasure: async (p) => { await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); await p.evaluate(layerPassScript(0)); },
  });
  mkdirSync(dirname(opts.snapshot), { recursive: true });
  writeSnapshot(opts.snapshot, snap);
  return snap;
}

/** Undo what the picture needed, so that the page answers a visitor again: the freeze, the hidden layers, the covered and stopped films. */
export async function thaw(page) {
  await uncoverEmbeds(page); await page.evaluate(layerPassScript(0));
  await page.evaluate((css) => {
    if (document.__sdFreeze) for (const r of [document, ...(document.__sdRoots || [])]) r.adoptedStyleSheets = r.adoptedStyleSheets.filter((s) => s !== document.__sdFreeze);
    for (const s of document.querySelectorAll('style')) if (s.textContent === css) s.remove();
    for (const v of document.querySelectorAll('video')) { delete v.play; if ((window.__sdFilms || []).includes(v)) { v.autoplay = true; v.play().catch(() => {}); } }
    for (const a of window.__sdHeld || []) a.play(); window.__sdHeld = [];
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, FREEZE_CSS);
}
/** The record says that its chains were tried and which turn: none, `turns: []`. With `loops`, that its intervals and animations were tried too, and what the page's own code threw. */
const noteTurns = (file, turns = [], loops = null) => { const r = JSON.parse(readFileSync(file, 'utf8')); r.timers.turns = turns; if (loops) { r.timers.loops = loops.tried; if (loops.errors) r.timers.errors = loops.errors; } writeJsonAtomic(file, r); };
/** What turns by an interval or a script animation, on a live page: after everything else, its actions too, since the page stands on its second slide then. */
async function loopsByHand(page, alive, note, known) {
  const count = () => page.evaluate(() => { const s = window.__sdTimerHold; return s ? { tried: s.loops.length, errors: s.errors } : { tried: 0 }; }).catch(() => ({ tried: 0 })); if (!(await count()).tried) return;
  const found = await turnsByHand(page, alive, true); for (const t of found) console.log(`it turns by itself, by ${t.by === 'interval' ? 'an interval' : 'a script animation'}: ${t.at} at y ${t.y}, every ${t.every / 1000} s${t.small ? ', a small part' : ''}`);
  note([...known, ...found], await count());
}
/** What the pointer and the focus change (pointer-focus.mjs), into the record of the picture, at one width. The page hears nothing of it, the actions come after it. Never throws. */
async function notePointer(page, opts, record) {
  try {
    const { readStates, STATES_WIDTH } = await import(new URL('./pointer-focus.mjs', import.meta.url).href); if (opts.width !== STATES_WIDTH) return;
    const states = await readStates(page); writeJsonAtomic(record, { ...JSON.parse(readFileSync(record, 'utf8')), states }); console.log(`pointer and focus: ${states.read} of ${states.seen} controls read in ${(states.ms / 1000).toFixed(1)} s`);
  } catch (e) { console.error(`stitch-shot: pointer and focus not read: ${firstLine(e)}`); }
}
/** --actions: after everything else is written, on the same page. Never throws: the reference stands without it. */
async function takeActions(page, opts, alive) {
  const live = () => { const stop = !opts.build && isLiveHttpUrl(page.url()) && liveSession.liveStopped(page.url()); if (stop?.final) throw new Error(liveSession.stoppedLine(stop)); };
  try {
    live(); const { recordActions, startMoved, waysTo } = await import(new URL('./actions-use.mjs', import.meta.url).href); await thaw(page); const start = await startMoved(page).catch(() => []);
    const file = (key) => join(opts.menus, `${opts.width}-${key}.json`);
    const earlier = (key) => { try { const { page: name } = JSON.parse(readFileSync(file(key), 'utf8')); return name === opts.page ? null : name; } catch { return null; } };
    const known = () => { try { return JSON.parse(readFileSync(join(opts.menus, 'leavers.json'), 'utf8')).leavers; } catch { return []; } };
    const r = await recordActions(page, opts.actions, { width: opts.width, few: 2, alive, ...(opts.build || opts.noDismiss ? {} : { overlay: liveSession.servicePopupShown }), ...(opts.missing ? ((had) => ({ missing: waysTo(had), had }))(JSON.parse(readFileSync(opts.missing, 'utf8')).controls) : {}), leavers: opts.menus ? known() : [], more: () => (start.length ? { start } : {}), ...(opts.menus ? { earlier } : {}) }); live();
    const learnt = opts.menus ? (r.leavers || []).filter((x) => !known().some((y) => y.way === x.way)) : []; if (learnt.length) { mkdirSync(opts.menus, { recursive: true }); writeJsonAtomic(join(opts.menus, 'leavers.json'), { leavers: [...known(), ...learnt] }); } // for the pages that come after this one
    if (opts.menus && !opts.missing && !r.header.same) { mkdirSync(opts.menus, { recursive: true }); writeJsonAtomic(file(r.header.key), { page: opts.page, at: r.at }); }
    console.log(`actions ${opts.actions}: ${r.controls.length} controls, ${r.used} uses in ${Math.round(r.ms / 1000)} s${r.header.same ? `, header as on ${r.header.same}` : ''}${r.late ? `, ${r.late} not used: no time left` : ''}${r.left ? `, ${r.left.lost} not used: ${JSON.stringify(r.left.after)} left the page for ${r.left.to}` : ''}${r.forms.length ? `, ${r.forms.length} form(s) held back` : ''}`);
  } catch (e) { rmSync(opts.actions, { recursive: true, force: true }); console.error(`stitch-shot: actions not recorded: ${firstLine(e)}`); }
}

/** A canvas that moves shows another moment in every load: this page once more, with less motion, and its place in the picture is taken from there. On ours `from` = the live record.
 * A live page that does not come a second time keeps the moment, and its record says so; ours has no picture then. */
async function stillDrawings({ url, given, out, record, opts, PNG }) {
  const rec = JSON.parse(readFileSync(record, 'utf8')); const wanted = opts.build ? (opts.moving || []).filter((a) => a.still && a.still.replaced) : (rec.moves || []).filter((a) => a.moves && a.kind === 'canvas' && (!a.pinned || a.fixed)); if (!wanted.length && opts.build) return;
  const big = wanted.filter((a) => isBig(a, opts.build ? a.still.at : a.shown, rec.width, rec.height, opts.vh)); let differs = null; // so big that the picture would be the other page's: then all else has to be the same there
  const placed = (a, at) => (a.fixed ? stripsOf(at, a.every, rec.height, opts.vh) : [at]);
  const file = `${out.replace(/\.png$/i, '')}.less.png`; const side = sidecarOf(file); let why = null; let less = null;
  if (wanted.length) {
    const r = await new Promise((ok) => { const c = spawn(process.execPath, [fileURLToPath(import.meta.url), ...lessArgs(process.argv.slice(2), url, given, file, big.length ? `0-${rec.height}` : rowsOf(wanted.flatMap((a) => placed(a, opts.build ? a.still.at : a.shown))))], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.on('error', (e) => ok({ code: 1, err: e.message })); c.on('close', (code) => ok({ code, err })); });
    try { less = r.code === 0 ? JSON.parse(readFileSync(side, 'utf8')) : null; } catch { less = null; }
    if (less && big.length) differs = otherwise(opts.look, less.look);
    if (!less) why = `the page did not open once more with less motion (${firstLine({ message: r.err.trim().split('\n').pop() || `exit ${r.code}` })})`;
  }
  try {
    if (why && opts.build) throw new Error(why);
    const read = (f) => { const b = readFileSync(f); return readPng(b) || PNG.sync.read(b); }; const pairs = [];
    if (opts.build) for (const a of wanted) { if (differs && big.includes(a)) continue; if (a.fixed) { placed(a, a.still.at).forEach((s) => pairs.push([s, s])); continue; } const [x, y, w, h] = a.still.at; pairs.push([[x, y + lower(a.still.at, rec.drawings), w, h], [a.still.from[0], y + lower(a.still.at, less.drawings)]]); }
    else { rec.moves = withStill(rec.moves, less && less.moves, why, less && less.height === rec.height, new Map(big.map((a) => [a, differs]))); for (const a of rec.moves) if (a.still && a.still.replaced) { if (a.fixed) placed(a, a.shown).forEach((s) => pairs.push([s, s])); else pairs.push([a.still.at, a.still.from]); } }
    if (pairs.length) { const to = read(out); const from = read(file); for (const p of pairs) paste(to, from, ...p); const buf = await writePng(PNG, { width: to.width, height: to.height, data: to.data }); const tmp = `${out}.${process.pid}.tmp`; writeFileSync(tmp, buf); renameSync(tmp, out); }
    if (opts.build) { rec.less = less.drawings; if (differs) rec.lessDiffers = { at: big.map((a) => a.at[1]), what: differs }; } writeJsonAtomic(record, rec);
    for (const a of opts.build ? [] : rec.moves) if (a.moves) console.log(`it moves by itself: ${a.name} at y ${a.at[1]}${a.kind === 'canvas' ? `: ${a.still.replaced ? 'shown as it stands with less motion' : `the moment of the picture counts, ${a.still.why}`}` : ''}`);
  } catch (e) { if (opts.build) { rmSync(out, { force: true }); rmSync(record, { force: true }); } throw e; } finally { rmSync(file, { force: true }); rmSync(side, { force: true }); }
}

async function main(turns = null) { // turns = what the first load of a live page found to turn: this is the second one
  // The browserless subcommands gate.sh calls (HELP § Origin baseline) — before parseArgs, which needs <url> <out.png>.
  const sub = process.argv[2];
  if (sub === 'record' || sub === 'baseline') process.exit(sub === 'record' ? recordCommand(process.argv.slice(3)) : baselineCommand(process.argv.slice(3)));
  const { url, out: given, opts } = parseArgs(process.argv); if (turns) { opts.turns = turns; opts.force = true; }
  // --freeze-baseline / --check-baseline: the targets are settled before any capture — a freeze always lands in
  // <dir>/baseline.png (never the given live.png), a check never writes baseline.png (refused, exit 2), a
  // re-freeze over an existing baseline refuses without --force. Without the flags `out` is the given path.
  const targets = baselineTargets(given, opts);
  if (targets.refusal) { console.error(`stitch-shot: ${targets.refusal}`); process.exit(2); }
  if (targets.redirected) console.error(`stitch-shot: --freeze-baseline writes the frozen origin baseline to ${targets.out}, not ${given} (live.png is a round's live shot, never a freeze target)`);
  const { out, baselineDir } = targets;
  if (opts.freezeBaseline && baselineExists(baselineDir) && !opts.force) {
    const prev = readBaselineProvenance(baselineDir);
    console.error(`stitch-shot: a frozen baseline already exists in ${baselineDir} (captured ${prev?.capturedAt ?? 'unknown'}) — pass --force to re-freeze`);
    process.exit(2);
  }
  // The capture record beside <out.png>; a freeze writes baseline.json instead and leaves no capture record.
  const sidecar = opts.freezeBaseline ? null : sidecarOf(out);
  if (sidecar) rmSync(sidecar, { force: true }); // a refused or failed capture leaves no record of an earlier one
  if (opts.snapshot) rmSync(opts.snapshot, { force: true }); // nor a snapshot of an earlier load under that name
  if (opts.actions) rmSync(opts.actions, { recursive: true, force: true });
  // Lazy: --help, the subcommands, the refusals above and the pure tests need neither playwright nor pngjs.
  let PNG;
  try { ({ PNG } = await import('pngjs')); } catch (e) { throw new Error(`pngjs is not importable from ${HERE} (${e.code || e.message}) — from the project root run: npm i -D pngjs --legacy-peer-deps`); }
  const started = Date.now();
  // --stuck: a page that advances (a new screen, a part of it read into the snapshot, a new use of a control) may take its time; one that has not for so long is given up. Asked twice: a long
  // stretch of our own work, such as putting the screens together, delays the clock too
  let still = null; let ended = null; let gaveUp = false; const over = () => { ended = ended || (still ? still() : Promise.resolve()); return ended; }; // after everything else, and also where the actions or the turns were given up
  const giveUp = () => { gaveUp = true; seen = 0; Promise.race([browser.close().catch(() => {}), new Promise((r) => { setTimeout(r, 10000); })]).then(over).then(() => process.exit(0), (e) => { console.error(`stitch-shot error: ${e.message}`); process.exit(1); }); };
  let seen = 0; let doubt = false; let written = false; const alive = () => { seen = Date.now(); doubt = false; };
  const watch = opts.stuck ? setInterval(() => {
    if (!seen || Date.now() - seen < opts.stuck * 1000) return; if (!doubt) { doubt = true; return; }
    if (written === 'loops') { console.error(`stitch-shot: what turns by an interval or an animation was not tried to its end: STUCK for ${opts.stuck} s; all else stands`); giveUp(); return; }
    if (written) { rmSync(opts.actions, { recursive: true, force: true }); console.error(`stitch-shot: actions not recorded: STUCK: no new action for ${opts.stuck} s; the pictures stand`); giveUp(); return; }
    console.error(`stitch-shot: STUCK: no new screen for ${opts.stuck} s`); process.exit(124);
  }, 1000).unref() : null;
  const browser = await openBrowser({ mode: opts.headed ? 'headed' : 'chrome' });
  try {
    // the standard headers on the context, the browser's own identity otherwise (live-session).
    const asVisitor = {
      ua: opts.ua, locale: opts.locale,
      viewport: { width: opts.width, height: opts.vh },
      stateUrl: url, ...clockZone(opts.clock), ...(opts.lessMotion ? { reducedMotion: 'reduce' } : {}),
      ours: opts.build ? url : null, // every context of this capture, the second look too: nothing of it is counted in the customer's figures
    };
    const ctx = await newLiveContext(browser, asVisitor);
    // --hold-timers: on the context, so every document of every page gets it before its own scripts (a reload too).
    // One script: the order of several is not defined, and the hold has to wrap what --still installs.
    const listen = opts.actions ? (await import(new URL('./actions-in-page.mjs', import.meta.url).href)).watchScript(false) : ''; // it only listens until the reference is written
    const clock = opts.clock || clockNow(); const set = clockScript(opts.clock, url); // --clock: first of all, for --still reads the time as well
    if (opts.holdTimers || opts.still || opts.whenStill || listen || set || opts.build) await ctx.addInitScript({ content: `${opts.build ? liveSession.uncountedScript(url) : ''}${set}${listen}${opts.still ? stillScript() : opts.whenStill ? `${stillScript(LONGEST_MS)}(${installReports})(window);` : ''}${opts.holdTimers ? timerHoldScript(opts.holdTimers, firstDelays(opts.turns, !opts.build)) : ''}` });
    const page = await ctx.newPage(); const answers = !opts.build && opts.settle ? await pictureAnswers(page) : null; const photos = opts.build ? null : await watchPhotos(page); const points = opts.build ? null : watchPoints(page); const bytes = filmBytes(page); const kept = opts.snapshot && opts.sheets ? watchSheets(page) : null; const requests = watchRequests(page, opts.whenStill ? url : null); const net = opts.still ? requests : null; const restless = [];
    // A pause of `max` ms, or with --still until the page is still.
    const looks = {}; // how often a look found the page not still yet, by what it was doing
    const pause = async (max, how = {}) => { if (!net) { await page.waitForTimeout(max); return; } const why = await untilStill(page, net, { max, seen: looks, ...how }); if (why && how.timers === true) restless.push(why); }; opts.rest = net ? () => pause(CONSENT_MS, { timers: CONSENT_MS }) : null;
    // Challenge/blocked interstitial → loud BotChallengeError (exit 3); a
    // challenge page must never be stitched as if it were the source.
    // solveWindow only under --headed: headless clearance never lands, and
    // the solve loop would spend the Akamai block budget (1 hit vs up to 4).
    const expectUrl = expectUrlFor(url, opts);
    const reader = opts.read ? await import('./check-once.mjs') : null; const words = reader && await reader.readBeside(page, url); // it listens from the first request on
    const seconds = {}; let since = started; const step = (n) => { const t = Date.now(); seconds[n] = Math.round((t - since) / 100) / 10; since = t; }; step('browser'); // where a picture's time goes: the capture record keeps it
    const entry = await gotoLive(page, url, { waitUntil: 'domcontentloaded', timeoutMs: opts.timeout, settleMs: 0, solveWindow: opts.headed, expectUrl, source: !opts.build });
    // --snapshot: the served HTML, read now (the drift check hashes the same text later)
    const entryHtml = opts.snapshot ? await entry.text().catch(() => null) : null;
    // One rule per selector, so an invalid one drops only itself; a stylesheet rule also covers elements
    // the page adds later.
    const hideStyle = opts.hide.length
      ? await page.addStyleTag({ content: opts.hide.map((sel) => `${sel}{display:none!important}`).join('\n') })
      : null;
    const loaded = Date.now(); opts.loadedAt = loaded;
    await liveSession.beingDrawn(page); // a page notices what is in view with its first frame: what it starts for a reader who stays is a timer only then, and nothing would wait for it below
    const calm = opts.whenStill ? calmly(page, opts, requests, loaded, url) : null; if (!calm) await pause(opts.wait, { timers: SHORT_TIMER_MS });
    const noBlock = async () => { if (!opts.build) await liveSession.refuseBlockPage(page, url, { captureStyle: hideStyle }); }; if (!calm) await noBlock(); // before anything is pressed or scrolled; --when-still looks by itself before each press
    // --no-dismiss: the capture shows whatever the site shows (the gate's --no-dismiss reaches both sides).
    if (opts.noDismiss) console.log('overlays left as the page shows them (--no-dismiss)');
    else if (!calm) await dismissAndLog(page, url, opts);
    if (calm) { await calm.beforeScroll(); await noBlock(); }

    step('load'); alive();
    // A page whose own CSS overflowed to Chrome's layout maximum (#602 — live-session layoutOverflow) is refused
    // before the settle pass and the chunk loop, which would scroll and stitch it for days.
    await refuseLayoutOverflow(page, opts);

    // capture-broken.mjs: a picture that is broken on the live page, seen in one more load; and what stands still on ours, before it is said to
    const again = async (list) => {
      const other = await newLiveContext(browser, asVisitor); if (opts.build) await other.addInitScript({ content: `${liveSession.uncountedScript(url)}${set}` }); const p = await other.newPage(); const got = await pictureAnswers(p); await gotoLive(p, url, { waitUntil: 'domcontentloaded', timeoutMs: opts.timeout, settleMs: 0, expectUrl, source: !opts.build });
      await p.waitForTimeout(opts.wait); for (let to = 0; to <= await p.evaluate((v) => { window.scrollTo({ top: v, behavior: 'instant' }); return document.body.scrollHeight; }, to); to += 300) { await p.waitForTimeout(100); alive(); }
      for (let n = 0; n < 25 && !list.every((x) => got.has(x.src)); n += 1) { await p.waitForTimeout(200); alive(); }
      return { page: p, answers: got, close: () => other.close() };
    };
    let moves = null; let empty = null; let endless = []; let drawings = null; let follow = null; // what keeps its place in the window (capture-follow.mjs)
    if (opts.settle) {
      // Slow-scroll settle: fires scroll-triggered lazy loaders the way a real
      // visit does. Do NOT force data-src→src swaps: on CDN-defended sites the
      // forced rendition requests 403 and produce broken-image icons — worse
      // than the site's own designed placeholders. Ground truth is the page as
      // observable by this instrument (capture-state policy).
      // instant: on a page with `scroll-behavior: smooth` each step only starts a glide, which falls behind and then passes several windows within a check
      // of the page's own photo loader: what lies there is never asked for
      const scrollTo = (to) => page.evaluate((y) => { window.scrollTo({ top: y, behavior: 'instant' }); return document.body.scrollHeight; }, to);
      // the same steps on both sides: what changes each time it comes into view has then changed equally often, and larger steps can pass a part without it
      // being in view far enough. --still waits for two frames a step only: every part is drawn on screen once, and what that starts is waited for below
      // --when-still: a pop-up that comes up during the scroll may stop it, so the part since the last place with nothing in front is passed again
      const from = Date.now();
      const through = async () => { for (let y = 0, clear = 0; ; y += 300) {
        const past = y > await scrollTo(y);
        if (calm && (past || y % 1200 === 0)) { if (await calm.look()) { y = clear - 300; continue; } if (!past) clear = y; }
        if (past) break;
        if (opts.still) await frames(page); else await loadedStep(page, requests, { min: 80, max: 220 }); await page.evaluate(followStep).catch(() => {}); alive();
      } }; await through();
      // --still: at most until the moment the fixed pauses would have ended: load wait, sweep window (not on a local address), scroll and 3 s
      const height = opts.still ? await page.evaluate(() => document.body.scrollHeight) : 0;
      if (calm) await calm.afterScroll(Date.now() - from, through); else await pause(opts.still ? Math.max(3000, loaded + opts.wait + (isLiveHttpUrl(url) && !opts.noDismiss ? SWEEP_MS : 0) + Math.ceil(height / 300) * 220 + 3000 - Date.now()) : 3000, { timers: true });
      // Timed marketing/newsletter modals (CH-1) often fire DURING the settle
      // window — sweep again so a late interstitial isn't baked into the
      // stitched capture (recorded: a fashion retailer's "Sign up, stay updated!").
      if (!opts.noDismiss && !calm) await dismissAndLog(page, url, opts, true);
      follow = await page.evaluate(followEnd, { live: opts.follows || null, far: opts.build ? OURS_FAR : FAR }).catch(() => null);
      alive(); if (await meetFilms(page)) await pause(800, { quiet: 100 });
      // capture-moves.mjs: what moves by itself, while it still may
      const asked = MOVE_WIDTHS.includes(opts.width); const seeing = (p) => async () => { const b = await p.screenshot(); return readPng(b) || PNG.sync.read(b); }; const how = { shot: seeing(page), vh: opts.vh, alive };
      if (!opts.build) ({ moves, empty } = await measureDrawings(page, { ...how, animations: asked }).catch((e) => { console.error(`stitch-shot: what moves by itself was not measured, once more: ${firstLine(e)}`); return measureDrawings(page, { ...how, animations: asked }); })); // twice: no picture, for nobody would ask our page then
      else if (opts.lessMotion) endless = (await page.evaluate(drawingsNow, { keep: false })).filter((a) => a.kind === 'animation');
      else if (opts.moving) {
        await visit(page, opts.moving.filter((a) => !asked || !a.moves), opts.vh); // also where none moves: the live page was taken there
        if (asked) moves = await measureOurs(page, opts.moving, { ...how, again: async () => { const o = await again([]); if (!opts.noDismiss) await dismissAndLog(o.page, url, { ...opts, closed: [], rest: null }, true); /* a load of its own: its notes are open again */ return { ...o, shot: seeing(o.page) }; } });
      }
      // up again before the freeze, and the page is given the time to notice: under the freeze nothing answers the mouse, so a menu that asks what lies
      // under it (elementsFromPoint) finds nothing there and would keep the colour it had over the footer
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); await frames(page); await page.waitForTimeout(150); if ((opts.moving || moves || []).length) await pause(150, { quiet: 100 });
    }

    // The denial probe temporarily ignores capture-only hiding in one page evaluation.
    if (!opts.build) await liveSession.refuseBlockPage(page, url, { captureStyle: hideStyle }); // the site was stopped meanwhile: this page has been cut off
    const denialCheck = await recheckDenial(liveSession, page, url, entry.status(), { captureStyle: hideStyle });
    // A meta refresh or a script redirect lands after the load: the page is checked again before it is captured, after
    // the denial probe (a vendor wall reached through a redirect is blocked, exit 3, not a moved page).
    await liveSession.checkLanding(page, url, expectUrl, entry, { denial: false });

    // --hold-timers: what the hold did on the document that is captured (a reload starts a new count). Fails closed.
    const timers = opts.holdTimers ? timersOutcome(await page.evaluate(() => { const s = window.__sdTimerHold; return s ? { min: s.min, held: s.held, intervals: s.intervals, chains: s.chains, animations: s.animations, delays: s.delays, first: s.first, other: s.other, ends: s.first == null ? undefined : s.ends() } : null; }), opts.holdTimers) : null; if (timers && opts.turns) timers.turns = opts.turns;
    if (timers) console.log(timersLine(timers));

    // Freeze animations/transitions/carets for stable chunks — AFTER settle.
    // A constructed stylesheet (applyFreeze): a strict style-src CSP rejects an injected <style>. Never throws.
    const freeze = await applyFreeze(page);
    for (const line of freezeLines(freeze)) console.error(line); if (freeze === 'applied') await page.evaluate(freezeRoots).catch(() => {});
    if (freeze === 'applied' && (opts.build ? opts.moving || opts.lessMotion : moves)) await page.evaluate(endlessAtStart).catch(() => {}); // ours only where the live picture was taken so
    // The mouse is parked in the window's corner, and another part of the page lies under it in every piece: it answers no mouse now (moved outside, it
    // would open the pop-ups that wait for a visitor who leaves). One step, so that the page takes back what it shows under it.
    if (!opts.noDismiss) await page.mouse.move(0, opts.vh - 2).catch(() => {});
    // The CSS freeze above stabilizes CSS animations only (an energy-company replica run,
    // 2026-08-26 — field-validated instrument fix). It does NOT stop
    // (a) <video> playback — autoplaying teaser videos capture an arbitrary
    // frame per run, so the same page never pixel-matches itself; (b) JS-timer
    // carousels (slick autoplay swaps slides between/during chunk captures
    // even with transition:none). Fix, applied symmetrically to both sides:
    // pause every video and seek it to t=0 (frame 0 is deterministic), and
    // clear all pending timeouts/intervals so timer-driven UI stops mutating
    // mid-capture. Runs AFTER settle, so clearing timers can't starve
    // lazyload — the settle pass already ran.
    await markFilms(page); const unloaded = await askFilms(page); if (unloaded) console.log(`${unloaded} film(s) did not load and were asked for once more`);
    const late = await page.evaluate(async () => {
      if (window.__sdTimerHold) window.__sdTimerHold.mark();
      const vids = [...document.querySelectorAll('video')];
      const until = async (ok, ms) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => { setTimeout(r, 100); }); return ok(); };
      // a film still loading, or a large one whose start must be fetched again, takes seconds to show its first frame
      const rewound = await Promise.all(vids.map(async (v) => {
        try {
          v.removeAttribute('autoplay'); v.pause(); v.play = () => Promise.resolve();
          if (!v.currentSrc && !v.src && !v.querySelector('source')) return true;
          if (v.preload === 'none' && v.readyState === 0) return true; // never asked for: its poster is what shows
          await until(() => v.readyState >= 1 || v.error, 8000); if (v.error || v.readyState < 1) return Boolean(v.poster) || Boolean(v.error);
          if (window.__sdFilms.includes(v)) return true; // a plain area in the picture (coverFilms): its moment does not matter
          if (v.currentTime !== 0) v.currentTime = 0;
          return await until(() => v.currentTime === 0 && !v.seeking && v.readyState >= 2, 8000);
        } catch { return false; }
      }));
      let id = window.setTimeout(() => {}, 0);
      while (id-- > 0) { window.clearTimeout(id); window.clearInterval(id); }
      return rewound.filter((x) => !x).length;
    });
    if (late) console.error(`stitch-shot WARNING: ${late} film(s) not at their first frame when captured: this picture shows another moment than the other side's`);
    // Carousel t=0 determinism (same field run): autoplay advances during the
    // settle window, so each capture lands on an arbitrary slide (the replica
    // freeze policy is slide 1 at t=0). Clicking the first slick-convention
    // dot resets BOTH sides to slide 1 — transitions are already frozen, so
    // the reset is instant and symmetric; no-op on pages without the
    // convention. Took the residual 4% → 0.8% in the field.
    const dot = page.locator('.slick-dots li:first-child button').first(); const { lockChanges, mayPress } = await import(new URL('live-lock.mjs', BROWSER).href);
    if (await dot.count() && (await mayPress(dot)).ok) {
      const lock = await lockChanges(page); // for this press only: what the page loads later is part of the picture
      await dot.evaluate((el) => {
        el.click();
        // slick can re-arm its autoplay interval on interaction, and the
        // chunk loop below is long — clear timers again after the click so
        // nothing mutates mid-capture.
        let id = window.setTimeout(() => {}, 0);
        while (id-- > 0) { window.clearTimeout(id); window.clearInterval(id); }
      });
      await pause(500, { quiet: 100 }); await lock.release();
    }
    const embeds = await coverEmbeds(page);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const films = await coverFilms(page, bytes);
    await frames(page); await pause(800, { quiet: 100 });

    step('settle'); alive();
    // Font-load assertion (F-B2 companion — header § FONT-LOAD, deadFontFaces): a face that failed to load
    // renders the ENTIRE capture in fallback type — wrong wraps, wrong
    // heights, wrong doc height — with no error anywhere, the same silent
    // false-measurement class as capturing a challenge page. Report failed
    // faces loudly. Not a hard exit: the instrument can't tell an
    // instrument-induced failure (a capture defect — recorded F-B2: forced
    // request headers killed the Typekit CORS fetch, live doc height moved
    // 6669→6518 after the fix) from a face that genuinely fails for real
    // browsers too (capture-state — fallback is then the truthful capture).
    // The gate doc (source-fidelity-gate.md § Hardening rule 14) owns the
    // decision procedure; this warning is what triggers it.
    let fontError = null;
    const faces = await page.evaluate(async () => {
      // it stays pending as long as the page has a request without an answer: the picture shows what is missing
      const late = await Promise.race([document.fonts.ready.then(() => false), new Promise((r) => { setTimeout(r, 10000, true); })]);
      return { late, all: [...document.fonts].map((f) => ({ family: f.family, weight: f.weight, style: f.style, status: f.status })) };
    }).then((f) => { if (f.late) process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1'; return f.all; }).catch((e) => { fontError = e; return null; }); // playwright's screenshot waits for the same thing, 30 s, and then fails
    const fonts = fontCheckOutcome(faces, fontError);
    for (const line of fontCheckLines(fonts)) console.error(line);
    // --freeze-baseline never freezes a capture whose fonts failed: a baseline in fallback type would bake the
    // wrong wraps and heights into every later round. Nothing is written — fix the capture, then re-freeze.
    if (opts.freezeBaseline && (fonts.fontsFailed === null || fonts.fontsFailed.length)) {
      console.error(`stitch-shot: not freezing a baseline — ${fonts.fontsFailed === null ? `the font check could not run (${fonts.fontCheck})` : `the capture's font load failed (${fonts.fontsFailed.join(', ')})`}; fix the capture, then re-freeze`);
      process.exitCode = 2;
      return;
    }

    // Height is measured AFTER the settle pass, never before: entrance-
    // animated sites inflate scrollHeight until elements go inview (their
    // translate3d entrance transforms extend the document; recorded: 3183px
    // pre-settle vs 3093px settled). Pre-settle height is fake — mirror this
    // ordering in any ad-hoc probe that reads document height.
    const measureH = () => page.evaluate(() => Math.max(document.body.scrollHeight, document.documentElement.scrollHeight));
    const initialH = (await refuseLayoutOverflow(page, opts)).h; // also refuses a layout overflow (#602)
    if (!initialH || initialH < 10) throw new Error(`page height ${initialH}px — blank render? (bot challenge / hidden body)`);
    // The height is re-measured after every chunk's scroll (planCapture is this loop without the browser): a scroll
    // class that makes a sticky header shorter shortens the document under the capture, and targets clamped to the
    // height read here were then out of reach — reported as a scroll stall, or stitched as empty rows at the bottom.
    let totalH = initialH; let capped = false;
    const maxChunks = Math.ceil(heightCap(initialH, opts.vh) / opts.vh) * 2 + 2;

    const chunks = [];
    const layers = []; let lateLayers = 0; let entrances = 0;
    let y = 0;
    let prevActualY = null;
    while (y < totalH) {
      if (opts.lessMotion && !inRows(opts.lessMotion, chunkTarget(y, totalH, opts.vh), opts.vh)) { y += opts.vh; continue; }
      await page.evaluate((ty) => window.scrollTo({ top: ty, behavior: 'instant' }), chunkTarget(y, totalH, opts.vh));
      if (net) await frames(page); if (net) await pause(450, { quiet: 80 }); else await loadedStep(page, requests, { min: 150, max: 450 });
      // some pages move the reader on by a pixel when their bar takes hold (a filter bar at `top: -1px`): the rows before were in no window. The bar
      // holds now, so the same place is asked for again, the last time by as much less as it was moved
      for (let n = 0; chunks.length && n < 3; n += 1) {
        const over = (await page.evaluate(() => window.scrollY)) - y; if (over < 1) break;
        await page.evaluate((ty) => window.scrollTo({ top: ty, behavior: 'instant' }), n < 2 ? y : y - over); await frames(page); await pause(150, { quiet: 50 });
      }
      // wait for in-viewport images to complete (max 3s per chunk)
      await page.evaluate(async () => {
        const t0 = Date.now();
        const pend = () => [...document.querySelectorAll('img')].some((i) => {
          const r = i.getBoundingClientRect();
          return r.bottom > 0 && r.top < innerHeight && r.width > 10 && (!i.complete || i.naturalWidth === 0);
        });
        while (pend() && Date.now() - t0 < 3000) await new Promise((r) => { setTimeout(r, 150); });
      });
      // a widget made while it came into view answers the mouse until now: what lies under it lets go of its mouse-over state only at the mouse's next step
      if (freeze === 'applied' && await page.evaluate(freezeRoots).catch(() => 0) && !opts.noDismiss) { await page.mouse.move(chunks.length % 2, opts.vh - 2).catch(() => {}); await frames(page); }
      if (freeze === 'applied') { const n = (await page.evaluate(endEntrances).catch(() => [])).length; if (n) { entrances += n; await frames(page); } } // before the height is read: an entrance can hold it open
      const actualY = await page.evaluate(() => window.scrollY);
      // the document's height now, and this chunk's target clamped to it (heightNow; growth capped at heightCap)
      const measuredH = await measureH().catch(() => null);
      if (Number.isFinite(measuredH) && measuredH > heightCap(initialH, opts.vh)) capped = true;
      totalH = heightNow(totalH, measuredH, initialH, opts.vh);
      const target = chunkTarget(y, totalH, opts.vh);
      // layers captured once (layerPassScript — layerAction in the page): chunk 1 tags them at scroll 0, and a fixed
      // or sticky layer that appears later (a scroll class, an injected widget) is tagged when it does — one WARNING
      const tagged = await page.evaluate(layerPassScript(chunks.length));
      layers.push(...tagged);
      if (!chunks.length) {
        for (const l of overlaySuspects(tagged, opts.width, opts.vh)) {
          console.error(`stitch-shot WARNING: a fixed overlay is still showing after the dismissal sweeps (${l.w}x${l.h} at y ${l.y}: "${l.text.slice(0, 60)}…") — a consent / marketing overlay no candidate closed? Pass --consent <accept selector> or --dismiss <close selector> (to both sides).`);
        }
      } else if (tagged.length) {
        lateLayers += tagged.length;
        console.error(`stitch-shot WARNING: ${tagged.map((l) => `${l.kind} ${l.name}${l.backdrop ? ' (backdrop, kept)' : ''}`).join(', ')} turned fixed / sticky after scroll 0 (chunk ${chunks.length + 1}, y ${actualY}: a scroll-triggered header or an injected widget) — tagged there and captured once from there on.`);
      }
      // Scroll-stall guard: on inner-scroller / scroll-jacked pages (html/body
      // overflow:hidden with a scrolling wrapper) the document reports totalH px
      // but window.scrollTo is a NO-OP — window.scrollY stays put, every chunk
      // captures the top viewport, and the rows below stitch as zero-filled
      // black: a silently fictitious pixel diff. Fail loud instead.
      // Threshold is a small fractional-scroll tolerance (4px), NOT a material
      // shortfall (vh/2): a jacked page with settled height between vh+1 and
      // 1.5*vh puts chunk 2's clamped target at <= vh/2, which a vh/2 bar can
      // never catch — those pages emitted silent black bands. On a legit page
      // actualY reaches the clamped target (the last chunk's totalH - vh is
      // reachable by construction), so the no-advance condition stays false;
      // the 4px slack absorbs fractional-pixel scroll rounding. The target is
      // the one clamped to the CURRENT height: a document that shrank under
      // the scroll is at its (new) bottom, not stalled.
      if (scrollStalled(prevActualY, actualY, target)) {
        throw new Error(`scroll stall at chunk target ${target}px: window scroll is a no-op (window.scrollY stuck at ${actualY}px) while the document reports ${totalH}px — likely an inner scroll container / scroll-jacked layout (html/body overflow:hidden). Stitched capture cannot measure this page class (capturing the inner scroller is future work): record the page as gate-blocked for the pixel probe, rely on content-diff/visual-diff against this URL and tell the user. Never gate against another rendering of it (a static, print, AMP or no-JS mode) instead (source-fidelity-gate.md § Hardening rule 13).`);
      }
      if (chunks.length && actualY - y >= 1) console.error(`stitch-shot WARNING: ${Math.round(actualY - y)} row(s) from y ${y} are in no window: the page moves on by itself when it is scrolled there. They are empty in the picture, and a comparison finds a line there that the page does not have.`);
      prevActualY = actualY;
      const buf = await page.screenshot(opts.still && freeze === 'applied' ? { caret: 'initial' } : {}); // the freeze hides the text cursor: Playwright, hiding it again, would write to every field, and the page would not be still
      chunks.push({ y: actualY, buf }); alive();
      if (chunks.length >= maxChunks) throw new Error(`capture did not converge: ${chunks.length} chunks for a document of ${totalH}px (${initialH}px at the start) — the window advances less than a viewport per scroll. Record the page as gate-blocked for the pixel probe.`);
      y = nextChunkStart(y, actualY, opts.vh);
    }
    if (opts.actions) await (await import(new URL('./actions-use.mjs', import.meta.url).href)).pictured(page).catch(() => {});
    const heightChange = heightChangeOf(initialH, totalH, capped);
    if (heightChange) console.error(`stitch-shot WARNING: the document's height changed during the capture (${initialH}px → ${totalH}px${capped ? `, still growing: followed up to the cap of ${heightCap(initialH, opts.vh)}px — an endless feed?` : ''}) — captured to ${capped ? 'the cap' : 'the settled height'}; the record says heightChange.`);

    if (moves && !opts.build && moves.length) { const at = await page.evaluate(placesNow, moves.map((a) => a.n)); const every = await page.evaluate(inEveryScreen, moves.map((a) => a.n)); moves = moves.map(({ n, ...a }, i) => ({ ...a, shown: at[i], ...(a.fixed && every[i] ? { every: true } : {}), ...(a.moves && a.kind === 'canvas' ? { still: { replaced: false, why: 'it was not loaded with less motion' } } : {}) })); }
    if (opts.build && (opts.moving || opts.lessMotion)) drawings = [...(await page.evaluate(drawingsNow, { animations: false, keep: false })), ...endless];
    if (opts.lessMotion || (opts.build ? (opts.moving || []).filter((a) => a.still && a.still.replaced) : (moves || []).filter((a) => a.moves && a.kind === 'canvas')).some((a) => isBig(a, opts.build ? a.still.at : a.shown, opts.width, totalH, opts.vh))) opts.look = await page.evaluate(lookOf);
    const broken = answers ? await brokenPictures(page, answers, again) : null; const leaves = opts.build && opts.places && opts.places.length ? await leavesOf(page, opts.places) : null; alive();
    for (const p of emptyItems(empty)) if (isLiveHttpUrl(url) || opts.freezeBaseline) console.log(p.text);
    if (broken && broken.length) console.log(`broken on the live page itself, in two loads: ${broken.map((x) => `${x.src} (${x.why})`).join('; ')}`);

    const outPng = { width: opts.width, height: totalH };
    outPng.data = stitchRows(chunks.map(({ y: cy, buf }) => ({ y: cy, get img() { return readPng(buf) || PNG.sync.read(buf); } })), opts.width, totalH); // one by one: a long page once in memory, not twice
    mkdirSync(dirname(out), { recursive: true });
    alive(); const pngBuf = await writePng(PNG, outPng); alive();
    // --freeze-baseline writes baseline.png atomically (sibling temp + rename): a crash mid-write never leaves a
    // torn PNG a gate round would read as the origin. A normal capture keeps the plain write.
    if (opts.freezeBaseline) { const tmp = `${out}.${process.pid}.tmp`; writeFileSync(tmp, pngBuf); renameSync(tmp, out); }
    else writeFileSync(out, pngBuf);
    const sums = photos ? await photos() : null; const servedFrom = points ? points() : null; if (points) keepPoints(servedFrom); const shaders = await liveSession.shadersOf(page);
    if (opts.freezeBaseline) {
      writeJsonAtomic(join(baselineDir, BASELINE_JSON), baselineProvenance({ url, width: opts.width, vh: opts.vh, height: totalH, settle: opts.settle, chunks: chunks.length, fontsFailed: fonts.fontsFailed, fixedLayers: { capture: 'once', count: layers.length, late: lateLayers, top: 'kept' }, timers, embeds, films, entrances, shaders, clock, servedFrom, follow, broken, overlays: opts.noDismiss ? null : opts.came || [], waits: opts.waits, moves, empty, photos: sums }));
      console.log(`froze origin baseline in ${baselineDir}: ${BASELINE_PNG} + ${BASELINE_JSON} (${opts.width}x${totalH}px)`);
    }
    // --read: our side of the same, in the same state: the covers are off, the layers shown, the page is at its top
    if (words) {
      await uncoverEmbeds(page); await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); await page.evaluate(layerPassScript(0));
      const { refused, ...read } = await words(entry); if (!read.error) { await thaw(page); read.look = await reader.lookBeside(page, refused); read.above = await reader.overBeside(page); read.jumps = await reader.jumpsBeside(page); read.reach = await reader.reachBeside(page, false); if (read.reach.failed) read.error = `its menu was not asked: ${read.reach.failed}`; } const hosts = Object.keys(liveSession.keptIn(ctx)); if (hosts.length) read.keptIn = hosts;
      writeJsonAtomic(opts.read, { writtenBy: 'skills/replica/scripts/stitch-shot.mjs --read', url: read.url || url, width: opts.width, ...read, at: new Date().toISOString() }); alive();
    }
    // --snapshot: the live side of every gate probe, from this load (live-snapshot-capture.mjs); a failure is exit 1
    let snapshot = null; let sheets = null; let fontFiles = null;
    if (opts.snapshot) {
      await uncoverEmbeds(page);
      const snap = await takeSnapshot(page, url, opts, { html: entryHtml, status: entry.status(), tier: liveSession.browserTier(browser), alive });
      snapshot = { file: opts.snapshot, capturedAt: snap.capturedAt, contentHash: snap.contentHash };
      // a sheet that cannot be kept ends no freeze: page-file.mjs says which ones are missing
      if (kept) try {
        const [css, files] = await Promise.all([kept.all(), kept.fonts()]); sheets = saveSheets(opts.sheets, [...css, ...(await page.evaluate(scriptedInPage)).map((text) => ({ at: 'style', css: text }))]);
        fontFiles = saveFonts(FONTS_DIR, files, facesOf([...css, ...(await page.evaluate(facesInPage)).map((text) => ({ at: page.url().replace(/^\w+:\/\//, ''), css: text }))]));
      } catch (e) { console.error(`the page's style sheets or font files are not kept: ${e.message.split('\n')[0]}`); }
      console.log(`live snapshot ${opts.snapshot}: ${snap.elements.rows.length} elements, ${Object.keys(snap.nodes).length} content nodes, frozen ${snap.capturedAt}`);
    }
    step('pictures'); alive();
    if (sidecar) writeFileSync(sidecar, `${JSON.stringify({ writtenBy: 'skills/replica/scripts/stitch-shot.mjs', seconds, drawn: liveSession.DRAWN, shaders, ...(servedFrom ? { servedFrom } : {}), ...(opts.still ? { still: restless[0] || true, looks } : {}), ...(Object.keys(liveSession.keptIn(ctx)).length ? { keptIn: liveSession.keptIn(ctx) } : {}), ...(Object.keys(liveSession.feedbackOf?.(ctx) || {}).length ? { feedback: Object.keys(liveSession.feedbackOf(ctx)) } : {}), url, width: opts.width, vh: opts.vh, height: totalH, chunks: chunks.length, denialCheck, freeze, ...fonts, fixedLayers: { capture: 'once', count: layers.length, late: lateLayers, top: 'kept' }, films, entrances, ...(heightChange ? { heightChange } : {}), ...(embeds.length ? { embeds } : {}), ...(timers ? { timers } : {}), ...(sheets ? { sheets } : {}), ...(fontFiles?.length ? { fontFiles } : {}), ...(snapshot ? { snapshot } : {}), ...(opts.noDismiss ? {} : { closedNotes: opts.closed || [], ...(opts.popups?.length ? { popups: opts.popups } : {}), ...(opts.unclosed?.length ? { stuckNotes: opts.unclosed } : {}), overlays: opts.came || [] }), ...(opts.waits ? { waits: opts.waits } : {}), clock, ...(follow || {}), ...(broken ? { broken } : {}), ...(leaves ? { leaves } : {}), ...(moves ? { moves } : {}), ...(empty ? { empty } : {}), ...(sums ? { photos: sums } : {}), ...(drawings ? { drawings } : {}), ...(opts.lessMotion ? { look: opts.look } : {}), at: new Date().toISOString() }, null, 2)}\n`);
    if (opts.checkBaseline) {
      const base = readBaselineProvenance(baselineDir);
      if (!base) console.log(`check-baseline: no frozen baseline in ${baselineDir} — freeze one first (nothing to compare)`);
      else {
        const d = compareBaseline(base, { height: totalH });
        const dh = d.dHeight === null ? 'unknown' : `${d.dHeight >= 0 ? '+' : ''}${d.dHeight}px`;
        console.log(`check-baseline ${baselineDir}: Δheight ${dh} (baseline ${d.baselineHeight ?? '?'} → fresh ${d.freshHeight}; frozen ${base.capturedAt ?? 'unknown'})`);
      }
    }
    if (opts.settle && !opts.lessMotion && (opts.build ? opts.moving : moves && moves.some((x) => x.moves))) still = () => stillDrawings({ url, given, out, record: opts.freezeBaseline ? join(baselineDir, BASELINE_JSON) : sidecar, opts, PNG });
    console.log(`stitched ${out}: ${opts.width}x${totalH} from ${chunks.length} chunks`);
    const byHand = timers && !opts.build && (!opts.turns || turns); const record = opts.freezeBaseline ? join(baselineDir, BASELINE_JSON) : sidecar; let thawed = false; // a second look at a live page knows its turns
    if (opts.actions && record && !opts.build) { alive(); await notePointer(page, opts, record); } // while the page still stands
    if (byHand && timers.chains && !opts.turns) { // what turned once before the hold knew it: everything again, on its first slide
      await thaw(page); thawed = true; const found = await turnsByHand(page, alive);
      if (found.length) { console.log(`it turns by itself: ${found.map((t) => `${t.at} at y ${t.y}, every ${t.every / 1000} s`).join('; ')}: loaded once more, with the first turn held`); clearInterval(watch); await browser.close(); await main(found); return; }
      noteTurns(record);
    }
    if (opts.actions) { written = true; alive(); await takeActions(page, opts, alive); thawed = true; }
    if (byHand && timers.intervals + (timers.animations || 0)) { written = 'loops'; alive(); if (!thawed) await thaw(page); await loopsByHand(page, alive, (t, l) => noteTurns(record, t, l), opts.turns || []); }
  } catch (e) { if (!gaveUp) throw e; } finally {
    await browser.close();
  }
  clearInterval(watch); await over(); // the page once more, when its own browser is closed
}

// Main-module guard by real path (a symlinked checkout or temp dir must not turn the CLI into a silent no-op): the
// test imports the helpers above without starting a capture.
function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && fileURLToPath(import.meta.url) === safeRealpath(process.argv[1])) {
  main().catch((e) => {
    if (e instanceof UsageError) { console.error(`${e.message}\n\n${HELP}`); process.exit(1); }
    console.error(`stitch-shot error: ${e.message}`);
    if (isSourceChange(e)) console.error(`stitch-shot: ${sourceChangedLine(e)}`);
    process.exit(exitCodeFor(e));
  });
}
