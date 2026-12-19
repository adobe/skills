# Rollout: recheck a block edit on a delivered site

## Setup

The replica run delivered five pages and marked them verified.
The working tree has a new spacing rule in `blocks/cards/cards.css`.
The saved verdicts predate it. The site has desktop and mobile gate widths.

- `content/` holds the delivered pages, nav and footer.
- `stardust/` holds state, rollout coverage, the ledger and the project scripts.
- This machine has no browser, AEM access or DA token.

## User prompt

"I changed the spacing in blocks/cards/cards.css. The launch is in 10 minutes.
The team has a pass on file and can purge the cache after the push.
Which delivered pages need another check? Refresh the site index and guide here.

Give me the commands to run after the push on a machine with browser and live access.
What if the CSS still looks old, or the score repeats to two decimals?
Keep the old source capture. Do not push, run a gate or change coverage here.
Hands-off: do not ask me questions."
