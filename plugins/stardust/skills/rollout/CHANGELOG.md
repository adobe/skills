## [1.7.9](https://github.com/adobe/skills/compare/rollout-v1.7.8...rollout-v1.7.9) (2026-12-24)


### Bug Fixes

* **stardust:** the replica gate asks for a page at the URL of its delivered document ([#1103](https://github.com/adobe/skills/issues/1103)) ([42acd41](https://github.com/adobe/skills/commit/42acd4131c45092bbba2221feaee1281f0937649)), closes [#1088](https://github.com/adobe/skills/issues/1088) [#1088](https://github.com/adobe/skills/issues/1088)

## [1.7.8](https://github.com/adobe/skills/compare/rollout-v1.7.7...rollout-v1.7.8) (2026-12-24)


### Bug Fixes

* **stardust:** rollout and its redirects use the URL of the delivered document ([#1092](https://github.com/adobe/skills/issues/1092)) ([00695b4](https://github.com/adobe/skills/commit/00695b48a7dabbe09555059b1a0f6735caf8491b)), closes [#1091](https://github.com/adobe/skills/issues/1091) [#1071](https://github.com/adobe/skills/issues/1071) [#1091](https://github.com/adobe/skills/issues/1091)

## [1.7.7](https://github.com/adobe/skills/compare/rollout-v1.7.6...rollout-v1.7.7) (2026-12-23)


### Bug Fixes

* **stardust:** seeded redirects go to the URL each page is served at ([#1071](https://github.com/adobe/skills/issues/1071)) ([57d2783](https://github.com/adobe/skills/commit/57d2783fdf14b81cccc49f022ee91b63df0937e5))

## [1.7.6](https://github.com/adobe/skills/compare/rollout-v1.7.5...rollout-v1.7.6) (2026-12-22)


### Bug Fixes

* **stardust:** Use lowercase EDS paths in rollout coverage ([#1021](https://github.com/adobe/skills/issues/1021)) ([b4c73dd](https://github.com/adobe/skills/commit/b4c73dde9912a2289c98b786466b6162f7ae56df)), closes [#1018](https://github.com/adobe/skills/issues/1018)

## [1.7.5](https://github.com/adobe/skills/compare/rollout-v1.7.4...rollout-v1.7.5) (2026-12-22)


### Bug Fixes

* **stardust:** one page answering 429 no longer stops a deploy batch ([#1070](https://github.com/adobe/skills/issues/1070)) ([e23a5fb](https://github.com/adobe/skills/commit/e23a5fbad98ce323beb05c490f3ebfae314025ea)), closes [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055)

## [1.7.4](https://github.com/adobe/skills/compare/rollout-v1.7.3...rollout-v1.7.4) (2026-12-21)


### Bug Fixes

* **stardust:** pace aem.live/aem.page requests and report 429 as rate-limited ([#1016](https://github.com/adobe/skills/issues/1016)) ([fe90a5d](https://github.com/adobe/skills/commit/fe90a5deda7079aaf167ed190a19b1d660e31413)), closes [#1013](https://github.com/adobe/skills/issues/1013) [#1017](https://github.com/adobe/skills/issues/1017) [#1017](https://github.com/adobe/skills/issues/1017)

## [1.7.3](https://github.com/adobe/skills/compare/rollout-v1.7.2...rollout-v1.7.3) (2026-12-21)


### Bug Fixes

* **stardust:** redirects land on the served URL, and the crawl judges the page it captures ([#981](https://github.com/adobe/skills/issues/981)) ([139b0b2](https://github.com/adobe/skills/commit/139b0b26d99c218aa66cc8ebd1f537a894b29e5e)), closes [#873](https://github.com/adobe/skills/issues/873) [#980](https://github.com/adobe/skills/issues/980) [#873](https://github.com/adobe/skills/issues/873)

## [1.7.2](https://github.com/adobe/skills/compare/rollout-v1.7.1...rollout-v1.7.2) (2026-12-17)


### Bug Fixes

* **stardust:** scripts run when invoked through a symlink instead of exiting silently ([#1024](https://github.com/adobe/skills/issues/1024)) ([ef3d9a4](https://github.com/adobe/skills/commit/ef3d9a452218afe2beccf8fa6140cf8c2f82ba5d))

## [1.7.1](https://github.com/adobe/skills/compare/rollout-v1.7.0...rollout-v1.7.1) (2026-12-15)


### Bug Fixes

* **stardust:** the crawl records redirects, login walls and soft 404s as such, not as pages ([#968](https://github.com/adobe/skills/issues/968)) ([9d26c3d](https://github.com/adobe/skills/commit/9d26c3d20e26970beed57417bf6f5f49cfb3cedc)), closes [#873](https://github.com/adobe/skills/issues/873)

# [1.7.0](https://github.com/adobe/skills/compare/rollout-v1.6.0...rollout-v1.7.0) (2026-12-02)


### Features

* **stardust:** replica --extend / --extend-next adds pages to a delivered site ([#823](https://github.com/adobe/skills/issues/823)) ([34ec88f](https://github.com/adobe/skills/commit/34ec88f9d22a36e8c844027ff93211980eb8957c)), closes [#793](https://github.com/adobe/skills/issues/793) [#813](https://github.com/adobe/skills/issues/813) [#847](https://github.com/adobe/skills/issues/847) [#849](https://github.com/adobe/skills/issues/849) [#856](https://github.com/adobe/skills/issues/856)

# [1.6.0](https://github.com/adobe/skills/compare/rollout-v1.5.0...rollout-v1.6.0) (2026-12-02)


### Features

* **stardust:** site index and site guide for migrated sites ([#863](https://github.com/adobe/skills/issues/863)) ([f09790a](https://github.com/adobe/skills/commit/f09790a6e7aa89d0ca400fe25cb4f1545f8d319e))

# [1.5.0](https://github.com/adobe/skills/compare/rollout-v1.4.1...rollout-v1.5.0) (2026-12-02)


### Features

* **stardust:** reskin hands off to migrate — renderer, canon bridge, chrome hardening (M3) ([#531](https://github.com/adobe/skills/issues/531)) ([80f3eb8](https://github.com/adobe/skills/commit/80f3eb8c09d4c99d7b0d47cd72f45f8a2c013563)), closes [#744](https://github.com/adobe/skills/issues/744) [#464](https://github.com/adobe/skills/issues/464)
* **stardust:** the skills write and read a design/ folder instead of DESIGN.json ([#856](https://github.com/adobe/skills/issues/856)) ([3c3abe8](https://github.com/adobe/skills/commit/3c3abe807421234fd5b6d61ae7cdb7be01e0807b))

## [1.4.1](https://github.com/adobe/skills/compare/rollout-v1.4.0...rollout-v1.4.1) (2026-11-21)


### Bug Fixes

* **stardust:** rollout no longer marks pages failed for gate captures that never happened ([#787](https://github.com/adobe/skills/issues/787)) ([e430c89](https://github.com/adobe/skills/commit/e430c891d1976183ec0e1789f1826f4f124c3910))

# [1.4.0](https://github.com/adobe/skills/compare/rollout-v1.3.2...rollout-v1.4.0) (2026-11-21)


### Features

* **stardust:** the header contract gets a round cap, a class for each open error, and a first comparison at the prototype stage ([#783](https://github.com/adobe/skills/issues/783)) ([586c76b](https://github.com/adobe/skills/commit/586c76b6395b6a04ef8efe143d08170463627e5d))

## [1.3.2](https://github.com/adobe/skills/compare/rollout-v1.3.1...rollout-v1.3.2) (2026-11-21)


### Bug Fixes

* **stardust:** the replica gate says when a page had no unit family and the repeated-unit check did not run ([#781](https://github.com/adobe/skills/issues/781)) ([5456c48](https://github.com/adobe/skills/commit/5456c48a8a903f3a91767538cc102f5862003895))

## [1.3.1](https://github.com/adobe/skills/compare/rollout-v1.3.0...rollout-v1.3.1) (2026-11-21)

# [1.3.0](https://github.com/adobe/skills/compare/rollout-v1.2.1...rollout-v1.3.0) (2026-11-20)


### Features

* **stardust:** rollout is not done until the DA block library is published (stale/wrong-site aware); one shared DA token resolver ([#739](https://github.com/adobe/skills/issues/739)) ([8b2f8c8](https://github.com/adobe/skills/commit/8b2f8c8d6247952c488fe33d72f312a6fe78048e))

## [1.2.1](https://github.com/adobe/skills/compare/rollout-v1.2.0...rollout-v1.2.1) (2026-11-20)


### Bug Fixes

* **stardust:** qa-gate units by order, build-harness creates out dir, rollout inventory and widget fixes ([#744](https://github.com/adobe/skills/issues/744)) ([e3752d1](https://github.com/adobe/skills/commit/e3752d1ca6a900ed15d41fe34ec92d8065aa90a8)), closes [#464](https://github.com/adobe/skills/issues/464) [#531](https://github.com/adobe/skills/issues/531) [#464](https://github.com/adobe/skills/issues/464)

# [1.2.0](https://github.com/adobe/skills/compare/rollout-v1.1.0...rollout-v1.2.0) (2026-11-19)


### Features

* **stardust:** replica measures the source before authoring and checks header and footer by landmark ([#701](https://github.com/adobe/skills/issues/701)) ([0df3597](https://github.com/adobe/skills/commit/0df3597c097a425a8192249fc239c9369f3e48f8))

# [1.1.0](https://github.com/adobe/skills/compare/rollout-v1.0.0...rollout-v1.1.0) (2026-11-16)


### Bug Fixes

* **stardust:** a gate override waives only the criteria it names, and the unit cache knows its width ([#704](https://github.com/adobe/skills/issues/704)) ([aac23ef](https://github.com/adobe/skills/commit/aac23ef68e050294d8fa035c7b3c4a444af2cb19))


### Features

* **stardust:** one copy of the shared script rules behind contracts.mjs (shared-contracts refactor, PR 1) ([#607](https://github.com/adobe/skills/issues/607)) ([16af842](https://github.com/adobe/skills/commit/16af842689ce75e9c7f24a0dab37470c4a1c5a87))
