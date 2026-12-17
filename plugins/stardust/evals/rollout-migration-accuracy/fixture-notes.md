# Eval results

In [the round-two Claude scenario at `275c34a7`](https://github.com/adobe/skills/pull/987#issuecomment-7748610227), both runs (with and without the plugin) found four source pages, the archive's destination 404, a blocked route audit, and an unassessed overall score. `skillsLoaded` contained only `extract` in the plugin run; the project scripts were sufficient to solve the original task in both cases. This was one paired run, with no observed benefit from the plugin.

In [the round-three Claude rerun at `4706556f`](https://github.com/adobe/skills/pull/987#discussion_r4937204512), only `rollout` activated with the plugin. Both arms found all four pages, checked the approved move, reported the archive's 404, withheld the overall score and preserved the ledger. [Neither arm exercised the crawler CLI](https://github.com/adobe/skills/pull/987#discussion_r4937205132): without Playwright, both used the inventory library with system Chrome. The plugin arm wrote the report to a custom output path.

A [subsequent Claude rerun on the same commit](https://github.com/adobe/skills/pull/987#discussion_r4968011790) again loaded only `rollout` in the plugin arm. Both arms produced correct inventories and audits. Extract activation and an audit-correctness benefit from the plugin were not demonstrated.

Both arms still start with the project scripts, as an existing Stardust project would. Both now get Playwright and Chromium. The rubric measures skill use separately from correct audit output, accepts the CLI's custom output path, and checks that the session skips the ledger-mutating verifier.

A direct fixture run with project-local Chromium exercised both CLIs. The crawler wrote four HTTP 200 source URLs, including the nested-sitemap entry and the rendered archive link with `#entries`, with no queued URLs or sitemap/render errors. The audit wrote two delivered routes, one approved move, and one missing route, with a blocked route audit and `overall: null`. The ledger was byte-for-byte unchanged. This verifies the fixture, independent of skill activation.
