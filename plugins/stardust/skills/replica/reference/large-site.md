# A site of more than 150 pages

Everything in `SKILL.md` holds, and every page still goes through the full check in its last state: none is left out, none
passes because another one does. What changes is the order, so that nobody waits for hundreds of pages before the first is
built, and no page is judged five times. Where this page and `SKILL.md` differ, this page counts.

## Capture in two parts

1. The home page and about five pages of each part of the site: `crawl.mjs --url <url> --pages <a,b,…> --site-list <list>
   --dynamics`. The list has every page of the site, one address per line: where your instructions name a file with it, that
   one. By its length all scripts know from the start that the site is large (`stardust/site-size.json`). Write
   `stardust/state.json`, group them, start `freeze`, and build.
2. The rest meanwhile, as a job of `run-bg.mjs`: `crawl.mjs --url <url> --pages-file <list> --skip-captured
   stardust/state.json --dynamics`. The same list, never joined on the command line; it may name the pages you have, they are
   not read again.
3. When it has ended: add its pages to `state.json` below those that are there, and run `page-groups.mjs` again. A type you
   have built keeps its name and gets its new pages. Start `freeze` again once the first one has ended: it takes what is
   missing.

## Check in three steps

1. **Five of each type.** `freeze` brings the first page of every type, then the second, and so on. Check the first five of
   each type (`--only`), repair, check those again, until they pass and the shared files (`styles/`, `scripts/`, header,
   footer, the blocks more than one type uses) have come to rest. A fault of a type is repaired for all its pages: in
   the block or in the importer, never in one document. The importers run over all pages meanwhile.
2. **All pages**, once, without `--only`. Repair by type.
3. **Later changes of shared files are collected.** Each one makes every page that passed due again. Note it, go on with
   what belongs to single types, make the noted ones together, publish once, and then check all pages. In between check only the
   pages you work on. A page is done when its last state has passed: the run ends with one check without `--only`, as ever.

## Jobs

- `freeze`, a check and `deploy-batch.mjs` ask for the time that many pages need when `run-bg.mjs` starts them: give no
  `--timeout`. Start `deploy-batch.mjs` so too. With `--force` it goes on where it was stopped; the same command again is enough.
- A wait may last four minutes here: `run-bg.mjs wait <job> --max 240`, with the tool's own timeout set to 300 seconds. Without
  that timeout stay with the default.
- `stardust/rollout/progress.json` gets `counts` from `freeze` and the check: pages captured, judged and passed. Leave them
  in when you write your `units`.
- The pictures of the live pages are kept as `*.px`, a form of our own. `freeze` and the check send them to the project's git
  server by themselves, in groups, to refs of their own (`refs/stardust/pictures/…`). They are not in the branch, and you commit,
  push and fetch none of them. To look at one: `live-pictures.mjs open <slug>`; it is fetched if it is not on this disk.
- The rest of the records is in the branch, with `stardust/replica/pictures/`, the lists of what was sent. Commit `stardust/` and
  push from the first captures on, often: `freeze` and the check say in a `NOW:` line when records are on this machine alone.
- When less than 6 GB are free, pictures that were sent leave this disk, the oldest first. When `freeze` or a check still says
  that the disk gets full, end browsers no longer used and delete this run's own temporary files. These may go as well:
  `stardust/.work/media/`, once every image in it is in the media ledger as uploaded, and `stardust/current/assets/screenshots/`,
  once the importers have run over all pages and nobody looks at the crawl any more. Delete nothing else under `stardust/`, and
  never `stardust/current/pages/`.

## Pages that leave the site

In days some pages go: an offer ends, an event is over. `freeze` asks a page that is gone once more after ten
minutes or longer, takes it out of `state.json` and `content/`, writes the redirect the live site has, if it has one, into
`stardust/redirects.tsv`, and lists it in `stardust/gone.json`. Do not put it back, also when a list you were given still
names it, and publish the new rows with the `redirects` sheet. `close-run.mjs` prints the line for the report and counts these
pages by themselves: they have not passed. A page the live site has added since is not yours to take on: say so in the report.

A page that the live site refuses while it gives others (members only, for example) is not gone: leave it in `state.json`, build
nothing for it, and do not load it another way, also when a list names it. `freeze` names these pages and `close-run.mjs` puts
them on the owner's list, with a count of their own.

## When somebody says that pages are not published

A list such as `pages_not_live` comes from asking every page quickly, and the host refuses too many questions at once. Ask
`record-delivery.mjs`. Where it finds the pages on the live host, write that down once, in the report and in
`stardust/journal.md`: publish nothing again, and do not ask again within ten minutes.
