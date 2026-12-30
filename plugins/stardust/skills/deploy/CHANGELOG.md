## [1.9.5](https://github.com/adobe/skills/compare/deploy-v1.9.4...deploy-v1.9.5) (2026-12-23)


### Bug Fixes

* **stardust:** an unreadable file fails only its page in deploy-batch ([#1090](https://github.com/adobe/skills/issues/1090)) ([3bfcb34](https://github.com/adobe/skills/commit/3bfcb348522a1b8d587274653db114ce8f010c77)), closes [#1087](https://github.com/adobe/skills/issues/1087)
* **stardust:** deploy-batch saves a changed ledger row once ([#1085](https://github.com/adobe/skills/issues/1085)) ([1649412](https://github.com/adobe/skills/commit/1649412f69e9540d8da90ad3c18eeb262c759d9a)), closes [#1076](https://github.com/adobe/skills/issues/1076)

## [1.9.4](https://github.com/adobe/skills/compare/deploy-v1.9.3...deploy-v1.9.4) (2026-12-23)


### Bug Fixes

* **stardust:** media upload saves only the ledger rows it changed ([#1072](https://github.com/adobe/skills/issues/1072)) ([1a9742a](https://github.com/adobe/skills/commit/1a9742a02331e6d6b30cddd7e497ebaed908b756)), closes [#1069](https://github.com/adobe/skills/issues/1069)

## [1.9.3](https://github.com/adobe/skills/compare/deploy-v1.9.2...deploy-v1.9.3) (2026-12-22)


### Bug Fixes

* **stardust:** one page answering 429 no longer stops a deploy batch ([#1070](https://github.com/adobe/skills/issues/1070)) ([e23a5fb](https://github.com/adobe/skills/commit/e23a5fbad98ce323beb05c490f3ebfae314025ea)), closes [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055) [#1055](https://github.com/adobe/skills/issues/1055)

## [1.9.2](https://github.com/adobe/skills/compare/deploy-v1.9.1...deploy-v1.9.2) (2026-12-21)


### Bug Fixes

* **stardust:** pace aem.live/aem.page requests and report 429 as rate-limited ([#1016](https://github.com/adobe/skills/issues/1016)) ([fe90a5d](https://github.com/adobe/skills/commit/fe90a5deda7079aaf167ed190a19b1d660e31413)), closes [#1013](https://github.com/adobe/skills/issues/1013) [#1017](https://github.com/adobe/skills/issues/1017) [#1017](https://github.com/adobe/skills/issues/1017)

## [1.9.1](https://github.com/adobe/skills/compare/deploy-v1.9.0...deploy-v1.9.1) (2026-12-17)


### Bug Fixes

* **stardust:** scripts run when invoked through a symlink instead of exiting silently ([#1024](https://github.com/adobe/skills/issues/1024)) ([ef3d9a4](https://github.com/adobe/skills/commit/ef3d9a452218afe2beccf8fa6140cf8c2f82ba5d))

# [1.9.0](https://github.com/adobe/skills/compare/deploy-v1.8.0...deploy-v1.9.0) (2026-12-02)


### Features

* **stardust:** replica --extend / --extend-next adds pages to a delivered site ([#823](https://github.com/adobe/skills/issues/823)) ([34ec88f](https://github.com/adobe/skills/commit/34ec88f9d22a36e8c844027ff93211980eb8957c)), closes [#793](https://github.com/adobe/skills/issues/793) [#813](https://github.com/adobe/skills/issues/813) [#847](https://github.com/adobe/skills/issues/847) [#849](https://github.com/adobe/skills/issues/849) [#856](https://github.com/adobe/skills/issues/856)

# [1.8.0](https://github.com/adobe/skills/compare/deploy-v1.7.0...deploy-v1.8.0) (2026-12-02)


### Features

* **stardust:** site index and site guide for migrated sites ([#863](https://github.com/adobe/skills/issues/863)) ([f09790a](https://github.com/adobe/skills/commit/f09790a6e7aa89d0ca400fe25cb4f1545f8d319e))

# [1.7.0](https://github.com/adobe/skills/compare/deploy-v1.6.0...deploy-v1.7.0) (2026-12-02)


### Features

* **stardust:** the skills write and read a design/ folder instead of DESIGN.json ([#856](https://github.com/adobe/skills/issues/856)) ([3c3abe8](https://github.com/adobe/skills/commit/3c3abe807421234fd5b6d61ae7cdb7be01e0807b))

# [1.6.0](https://github.com/adobe/skills/compare/deploy-v1.5.0...deploy-v1.6.0) (2026-12-02)


### Features

* **stardust:** sizing, direction decisions and migration settings move out of DESIGN.json ([#849](https://github.com/adobe/skills/issues/849)) ([f566b6b](https://github.com/adobe/skills/commit/f566b6be1410fb755f625edd9bbbdc3f4de86a3c))

# [1.5.0](https://github.com/adobe/skills/compare/deploy-v1.4.0...deploy-v1.5.0) (2026-11-30)


### Features

* **stardust:** reskin hands off to migrate — renderer, canon bridge, chrome hardening (M3) ([#531](https://github.com/adobe/skills/issues/531)) ([80f3eb8](https://github.com/adobe/skills/commit/80f3eb8c09d4c99d7b0d47cd72f45f8a2c013563)), closes [#744](https://github.com/adobe/skills/issues/744) [#464](https://github.com/adobe/skills/issues/464)

# [1.4.0](https://github.com/adobe/skills/compare/deploy-v1.3.2...deploy-v1.4.0) (2026-11-30)


### Features

* **stardust:** reskin checks a page against its Figma donor and on its aem.page preview (M2) ([#464](https://github.com/adobe/skills/issues/464)) ([58f5bc7](https://github.com/adobe/skills/commit/58f5bc781c7c89de56623932b05a77d858caa431)), closes [#744](https://github.com/adobe/skills/issues/744)

## [1.3.2](https://github.com/adobe/skills/compare/deploy-v1.3.1...deploy-v1.3.2) (2026-11-26)


### Bug Fixes

* **stardust:** deploy-batch fails a page when a request gets no answer ([#831](https://github.com/adobe/skills/issues/831)) ([d84e94b](https://github.com/adobe/skills/commit/d84e94bf52481de228191728be93867cd218cf9a))

## [1.3.1](https://github.com/adobe/skills/compare/deploy-v1.3.0...deploy-v1.3.1) (2026-11-20)


### Bug Fixes

* **stardust:** the fallback font face names sources the gate's browser has ([#779](https://github.com/adobe/skills/issues/779)) ([d141fdf](https://github.com/adobe/skills/commit/d141fdfcf151097c5b9c3e96de780af7ee3a3704))

# [1.3.0](https://github.com/adobe/skills/compare/deploy-v1.2.1...deploy-v1.3.0) (2026-11-20)


### Features

* **stardust:** rollout is not done until the DA block library is published (stale/wrong-site aware); one shared DA token resolver ([#739](https://github.com/adobe/skills/issues/739)) ([8b2f8c8](https://github.com/adobe/skills/commit/8b2f8c8d6247952c488fe33d72f312a6fe78048e))

## [1.2.1](https://github.com/adobe/skills/compare/deploy-v1.2.0...deploy-v1.2.1) (2026-11-20)


### Bug Fixes

* **stardust:** qa-gate units by order, build-harness creates out dir, rollout inventory and widget fixes ([#744](https://github.com/adobe/skills/issues/744)) ([e3752d1](https://github.com/adobe/skills/commit/e3752d1ca6a900ed15d41fe34ec92d8065aa90a8)), closes [#464](https://github.com/adobe/skills/issues/464) [#531](https://github.com/adobe/skills/issues/531) [#464](https://github.com/adobe/skills/issues/464)

# [1.2.0](https://github.com/adobe/skills/compare/deploy-v1.1.0...deploy-v1.2.0) (2026-11-15)


### Features

* **stardust:** delivered CSS is mobile-first (rule 162) ([#603](https://github.com/adobe/skills/issues/603)) ([54478bd](https://github.com/adobe/skills/commit/54478bd999cbbd86fdd578e9d2e73c56251484ea))

# [1.1.0](https://github.com/adobe/skills/compare/deploy-v1.0.0...deploy-v1.1.0) (2026-11-15)


### Features

* **stardust:** one copy of the shared script rules behind contracts.mjs (shared-contracts refactor, PR 1) ([#607](https://github.com/adobe/skills/issues/607)) ([16af842](https://github.com/adobe/skills/commit/16af842689ce75e9c7f24a0dab37470c4a1c5a87))
