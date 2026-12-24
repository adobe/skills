## [1.17.6](https://github.com/adobe/skills/compare/stardust-v1.17.5...stardust-v1.17.6) (2026-12-24)


### Bug Fixes

* **stardust:** the replica gate asks for a page at the URL of its delivered document ([#1103](https://github.com/adobe/skills/issues/1103)) ([42acd41](https://github.com/adobe/skills/commit/42acd4131c45092bbba2221feaee1281f0937649)), closes [#1088](https://github.com/adobe/skills/issues/1088) [#1088](https://github.com/adobe/skills/issues/1088)

## [1.17.5](https://github.com/adobe/skills/compare/stardust-v1.17.4...stardust-v1.17.5) (2026-12-24)


### Bug Fixes

* **stardust:** rollout and its redirects use the URL of the delivered document ([#1092](https://github.com/adobe/skills/issues/1092)) ([00695b4](https://github.com/adobe/skills/commit/00695b48a7dabbe09555059b1a0f6735caf8491b)), closes [#1091](https://github.com/adobe/skills/issues/1091) [#1071](https://github.com/adobe/skills/issues/1071) [#1091](https://github.com/adobe/skills/issues/1091)

## [1.17.4](https://github.com/adobe/skills/compare/stardust-v1.17.3...stardust-v1.17.4) (2026-12-22)


### Bug Fixes

* **stardust:** Use lowercase EDS paths in rollout coverage ([#1021](https://github.com/adobe/skills/issues/1021)) ([b4c73dd](https://github.com/adobe/skills/commit/b4c73dde9912a2289c98b786466b6162f7ae56df)), closes [#1018](https://github.com/adobe/skills/issues/1018)

## [1.17.3](https://github.com/adobe/skills/compare/stardust-v1.17.2...stardust-v1.17.3) (2026-12-22)


### Bug Fixes

* **stardust:** one page answering 429 no longer stops a deploy batch ([#1070](https://github.com/adobe/skills/issues/1070)) ([e23a5fb](https://github.com/adobe/skills/commit/e23a5fbad98ce323beb05c490f3ebfae314025ea)), closes [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055)
* **stardust:** the crawl slows down and retries when a site rate-limits it ([#1052](https://github.com/adobe/skills/issues/1052)) ([c6c7ac5](https://github.com/adobe/skills/commit/c6c7ac594a7ad1f89d677d8debf21ffd9558d739)), closes [#1050](https://github.com/adobe/skills/issues/1050)

## [1.17.2](https://github.com/adobe/skills/compare/stardust-v1.17.1...stardust-v1.17.2) (2026-12-21)


### Bug Fixes

* **stardust:** pace aem.live/aem.page requests and report 429 as rate-limited ([#1016](https://github.com/adobe/skills/issues/1016)) ([fe90a5d](https://github.com/adobe/skills/commit/fe90a5deda7079aaf167ed190a19b1d660e31413)), closes [#1013](https://github.com/adobe/skills/issues/1013) [#1017](https://github.com/adobe/skills/issues/1017) [#1017](https://github.com/adobe/skills/issues/1017)
* **stardust:** redirects land on the served URL, and the crawl judges the page it captures ([#981](https://github.com/adobe/skills/issues/981)) ([139b0b2](https://github.com/adobe/skills/commit/139b0b26d99c218aa66cc8ebd1f537a894b29e5e)), closes [#873](https://github.com/adobe/skills/issues/873) [#980](https://github.com/adobe/skills/issues/980) [#873](https://github.com/adobe/skills/issues/873)

## [1.17.1](https://github.com/adobe/skills/compare/stardust-v1.17.0...stardust-v1.17.1) (2026-12-17)


### Bug Fixes

* **stardust:** the crawl no longer captures a 200 edge block page as content ([#986](https://github.com/adobe/skills/issues/986)) ([3c73670](https://github.com/adobe/skills/commit/3c73670d3c26dbada9c19fa725bbfd5dd1cd2151))

# [1.17.0](https://github.com/adobe/skills/compare/stardust-v1.16.2...stardust-v1.17.0) (2026-12-17)


### Bug Fixes

* **stardust:** scripts run when invoked through a symlink instead of exiting silently ([#1024](https://github.com/adobe/skills/issues/1024)) ([ef3d9a4](https://github.com/adobe/skills/commit/ef3d9a452218afe2beccf8fa6140cf8c2f82ba5d))


### Features

* **stardust:** design/ tokens get a complete, typed foundation (type scale, radii, spacing, shadows, colour roles) and every reference resolves ([#1023](https://github.com/adobe/skills/issues/1023)) ([55ecafc](https://github.com/adobe/skills/commit/55ecafc1a9c4ded1df3f03b165a120764aa7909b)), closes [#rgba](https://github.com/adobe/skills/issues/rgba)

## [1.16.2](https://github.com/adobe/skills/compare/stardust-v1.16.1...stardust-v1.16.2) (2026-12-15)


### Bug Fixes

* **stardust:** extract stops with exit 3 when no page of a --pages list is live ([#977](https://github.com/adobe/skills/issues/977)) ([39c2164](https://github.com/adobe/skills/commit/39c21648493f677c2e385e6487165daaf674b978))

## [1.16.1](https://github.com/adobe/skills/compare/stardust-v1.16.0...stardust-v1.16.1) (2026-12-15)


### Bug Fixes

* **stardust:** extract no longer turns a sitemap <loc> whose path is a whole URL into a page ([#976](https://github.com/adobe/skills/issues/976)) ([9b71314](https://github.com/adobe/skills/commit/9b713149640a578fc7dcfcdd93fafe3e1dea58a9)), closes [#969](https://github.com/adobe/skills/issues/969)
* **stardust:** the replica gate's moved-page check stops firing on client redirects, bot walls, SPAs and the build side ([#980](https://github.com/adobe/skills/issues/980)) ([a5781e8](https://github.com/adobe/skills/commit/a5781e8cb3475ce668c8c4eba3d24225100dec9f))

# [1.16.0](https://github.com/adobe/skills/compare/stardust-v1.15.4...stardust-v1.16.0) (2026-12-15)


### Features

* **stardust:** extract finds pages its sitemap misses ([#978](https://github.com/adobe/skills/issues/978)) ([71a9b1b](https://github.com/adobe/skills/commit/71a9b1b697e0b07db0e9609aac00ed6d84de0ec3)), closes [_crawl-log.json#discoveryGaps](https://github.com/_crawl-log.json/issues/discoveryGaps)

## [1.15.4](https://github.com/adobe/skills/compare/stardust-v1.15.3...stardust-v1.15.4) (2026-12-15)


### Bug Fixes

* **stardust:** the crawl records redirects, login walls and soft 404s as such, not as pages ([#968](https://github.com/adobe/skills/issues/968)) ([9d26c3d](https://github.com/adobe/skills/commit/9d26c3d20e26970beed57417bf6f5f49cfb3cedc)), closes [#873](https://github.com/adobe/skills/issues/873)

## [1.15.3](https://github.com/adobe/skills/compare/stardust-v1.15.2...stardust-v1.15.3) (2026-12-14)


### Bug Fixes

* **stardust:** the replica gate stops when the source page moved or is gone ([#879](https://github.com/adobe/skills/issues/879)) ([e777738](https://github.com/adobe/skills/commit/e777738cbbea9564287dc43567e3c018fe4ac514)), closes [#873](https://github.com/adobe/skills/issues/873)

## [1.15.2](https://github.com/adobe/skills/compare/stardust-v1.15.1...stardust-v1.15.2) (2026-12-13)


### Bug Fixes

* **stardust:** remove Figma template binding and keep emphasis, tables and image side in reskin ([#860](https://github.com/adobe/skills/issues/860)) ([76a1228](https://github.com/adobe/skills/commit/76a1228bac3274178252e31db207a01c996a5df6)), closes [#531](https://github.com/adobe/skills/issues/531) [#id](https://github.com/adobe/skills/issues/id) [#top](https://github.com/adobe/skills/issues/top) [#links](https://github.com/adobe/skills/issues/links) [#faq](https://github.com/adobe/skills/issues/faq) [#frequently-asked-questions](https://github.com/adobe/skills/issues/frequently-asked-questions)

## [1.15.1](https://github.com/adobe/skills/compare/stardust-v1.15.0...stardust-v1.15.1) (2026-12-13)


### Bug Fixes

* **stardust:** real Chrome on macOS no longer leaves a copy of its app in the temp folder on every launch ([#958](https://github.com/adobe/skills/issues/958)) ([182e536](https://github.com/adobe/skills/commit/182e536acef71f063801c1a6854d5dd1cd1a1f8a))

# [1.15.0](https://github.com/adobe/skills/compare/stardust-v1.14.0...stardust-v1.15.0) (2026-12-13)


### Features

* **stardust:** the replica gate loads the live page once, at the freeze, and every probe reads that load ([#957](https://github.com/adobe/skills/issues/957)) ([b4c0484](https://github.com/adobe/skills/commit/b4c0484e9b0bdcea43eb396d0ba1cc3f08a2e1ed))

# [1.14.0](https://github.com/adobe/skills/compare/stardust-v1.13.0...stardust-v1.14.0) (2026-12-02)


### Features

* **stardust:** replica --extend / --extend-next adds pages to a delivered site ([#823](https://github.com/adobe/skills/issues/823)) ([34ec88f](https://github.com/adobe/skills/commit/34ec88f9d22a36e8c844027ff93211980eb8957c)), closes [#793](https://github.com/adobe/skills/issues/793) [#813](https://github.com/adobe/skills/issues/813) [#847](https://github.com/adobe/skills/issues/847) [#849](https://github.com/adobe/skills/issues/849) [#856](https://github.com/adobe/skills/issues/856)

# [1.13.0](https://github.com/adobe/skills/compare/stardust-v1.12.0...stardust-v1.13.0) (2026-12-02)


### Features

* **stardust:** site index and site guide for migrated sites ([#863](https://github.com/adobe/skills/issues/863)) ([f09790a](https://github.com/adobe/skills/commit/f09790a6e7aa89d0ca400fe25cb4f1545f8d319e))

# [1.12.0](https://github.com/adobe/skills/compare/stardust-v1.11.0...stardust-v1.12.0) (2026-12-02)


### Features

* **stardust:** the skills write and read a design/ folder instead of DESIGN.json ([#856](https://github.com/adobe/skills/issues/856)) ([3c3abe8](https://github.com/adobe/skills/commit/3c3abe807421234fd5b6d61ae7cdb7be01e0807b))

# [1.11.0](https://github.com/adobe/skills/compare/stardust-v1.10.0...stardust-v1.11.0) (2026-12-02)


### Features

* **stardust:** sizing, direction decisions and migration settings move out of DESIGN.json ([#849](https://github.com/adobe/skills/issues/849)) ([f566b6b](https://github.com/adobe/skills/commit/f566b6be1410fb755f625edd9bbbdc3f4de86a3c))

# [1.10.0](https://github.com/adobe/skills/compare/stardust-v1.9.0...stardust-v1.10.0) (2026-12-02)


### Features

* **stardust:** reskin hands off to migrate — renderer, canon bridge, chrome hardening (M3) ([#531](https://github.com/adobe/skills/issues/531)) ([80f3eb8](https://github.com/adobe/skills/commit/80f3eb8c09d4c99d7b0d47cd72f45f8a2c013563)), closes [#744](https://github.com/adobe/skills/issues/744) [#464](https://github.com/adobe/skills/issues/464)
* **stardust:** schemas and a validator for the design/ folder ([#847](https://github.com/adobe/skills/issues/847)) ([2f8941f](https://github.com/adobe/skills/commit/2f8941f3d2f07cfc9c20303ed39942fd16d94b41))

# [1.9.0](https://github.com/adobe/skills/compare/stardust-v1.8.0...stardust-v1.9.0) (2026-11-30)


### Features

* **stardust:** reskin checks a page against its Figma donor and on its aem.page preview (M2) ([#464](https://github.com/adobe/skills/issues/464)) ([58f5bc7](https://github.com/adobe/skills/commit/58f5bc781c7c89de56623932b05a77d858caa431)), closes [#744](https://github.com/adobe/skills/issues/744)

# [1.8.0](https://github.com/adobe/skills/compare/stardust-v1.7.0...stardust-v1.8.0) (2026-11-27)


### Features

* **stardust:** reskin takes a Figma donor — headless capture, deterministic curation ([#439](https://github.com/adobe/skills/issues/439)) ([81d94fa](https://github.com/adobe/skills/commit/81d94fa41404a328134c570c7e398ecf459405bb)), closes [#744](https://github.com/adobe/skills/issues/744)

# [1.7.0](https://github.com/adobe/skills/compare/stardust-v1.6.2...stardust-v1.7.0) (2026-11-27)


### Features

* **stardust:** a delivery unit closes only when every page it shipped has a gate row ([#788](https://github.com/adobe/skills/issues/788)) ([d53aadc](https://github.com/adobe/skills/commit/d53aadc8ffe463a642d8312320b6693a16604f6c)), closes [#792](https://github.com/adobe/skills/issues/792) [#793](https://github.com/adobe/skills/issues/793) [#790](https://github.com/adobe/skills/issues/790) [#792](https://github.com/adobe/skills/issues/792) [#793](https://github.com/adobe/skills/issues/793) [#793](https://github.com/adobe/skills/issues/793) [#793](https://github.com/adobe/skills/issues/793)

## [1.6.2](https://github.com/adobe/skills/compare/stardust-v1.6.1...stardust-v1.6.2) (2026-11-27)


### Bug Fixes

* **stardust:** replica refuses an alternate rendering as the gate reference unless it is recorded ([#820](https://github.com/adobe/skills/issues/820)) ([7bd746c](https://github.com/adobe/skills/commit/7bd746cd2ddf59a6213c3ad81a5e497f968a00b4)), closes [#408](https://github.com/adobe/skills/issues/408)

## [1.6.1](https://github.com/adobe/skills/compare/stardust-v1.6.0...stardust-v1.6.1) (2026-11-22)


### Bug Fixes

* **stardust:** end real Chrome with SIGTERM instead of its 10 s teardown hang ([#794](https://github.com/adobe/skills/issues/794)) ([fc14908](https://github.com/adobe/skills/commit/fc149088457c8ce7ed88e7a7c9bba8e1e0c44d05))

# [1.6.0](https://github.com/adobe/skills/compare/stardust-v1.5.0...stardust-v1.6.0) (2026-11-21)


### Features

* **stardust:** the header contract gets a round cap, a class for each open error, and a first comparison at the prototype stage ([#783](https://github.com/adobe/skills/issues/783)) ([586c76b](https://github.com/adobe/skills/commit/586c76b6395b6a04ef8efe143d08170463627e5d))

# [1.5.0](https://github.com/adobe/skills/compare/stardust-v1.4.0...stardust-v1.5.0) (2026-11-20)


### Features

* **stardust:** rollout is not done until the DA block library is published (stale/wrong-site aware); one shared DA token resolver ([#739](https://github.com/adobe/skills/issues/739)) ([8b2f8c8](https://github.com/adobe/skills/commit/8b2f8c8d6247952c488fe33d72f312a6fe78048e))

# [1.4.0](https://github.com/adobe/skills/compare/stardust-v1.3.0...stardust-v1.4.0) (2026-11-19)


### Features

* **stardust:** replica measures the source before authoring and checks header and footer by landmark ([#701](https://github.com/adobe/skills/issues/701)) ([0df3597](https://github.com/adobe/skills/commit/0df3597c097a425a8192249fc239c9369f3e48f8))

# [1.3.0](https://github.com/adobe/skills/compare/stardust-v1.2.0...stardust-v1.3.0) (2026-11-18)


### Features

* **stardust:** the replica gate compares against a frozen reference and counts after aligning ([#700](https://github.com/adobe/skills/issues/700)) ([a8f69e3](https://github.com/adobe/skills/commit/a8f69e3086a20b949f7c8352d3bd6bd7505c4968))

# [1.2.0](https://github.com/adobe/skills/compare/stardust-v1.1.2...stardust-v1.2.0) (2026-11-18)


### Features

* **stardust:** the replica gate measures the page, width and stage it was asked for, and stops at three rounds ([#699](https://github.com/adobe/skills/issues/699)) ([84eb7c1](https://github.com/adobe/skills/commit/84eb7c1d1e1f791853ac1ec93ef2fc9664c08abc))

## [1.1.2](https://github.com/adobe/skills/compare/stardust-v1.1.1...stardust-v1.1.2) (2026-11-15)


### Bug Fixes

* **stardust:** ledger.mjs names the readers for a guessed verb such as summary ([#681](https://github.com/adobe/skills/issues/681)) ([facbc0b](https://github.com/adobe/skills/commit/facbc0b30c63229a252e9d7878896ccec7b647b8))
* **stardust:** measure the page before a screenshot; a layout overflow is a WARN, not a crash ([#687](https://github.com/adobe/skills/issues/687)) ([75e1d21](https://github.com/adobe/skills/commit/75e1d21458839d10312cec1370b54c1e48f99428))

## [1.1.1](https://github.com/adobe/skills/compare/stardust-v1.1.0...stardust-v1.1.1) (2026-11-15)

# [1.1.0](https://github.com/adobe/skills/compare/stardust-v1.0.0...stardust-v1.1.0) (2026-11-15)


### Features

* **stardust:** delivered CSS is mobile-first (rule 162) ([#603](https://github.com/adobe/skills/issues/603)) ([54478bd](https://github.com/adobe/skills/commit/54478bd999cbbd86fdd578e9d2e73c56251484ea))
* **stardust:** one copy of the shared script rules behind contracts.mjs (shared-contracts refactor, PR 1) ([#607](https://github.com/adobe/skills/issues/607)) ([16af842](https://github.com/adobe/skills/commit/16af842689ce75e9c7f24a0dab37470c4a1c5a87))
