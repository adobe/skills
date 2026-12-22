## [1.0.1](https://github.com/adobe/skills/compare/optel-interpreter-v1.0.0...optel-interpreter-v1.0.1) (2026-12-21)


### Bug Fixes

* **deps:** update dependency @adobe/rum-distiller to v1.26.0 ([#1061](https://github.com/adobe/skills/issues/1061)) ([76eb4b7](https://github.com/adobe/skills/commit/76eb4b79d1dbb5eb289574b544dbe4347ed6ee98))

# 1.0.0 (2026-11-15)


### Features

* **aem-eds-content-ops:** add optel-interpreter skill ([#660](https://github.com/adobe/skills/issues/660)) ([648dae6](https://github.com/adobe/skills/commit/648dae67536b6ace53e9864cc54ece9cb00a8155))

# Changelog

## 1.0.0 (2026-05-15)

- Initial release
- Report script on @adobe/rum-distiller: traffic and Core Web Vitals at p75 with sample counts, device classes, LCP elements, the busiest pages, and pages ranked by traffic and severity
- Comparison with a baseline period: the share of good values with a significance test, pages that got worse, device mix and new LCP elements
- Rules for reading sampled data
- Reference for @adobe/rum-distiller: series, facets, filters, aggregates, statistics and the traps of its API
- Causes by metric for Edge Delivery Services, and a report template
