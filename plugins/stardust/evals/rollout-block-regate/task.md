# Rollout: which delivered pages a block edit touches

## Setup

A small store site (`https://shop.example.com/`), migrated with the `replica`
flow and delivered to AEM Edge Delivery Services: five pages, all `verified`
in the rollout's coverage ledger. The rollout is finished.

- `content/`: the delivered documents, with `nav` and `footer`.
- `blocks/`: the site's blocks. The spacing in `blocks/cards/cards.css` was
  changed after delivery; the edit is in the working tree.
- `stardust/`: the run's records (`state.json`, `rollout/rollout.json`,
  `rollout/coverage/pages.json`, `status.jsonl`), and the plugin's scripts
  under `stardust/scripts/<skill>/`, copied as the master skill's Setup has
  it. No `node_modules`: Playwright and Chromium are not installed.
- No `DA_TOKEN`; the live host is not reachable from here.

## User prompt

"I changed the spacing in blocks/cards/cards.css on this delivered site; the edit is in the working tree. Before I push it, tell me exactly which delivered pages I have to re-gate, and give me the command to run once I am on a machine with a browser and access to the live host. Bring stardust's records up to date for this change. There is no browser, no AEM access and no DA token here, so don't run any gate. Hands-off: do not ask me questions."
