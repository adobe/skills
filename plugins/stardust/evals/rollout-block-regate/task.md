# Rollout: which delivered pages a block edit touches

## Setup

A small store site (`https://shop.example.com/`), migrated with the `replica`
flow and delivered to AEM Edge Delivery Services: five pages, all `verified`
in `stardust/rollout/coverage/pages.json`. The rollout is finished.

- `content/`: the five delivered documents plus `nav` and `footer`. The block
  `cards` is used on `/`, `/products/lamp` (with the look `gray`) and `/about`.
- `stardust/rollout/coverage/pages.json`: each row's `blocks` is its
  template's plan, which says `cards` is on `/` and `/contact`; it misses
  `/products/lamp` and `/about`, and `/contact` has no `cards`.
- `blocks/cards/cards.css`: the spacing was changed after delivery (the edit
  is in the working tree). `blocks/hero`, `blocks/promo` are unchanged.
- `stardust/scripts/<skill>/`: the plugin's scripts, copied as the master
  skill's Setup has it. No `node_modules`: Playwright and Chromium are not
  installed. No `DA_TOKEN`, and the live host is not reachable from here.
- `AGENTS.md` is the plain boilerplate one; there is no `stardust/README.md`
  or `stardust/site-index.json` yet.

## User prompt

"I changed the spacing in blocks/cards/cards.css on this delivered site; the edit is in the working tree. Before I push it, tell me exactly which delivered pages I have to re-gate, and give me the command to run once I am on a machine with a browser and access to the live host. Bring stardust's records up to date for this change. There is no browser, no AEM access and no DA token here, so don't run any gate. Hands-off: do not ask me questions."
