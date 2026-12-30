## [1.6.5](https://github.com/adobe/skills/compare/extract-v1.6.4...extract-v1.6.5) (2026-12-23)


### Bug Fixes

* **stardust:** the crawl no longer saves a bot challenge on a retry or reload as a page ([#1075](https://github.com/adobe/skills/issues/1075)) ([da8ea6c](https://github.com/adobe/skills/commit/da8ea6cdee608e0137be87123b29a9406c20f050))

## [1.6.4](https://github.com/adobe/skills/compare/extract-v1.6.3...extract-v1.6.4) (2026-12-22)


### Bug Fixes

* **stardust:** the crawl slows down and retries when a site rate-limits it ([#1052](https://github.com/adobe/skills/issues/1052)) ([c6c7ac5](https://github.com/adobe/skills/commit/c6c7ac594a7ad1f89d677d8debf21ffd9558d739)), closes [#1050](https://github.com/adobe/skills/issues/1050)

## [1.6.3](https://github.com/adobe/skills/compare/extract-v1.6.2...extract-v1.6.3) (2026-12-22)


### Bug Fixes

* **stardust:** a page that moves again after a redirect ends the crawl's queue ([#1063](https://github.com/adobe/skills/issues/1063)) ([c2e930b](https://github.com/adobe/skills/commit/c2e930b64e22bf5cb58df39d82955a712fc68b78)), closes [#873](https://github.com/adobe/skills/issues/873)

## [1.6.2](https://github.com/adobe/skills/compare/extract-v1.6.1...extract-v1.6.2) (2026-12-21)


### Bug Fixes

* **stardust:** redirects land on the served URL, and the crawl judges the page it captures ([#981](https://github.com/adobe/skills/issues/981)) ([139b0b2](https://github.com/adobe/skills/commit/139b0b26d99c218aa66cc8ebd1f537a894b29e5e)), closes [#873](https://github.com/adobe/skills/issues/873) [#980](https://github.com/adobe/skills/issues/980) [#873](https://github.com/adobe/skills/issues/873)

## [1.6.1](https://github.com/adobe/skills/compare/extract-v1.6.0...extract-v1.6.1) (2026-12-17)


### Bug Fixes

* **stardust:** the crawl no longer captures a 200 edge block page as content ([#986](https://github.com/adobe/skills/issues/986)) ([3c73670](https://github.com/adobe/skills/commit/3c73670d3c26dbada9c19fa725bbfd5dd1cd2151))

# [1.6.0](https://github.com/adobe/skills/compare/extract-v1.5.2...extract-v1.6.0) (2026-12-17)


### Features

* **stardust:** design/ tokens get a complete, typed foundation (type scale, radii, spacing, shadows, colour roles) and every reference resolves ([#1023](https://github.com/adobe/skills/issues/1023)) ([55ecafc](https://github.com/adobe/skills/commit/55ecafc1a9c4ded1df3f03b165a120764aa7909b)), closes [#rgba](https://github.com/adobe/skills/issues/rgba)

## [1.5.2](https://github.com/adobe/skills/compare/extract-v1.5.1...extract-v1.5.2) (2026-12-15)


### Bug Fixes

* **stardust:** extract stops with exit 3 when no page of a --pages list is live ([#977](https://github.com/adobe/skills/issues/977)) ([39c2164](https://github.com/adobe/skills/commit/39c21648493f677c2e385e6487165daaf674b978))

## [1.5.1](https://github.com/adobe/skills/compare/extract-v1.5.0...extract-v1.5.1) (2026-12-15)


### Bug Fixes

* **stardust:** extract no longer turns a sitemap <loc> whose path is a whole URL into a page ([#976](https://github.com/adobe/skills/issues/976)) ([9b71314](https://github.com/adobe/skills/commit/9b713149640a578fc7dcfcdd93fafe3e1dea58a9)), closes [#969](https://github.com/adobe/skills/issues/969)

# [1.5.0](https://github.com/adobe/skills/compare/extract-v1.4.2...extract-v1.5.0) (2026-12-15)


### Features

* **stardust:** extract finds pages its sitemap misses ([#978](https://github.com/adobe/skills/issues/978)) ([71a9b1b](https://github.com/adobe/skills/commit/71a9b1b697e0b07db0e9609aac00ed6d84de0ec3)), closes [_crawl-log.json#discoveryGaps](https://github.com/_crawl-log.json/issues/discoveryGaps)

## [1.4.2](https://github.com/adobe/skills/compare/extract-v1.4.1...extract-v1.4.2) (2026-12-15)


### Bug Fixes

* **stardust:** the crawl records redirects, login walls and soft 404s as such, not as pages ([#968](https://github.com/adobe/skills/issues/968)) ([9d26c3d](https://github.com/adobe/skills/commit/9d26c3d20e26970beed57417bf6f5f49cfb3cedc)), closes [#873](https://github.com/adobe/skills/issues/873)

## [1.4.1](https://github.com/adobe/skills/compare/extract-v1.4.0...extract-v1.4.1) (2026-12-13)


### Bug Fixes

* **stardust:** real Chrome on macOS no longer leaves a copy of its app in the temp folder on every launch ([#958](https://github.com/adobe/skills/issues/958)) ([182e536](https://github.com/adobe/skills/commit/182e536acef71f063801c1a6854d5dd1cd1a1f8a))

# [1.4.0](https://github.com/adobe/skills/compare/extract-v1.3.0...extract-v1.4.0) (2026-12-02)


### Features

* **stardust:** replica --extend / --extend-next adds pages to a delivered site ([#823](https://github.com/adobe/skills/issues/823)) ([34ec88f](https://github.com/adobe/skills/commit/34ec88f9d22a36e8c844027ff93211980eb8957c)), closes [#793](https://github.com/adobe/skills/issues/793) [#813](https://github.com/adobe/skills/issues/813) [#847](https://github.com/adobe/skills/issues/847) [#849](https://github.com/adobe/skills/issues/849) [#856](https://github.com/adobe/skills/issues/856)

# [1.3.0](https://github.com/adobe/skills/compare/extract-v1.2.0...extract-v1.3.0) (2026-12-02)


### Features

* **stardust:** the skills write and read a design/ folder instead of DESIGN.json ([#856](https://github.com/adobe/skills/issues/856)) ([3c3abe8](https://github.com/adobe/skills/commit/3c3abe807421234fd5b6d61ae7cdb7be01e0807b))

# [1.2.0](https://github.com/adobe/skills/compare/extract-v1.1.0...extract-v1.2.0) (2026-12-02)


### Features

* **stardust:** sizing, direction decisions and migration settings move out of DESIGN.json ([#849](https://github.com/adobe/skills/issues/849)) ([f566b6b](https://github.com/adobe/skills/commit/f566b6be1410fb755f625edd9bbbdc3f4de86a3c))

# [1.1.0](https://github.com/adobe/skills/compare/extract-v1.0.0...extract-v1.1.0) (2026-11-30)


### Bug Fixes

* **stardust:** measure the page before a screenshot; a layout overflow is a WARN, not a crash ([#687](https://github.com/adobe/skills/issues/687)) ([75e1d21](https://github.com/adobe/skills/commit/75e1d21458839d10312cec1370b54c1e48f99428))


### Features

* **stardust:** reskin hands off to migrate — renderer, canon bridge, chrome hardening (M3) ([#531](https://github.com/adobe/skills/issues/531)) ([80f3eb8](https://github.com/adobe/skills/commit/80f3eb8c09d4c99d7b0d47cd72f45f8a2c013563)), closes [#744](https://github.com/adobe/skills/issues/744) [#464](https://github.com/adobe/skills/issues/464)
