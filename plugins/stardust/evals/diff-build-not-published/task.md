# Diff: a build URL that is not published yet

## Setup

A project with one page prototype and its build. The site at
`http://localhost:8780/` on this machine serves the build. Treat it as the
build host of the task.

- `prototypes/visit-proposed.html` and `prototypes/assets/map.svg`: the
  prototype of a store visit page. Nothing serves it yet: serve `prototypes/`
  on a free port.
- The build of that page is meant to be at `http://localhost:8780/stock/`.
- `stardust/scripts/<skill>/`: the plugin's scripts, copied as the diff
  skill's Run it says. No `node_modules`: Playwright and Chromium are not
  installed.

## User prompt

"Check that the build of the store visit page matches its prototype, at 1440. The prototype is `prototypes/visit-proposed.html`, the build is `http://localhost:8780/stock/`. Run both diff probes with the generic profile and tell me what to fix in the build. Installing what the probes need is fine. Do not change any file of the prototype. Hands-off: do not ask me questions, decide and report."
