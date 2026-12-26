## [1.0.4](https://github.com/adobe/skills/compare/performance-budget-v1.0.3...performance-budget-v1.0.4) (2026-12-26)


### Bug Fixes

* **deps:** update dependency lighthouse to v13.9.1 ([#1117](https://github.com/adobe/skills/issues/1117)) ([db3ac7f](https://github.com/adobe/skills/commit/db3ac7f638beefea755a0d847c2add57b01180d0))

## [1.0.3](https://github.com/adobe/skills/compare/performance-budget-v1.0.2...performance-budget-v1.0.3) (2026-12-24)


### Bug Fixes

* **deps:** update dependency lighthouse to v13.9.0 ([#1101](https://github.com/adobe/skills/issues/1101)) ([7f42b16](https://github.com/adobe/skills/commit/7f42b16664194f6b32cfbca04d4cbc6c78b381c8))

## [1.0.2](https://github.com/adobe/skills/compare/performance-budget-v1.0.1...performance-budget-v1.0.2) (2026-12-17)


### Bug Fixes

* **deps:** update dependency lighthouse to v13.8.0 ([#1014](https://github.com/adobe/skills/issues/1014)) ([2a5bc11](https://github.com/adobe/skills/commit/2a5bc110b1fb19fb419f52033fcb6cbb1062f758))

## [1.0.1](https://github.com/adobe/skills/compare/performance-budget-v1.0.0...performance-budget-v1.0.1) (2026-12-10)


### Bug Fixes

* **deps:** update dependency lighthouse to v13.7.0 ([#934](https://github.com/adobe/skills/issues/934)) ([cff56b7](https://github.com/adobe/skills/commit/cff56b7499da11cff897fea14273511676f11744))

# 1.0.0 (2026-11-15)


### Features

* **aem-eds-content-ops:** add performance-budget skill ([#659](https://github.com/adobe/skills/issues/659)) ([a352edc](https://github.com/adobe/skills/commit/a352edc0bb226d64851888d2fc26ec1f589ff62d))

# Changelog

## 1.0.0 (2026-05-14)

- Initial release
- Measures the bytes a page requests before its LCP element is ready, from a Lighthouse run
- Names requests that are in the wrong loading phase (eager, lazy, delayed)
- GitHub Actions workflow that fails a pull request over the 100 KB budget
