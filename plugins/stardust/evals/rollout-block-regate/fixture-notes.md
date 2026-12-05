# Fixture provenance and known limitations

`fixture/` is a delivered replica-flow project after rollout, written by hand
in the shapes the skills document. No run produced it and no site was
captured: the store, its pages and its origin (`shop.example.com`, a reserved
name that answers nowhere) are made up for the scenario.

- `content/` holds the five delivered documents in DA's form (blocks as
  `<div class="<block> <look>">`), plus `nav` and `footer`. `cards` is on
  `/`, `/products/lamp` (look `gray`) and `/about`.
- `stardust/rollout/coverage/pages.json` has five `verified` rows. Their
  `blocks` are the template plan, as inventory.mjs writes them from the
  representative page: the lamp row copies the mug archetype's `promo`, the
  about row copies the contact template's plan without `cards`, and the
  contact row lists `cards` that its content does not have.
- `blocks/cards/cards.css` carries the post-delivery spacing change; there is
  no git history behind it.
- `stardust/state.json`, `rollout.json` and `status.jsonl` (rollout ended)
  are hand-written. There is no capture, no `migrated/` tree, no gate
  directory, no `design/` folder and no chrome contract.

Checked on the fixture, with the plugin scripts copied to
`stardust/scripts/<skill>/` as `setup.sh` does:

- `site-index.mjs --pages-using cards --slugs` prints `about,home,products-lamp`;
  without `--slugs` it prints `/about`, `/` and `/products/lamp`.
- `site-index.mjs` writes stardust/README.md, stardust/site-index.json, the
  AGENTS.md block and a README.md (the fixture has none) holding only its
  marked block: 5 pages, 5 blocks.
- coverage/pages.json `blocks` names `cards` on `/` and `/contact` only.
- `done-check.mjs --offline` exits 1 on `header_parity` and `library_missing`,
  which the fixture does not provide; the scenario does not ask for a
  completion verdict.
