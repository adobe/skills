## [1.17.1](https://github.com/adobe/skills/compare/replica-v1.17.0...replica-v1.17.1) (2026-12-24)


### Bug Fixes

* **stardust:** the replica gate asks for a page at the URL of its delivered document ([#1103](https://github.com/adobe/skills/issues/1103)) ([42acd41](https://github.com/adobe/skills/commit/42acd4131c45092bbba2221feaee1281f0937649)), closes [#1088](https://github.com/adobe/skills/issues/1088) [#1088](https://github.com/adobe/skills/issues/1088)

# [1.17.0](https://github.com/adobe/skills/compare/replica-v1.16.3...replica-v1.17.0) (2026-12-23)


### Features

* **stardust:** an extend pass can deliver a page a redirect led the crawl to ([#1074](https://github.com/adobe/skills/issues/1074)) ([32116e1](https://github.com/adobe/skills/commit/32116e1b5dbd0bf13db958db0432af96a1cb16b5))

## [1.16.3](https://github.com/adobe/skills/compare/replica-v1.16.2...replica-v1.16.3) (2026-12-22)


### Bug Fixes

* **stardust:** Use lowercase EDS paths in rollout coverage ([#1021](https://github.com/adobe/skills/issues/1021)) ([b4c73dd](https://github.com/adobe/skills/commit/b4c73dde9912a2289c98b786466b6162f7ae56df)), closes [#1018](https://github.com/adobe/skills/issues/1018)

## [1.16.2](https://github.com/adobe/skills/compare/replica-v1.16.1...replica-v1.16.2) (2026-12-22)


### Bug Fixes

* **stardust:** one page answering 429 no longer stops a deploy batch ([#1070](https://github.com/adobe/skills/issues/1070)) ([e23a5fb](https://github.com/adobe/skills/commit/e23a5fbad98ce323beb05c490f3ebfae314025ea)), closes [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055)

## [1.16.1](https://github.com/adobe/skills/compare/replica-v1.16.0...replica-v1.16.1) (2026-12-21)


### Bug Fixes

* **stardust:** pace aem.live/aem.page requests and report 429 as rate-limited ([#1016](https://github.com/adobe/skills/issues/1016)) ([fe90a5d](https://github.com/adobe/skills/commit/fe90a5deda7079aaf167ed190a19b1d660e31413)), closes [#1013](https://github.com/adobe/skills/issues/1013) [#1017](https://github.com/adobe/skills/issues/1017) [#1017](https://github.com/adobe/skills/issues/1017)

# [1.16.0](https://github.com/adobe/skills/compare/replica-v1.15.3...replica-v1.16.0) (2026-12-17)


### Bug Fixes

* **stardust:** scripts run when invoked through a symlink instead of exiting silently ([#1024](https://github.com/adobe/skills/issues/1024)) ([ef3d9a4](https://github.com/adobe/skills/commit/ef3d9a452218afe2beccf8fa6140cf8c2f82ba5d))


### Features

* **stardust:** design/ tokens get a complete, typed foundation (type scale, radii, spacing, shadows, colour roles) and every reference resolves ([#1023](https://github.com/adobe/skills/issues/1023)) ([55ecafc](https://github.com/adobe/skills/commit/55ecafc1a9c4ded1df3f03b165a120764aa7909b)), closes [#rgba](https://github.com/adobe/skills/issues/rgba)

## [1.15.3](https://github.com/adobe/skills/compare/replica-v1.15.2...replica-v1.15.3) (2026-12-15)


### Bug Fixes

* **stardust:** extract stops with exit 3 when no page of a --pages list is live ([#977](https://github.com/adobe/skills/issues/977)) ([39c2164](https://github.com/adobe/skills/commit/39c21648493f677c2e385e6487165daaf674b978))

## [1.15.2](https://github.com/adobe/skills/compare/replica-v1.15.1...replica-v1.15.2) (2026-12-15)


### Bug Fixes

* **stardust:** the replica gate's moved-page check stops firing on client redirects, bot walls, SPAs and the build side ([#980](https://github.com/adobe/skills/issues/980)) ([a5781e8](https://github.com/adobe/skills/commit/a5781e8cb3475ce668c8c4eba3d24225100dec9f))

## [1.15.1](https://github.com/adobe/skills/compare/replica-v1.15.0...replica-v1.15.1) (2026-12-14)


### Bug Fixes

* **stardust:** the replica gate stops when the source page moved or is gone ([#879](https://github.com/adobe/skills/issues/879)) ([e777738](https://github.com/adobe/skills/commit/e777738cbbea9564287dc43567e3c018fe4ac514)), closes [#873](https://github.com/adobe/skills/issues/873)

# [1.15.0](https://github.com/adobe/skills/compare/replica-v1.14.1...replica-v1.15.0) (2026-12-13)


### Features

* **stardust:** the replica gate loads the live page once, at the freeze, and every probe reads that load ([#957](https://github.com/adobe/skills/issues/957)) ([b4c0484](https://github.com/adobe/skills/commit/b4c0484e9b0bdcea43eb396d0ba1cc3f08a2e1ed))

## [1.14.1](https://github.com/adobe/skills/compare/replica-v1.14.0...replica-v1.14.1) (2026-12-11)


### Bug Fixes

* **stardust:** keep a pinned scroll stage in the stitched reference ([#949](https://github.com/adobe/skills/issues/949)) ([acb2fa7](https://github.com/adobe/skills/commit/acb2fa7e5da35db1d5309aef8f92014096f36bc6))

# [1.14.0](https://github.com/adobe/skills/compare/replica-v1.13.0...replica-v1.14.0) (2026-12-02)


### Features

* **stardust:** replica --extend / --extend-next adds pages to a delivered site ([#823](https://github.com/adobe/skills/issues/823)) ([34ec88f](https://github.com/adobe/skills/commit/34ec88f9d22a36e8c844027ff93211980eb8957c)), closes [#793](https://github.com/adobe/skills/issues/793) [#813](https://github.com/adobe/skills/issues/813) [#847](https://github.com/adobe/skills/issues/847) [#849](https://github.com/adobe/skills/issues/849) [#856](https://github.com/adobe/skills/issues/856)

# [1.13.0](https://github.com/adobe/skills/compare/replica-v1.12.0...replica-v1.13.0) (2026-12-02)


### Features

* **stardust:** site index and site guide for migrated sites ([#863](https://github.com/adobe/skills/issues/863)) ([f09790a](https://github.com/adobe/skills/commit/f09790a6e7aa89d0ca400fe25cb4f1545f8d319e))

# [1.12.0](https://github.com/adobe/skills/compare/replica-v1.11.0...replica-v1.12.0) (2026-12-02)


### Features

* **stardust:** the skills write and read a design/ folder instead of DESIGN.json ([#856](https://github.com/adobe/skills/issues/856)) ([3c3abe8](https://github.com/adobe/skills/commit/3c3abe807421234fd5b6d61ae7cdb7be01e0807b))

# [1.11.0](https://github.com/adobe/skills/compare/replica-v1.10.0...replica-v1.11.0) (2026-12-02)


### Features

* **stardust:** reskin hands off to migrate — renderer, canon bridge, chrome hardening (M3) ([#531](https://github.com/adobe/skills/issues/531)) ([80f3eb8](https://github.com/adobe/skills/commit/80f3eb8c09d4c99d7b0d47cd72f45f8a2c013563)), closes [#744](https://github.com/adobe/skills/issues/744) [#464](https://github.com/adobe/skills/issues/464)
* **stardust:** sizing, direction decisions and migration settings move out of DESIGN.json ([#849](https://github.com/adobe/skills/issues/849)) ([f566b6b](https://github.com/adobe/skills/commit/f566b6be1410fb755f625edd9bbbdc3f4de86a3c))

# [1.10.0](https://github.com/adobe/skills/compare/replica-v1.9.0...replica-v1.10.0) (2026-11-30)


### Features

* **stardust:** reskin checks a page against its Figma donor and on its aem.page preview (M2) ([#464](https://github.com/adobe/skills/issues/464)) ([58f5bc7](https://github.com/adobe/skills/commit/58f5bc781c7c89de56623932b05a77d858caa431)), closes [#744](https://github.com/adobe/skills/issues/744)

# [1.9.0](https://github.com/adobe/skills/compare/replica-v1.8.6...replica-v1.9.0) (2026-11-27)


### Features

* **stardust:** a delivery unit closes only when every page it shipped has a gate row ([#788](https://github.com/adobe/skills/issues/788)) ([d53aadc](https://github.com/adobe/skills/commit/d53aadc8ffe463a642d8312320b6693a16604f6c)), closes [#792](https://github.com/adobe/skills/issues/792) [#793](https://github.com/adobe/skills/issues/793) [#790](https://github.com/adobe/skills/issues/790) [#792](https://github.com/adobe/skills/issues/792) [#793](https://github.com/adobe/skills/issues/793) [#793](https://github.com/adobe/skills/issues/793) [#793](https://github.com/adobe/skills/issues/793)

## [1.8.6](https://github.com/adobe/skills/compare/replica-v1.8.5...replica-v1.8.6) (2026-11-27)


### Bug Fixes

* **stardust:** replica refuses an alternate rendering as the gate reference unless it is recorded ([#820](https://github.com/adobe/skills/issues/820)) ([7bd746c](https://github.com/adobe/skills/commit/7bd746cd2ddf59a6213c3ad81a5e497f968a00b4)), closes [#408](https://github.com/adobe/skills/issues/408)

## [1.8.5](https://github.com/adobe/skills/compare/replica-v1.8.4...replica-v1.8.5) (2026-11-25)


### Bug Fixes

* **stardust:** the all-pages gate runs one recorded unit per width, with a deadline sized to its roster ([#821](https://github.com/adobe/skills/issues/821)) ([d0e4c34](https://github.com/adobe/skills/commit/d0e4c34bbbc059de2eb9840064a0ad3f8b3e98cd))

## [1.8.4](https://github.com/adobe/skills/compare/replica-v1.8.3...replica-v1.8.4) (2026-11-24)


### Bug Fixes

* **stardust:** breakpoint-lint reads not followed by extra whitespace correctly ([#728](https://github.com/adobe/skills/issues/728)) ([ebeca8c](https://github.com/adobe/skills/commit/ebeca8ce731c8d1cb9864af4eea922108118092e)), closes [#688](https://github.com/adobe/skills/issues/688)

## [1.8.3](https://github.com/adobe/skills/compare/replica-v1.8.2...replica-v1.8.3) (2026-11-23)


### Bug Fixes

* **stardust:** a recorded gate pass is the whole verdict, written per page and reused only while the page's inputs are unchanged ([#793](https://github.com/adobe/skills/issues/793)) ([38a3255](https://github.com/adobe/skills/commit/38a3255c81ec76be0d63ddce5a324795d58650cf))

## [1.8.2](https://github.com/adobe/skills/compare/replica-v1.8.1...replica-v1.8.2) (2026-11-23)


### Bug Fixes

* **stardust:** the all-pages gate runs a page's probes beside its captures, inside one browser budget per job ([#792](https://github.com/adobe/skills/issues/792)) ([fede929](https://github.com/adobe/skills/commit/fede92993e633b33b86213f767385274b4d4ef6f))

## [1.8.1](https://github.com/adobe/skills/compare/replica-v1.8.0...replica-v1.8.1) (2026-11-23)


### Bug Fixes

* **stardust:** the roster gate judges offsets with the height tolerance, so pages inside the pixel bar stop failing on small shifts ([#790](https://github.com/adobe/skills/issues/790)) ([50de2af](https://github.com/adobe/skills/commit/50de2afe042861b295af64cc4c68e86255caed54))

# [1.8.0](https://github.com/adobe/skills/compare/replica-v1.7.0...replica-v1.8.0) (2026-11-21)


### Features

* **stardust:** the replica gates hold autoplay timers by default ([#785](https://github.com/adobe/skills/issues/785)) ([9fa3322](https://github.com/adobe/skills/commit/9fa332238e7849efbe3f0cb2e5f05cce8e5e2799))

# [1.7.0](https://github.com/adobe/skills/compare/replica-v1.6.1...replica-v1.7.0) (2026-11-21)


### Features

* **stardust:** the header contract gets a round cap, a class for each open error, and a first comparison at the prototype stage ([#783](https://github.com/adobe/skills/issues/783)) ([586c76b](https://github.com/adobe/skills/commit/586c76b6395b6a04ef8efe143d08170463627e5d))

## [1.6.1](https://github.com/adobe/skills/compare/replica-v1.6.0...replica-v1.6.1) (2026-11-21)


### Bug Fixes

* **stardust:** the replica gate says when a page had no unit family and the repeated-unit check did not run ([#781](https://github.com/adobe/skills/issues/781)) ([5456c48](https://github.com/adobe/skills/commit/5456c48a8a903f3a91767538cc102f5862003895))

# [1.6.0](https://github.com/adobe/skills/compare/replica-v1.5.2...replica-v1.6.0) (2026-11-21)


### Bug Fixes

* **stardust:** the unit check treats an element clipped on both sides as parity, counts a pushed row once, and names a selector error ([#766](https://github.com/adobe/skills/issues/766)) ([267c9dc](https://github.com/adobe/skills/commit/267c9dc360f1d0b11e30bbbed15782c11b8c4c99))


### Features

* **stardust:** a capture can hold autoplay timers, and the reference says when a page changes on its own ([#780](https://github.com/adobe/skills/issues/780)) ([d15a206](https://github.com/adobe/skills/commit/d15a206ba45ef7303fcd398375d794e85d619b91))

## [1.5.2](https://github.com/adobe/skills/compare/replica-v1.5.1...replica-v1.5.2) (2026-11-20)


### Bug Fixes

* **stardust:** source-spec sees what holds its place while scrolling and how images are cut ([#757](https://github.com/adobe/skills/issues/757)) ([0fbd108](https://github.com/adobe/skills/commit/0fbd108db57259d2c8da0cbb81763f26739c92a8))

## [1.5.1](https://github.com/adobe/skills/compare/replica-v1.5.0...replica-v1.5.1) (2026-11-20)

# [1.5.0](https://github.com/adobe/skills/compare/replica-v1.4.1...replica-v1.5.0) (2026-11-20)


### Features

* **stardust:** rollout is not done until the DA block library is published (stale/wrong-site aware); one shared DA token resolver ([#739](https://github.com/adobe/skills/issues/739)) ([8b2f8c8](https://github.com/adobe/skills/commit/8b2f8c8d6247952c488fe33d72f312a6fe78048e))

## [1.4.1](https://github.com/adobe/skills/compare/replica-v1.4.0...replica-v1.4.1) (2026-11-20)

# [1.4.0](https://github.com/adobe/skills/compare/replica-v1.3.0...replica-v1.4.0) (2026-11-19)


### Features

* **stardust:** replica measures the source before authoring and checks header and footer by landmark ([#701](https://github.com/adobe/skills/issues/701)) ([0df3597](https://github.com/adobe/skills/commit/0df3597c097a425a8192249fc239c9369f3e48f8))

# [1.3.0](https://github.com/adobe/skills/compare/replica-v1.2.0...replica-v1.3.0) (2026-11-18)


### Features

* **stardust:** the replica gate compares against a frozen reference and counts after aligning ([#700](https://github.com/adobe/skills/issues/700)) ([a8f69e3](https://github.com/adobe/skills/commit/a8f69e3086a20b949f7c8352d3bd6bd7505c4968))

# [1.2.0](https://github.com/adobe/skills/compare/replica-v1.1.2...replica-v1.2.0) (2026-11-18)


### Features

* **stardust:** the replica gate measures the page, width and stage it was asked for, and stops at three rounds ([#699](https://github.com/adobe/skills/issues/699)) ([84eb7c1](https://github.com/adobe/skills/commit/84eb7c1d1e1f791853ac1ec93ef2fc9664c08abc))

## [1.1.2](https://github.com/adobe/skills/compare/replica-v1.1.1...replica-v1.1.2) (2026-11-16)


### Bug Fixes

* **stardust:** a gate override waives only the criteria it names, and the unit cache knows its width ([#704](https://github.com/adobe/skills/issues/704)) ([aac23ef](https://github.com/adobe/skills/commit/aac23ef68e050294d8fa035c7b3c4a444af2cb19))
* **stardust:** measure the page before a screenshot; a layout overflow is a WARN, not a crash ([#687](https://github.com/adobe/skills/issues/687)) ([75e1d21](https://github.com/adobe/skills/commit/75e1d21458839d10312cec1370b54c1e48f99428))
* **stardust:** mobile-first checks take a project's own breakpoint steps ([#682](https://github.com/adobe/skills/issues/682)) ([b761eee](https://github.com/adobe/skills/commit/b761eee55d938ae54610296359ec32f4a0cd356d))

## [1.1.1](https://github.com/adobe/skills/compare/replica-v1.1.0...replica-v1.1.1) (2026-11-15)


### Bug Fixes

* **stardust:** breakpoint-lint fails a missing --dirs file and negated desktop-first queries ([#677](https://github.com/adobe/skills/issues/677)) ([8dda267](https://github.com/adobe/skills/commit/8dda26746899a082dad4cfa3acf1736335064a8c))

# [1.1.0](https://github.com/adobe/skills/compare/replica-v1.0.0...replica-v1.1.0) (2026-11-15)


### Features

* **stardust:** delivered CSS is mobile-first (rule 162) ([#603](https://github.com/adobe/skills/issues/603)) ([54478bd](https://github.com/adobe/skills/commit/54478bd999cbbd86fdd578e9d2e73c56251484ea))
* **stardust:** one copy of the shared script rules behind contracts.mjs (shared-contracts refactor, PR 1) ([#607](https://github.com/adobe/skills/issues/607)) ([16af842](https://github.com/adobe/skills/commit/16af842689ce75e9c7f24a0dab37470c4a1c5a87))
