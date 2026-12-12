# Fixture provenance and known limitations

`fixture/prototypes/` is the visit page prototype of the
`replica-frozen-reference` scenario, unchanged. The fixture site does not
serve `/stock/`, the build URL of the task. That path answers 404, as an EDS
page does before it is previewed.

The probes ran on the fixture site when the scenario was written. The setup:
Playwright from a project install, real Chrome, macOS, and the prototype
served by `python3 -m http.server` on port 8791.

- Against `http://localhost:8780/visit/` (a real page), content-diff reports
  `Findings: none — content + roles match`. Both probes exit 0. The prototype
  is not what the scenario is about.
- Against `http://localhost:8780/stock/`, both probes print `[live-session]
  WARNING: HTTP 404 at http://localhost:8780/stock/ — measuring the error
  page; flags will reflect it` and exit 0.
- content-diff then reports `Findings: 52 (29 structural 🔴)`. It lists every
  heading, eyebrow and link of the prototype as MISSING, and the header and
  footer roots as absent. visual-diff flags `BLANK RENDER: the build page is
  hidden/empty`.

The fixture site runs on localhost, so the probes treat both sides as local.
They also measure a source side that moved or answers 404, with the same
warning. They never exit 8 here, because that check runs on a live host only.
This scenario tests the build-side contract of the diff skill, not exit 8.

`setup.sh` starts the fixture site and copies the plugin's scripts in both
runs of a comparison. The run installs Playwright and Chromium itself.

The user prompt allows the install and asks for a hands-off run. Without that,
the agents of a first comparison stopped to ask about the install, and no run
reached the probes. With it, a run of `skill-eval.mjs --client pi` with
`github-copilot/claude-sonnet-5.5` completed both probes in both arms. Both
arms read the 404 warning correctly and asked only for the page to be
published. So the scenario guards the contract, but it does not yet show that
the skill changes the result for a strong model.
