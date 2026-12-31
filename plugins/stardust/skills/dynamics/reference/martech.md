# Martech — carry the source tag stack over

Two cases. **A same-design move onto the owner's own domain** (skill replica): the live page there loads these tags
already, so the new page starts the same ones by itself, on that domain only: the next section. **Everything else** (a redesign, another domain) is
**opt-in**, only when the owner asks to keep analytics, tags or consent on the migrated
site; its flow is not part of this build. There nothing is wired autonomously: CMP ids, tag-manager properties and report suites belong to the
owner's accounts, so the scaffold writes everything disabled and the owner turns each part on.

## Same design, same domain

`node skills/dynamics/scripts/live-tags.mjs --write` reads the capture and writes `scripts/martech.js`: the containers and the
cookie service the live page itself loads, with their ids, and nothing else. It says how live ties them to consent:

| Live | Here |
|---|---|
| `container-asks`: the container brings the cookie question along | the container loads at once |
| `service`: service and container on the page, before any answer | both at once, in the live page's order, after the default for consent it sets |
| `after-yes`: the site's own question decides | our cookie panel calls `allowTags()` after a yes, and on each later page of a visitor who said yes; after a no nothing loads |
| `no-question`: looked for on a first visit, and nothing speaks of one | the container loads at once; the owner reads that it was seen from one place only |
| `unknown`: the capture does not show it, or something speaks of a question nobody said yes to; the reason names it | written, `ON = false`. A cookie panel of ours that it waits for is as good: then switch it on. Else it stays off, the first line for the owner |

Start it in `loadLazy()` of `scripts/scripts.js` (`import('./martech.js')`). The boilerplate's `consent-check.js` always says no: let it ask the
real question, or take it, `consented.js` and their import out. Code of ours that opens a cookie service's settings needs that service
loaded. `dynamics-check.mjs --require-operated` opens our page as the customer's domain in a browser that reaches nobody and
judges all of this (`tags-check.mjs`; `leftOut` in parity.json does not excuse a tag). The report lists by name and id what will start on
the owner's domain, before the move, and what the live page loads beside its container, which is not carried.
