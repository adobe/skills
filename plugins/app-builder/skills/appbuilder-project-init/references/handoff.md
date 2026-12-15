# After init: source control and handoff

After successful `aio app init`, **offer** to put the generated app under Git and create/update a README or HANDOFF section before major customization. This is the **app’s own repository**, not the `adobe/skills` checkout supplying the skill. Reuse an existing repository, remote and documentation rather than reset or overwrite them.

## Git without leaking credentials

1. Inspect `git status`, existing remotes and ignore rules in the app directory. If no repository exists, offer `git init`. Never silently replace its branch strategy or Git author identity.
2. Before staging, confirm `.gitignore` excludes at least `.env`, `.env.*`, `.aio` and downloaded Console credential files such as `console.json`. Include any differently named credential export actually used. Do not ignore a sanitized `.env.example` if the project needs one; verify it contains placeholders only.
3. Check that the exclusions take effect with `git check-ignore` and inspect `git ls-files` for already-tracked credentials. Adding ignore rules does **not** untrack a secret. If anything is already exposed, stop the push, tell the operator and arrange revocation/removal; do not silently rewrite history or print the values.
4. Review the diff and stage **named, reviewed paths** only—never blindly stage the whole directory. Exclude runtime credentials, tokens, private data and browser evidence containing them. Obtain approval for the intended commit when required by the app repository’s rules.
5. Ask for the **user-chosen remote** and branch; inspect existing remotes before adding one. Creating a remote repository and pushing are externally visible: obtain explicit **approval** before each action, and read back the remote branch after a push. If remote access is unavailable, keep the local work and record the blocker instead of claiming it was shared.
6. Once a remote exists, point to **`appbuilder-cicd-pipeline`** for CI/CD. Do not silently create workflows, add deployment secrets or deploy; each is a separate approved step.

## README / HANDOFF that survives the original builder

Generate a compact section from **actual project state**, and update it when behavior, requirements, environments or run/deploy commands change. Do not replace project-owned guidance. Include:

| Heading | What to write |
|---|---|
| Purpose | Who the app is for, what it does and the agreed delivery target |
| Requirements | Where the approved prototype, named UI regions, permission requirement and architecture/refresh decisions live; link rather than lose that context |
| Environments | Which Console environment/org/workspace and Workfront instance are intended; distinguish local preview, test deployment and production. Keep sensitive identifiers/URLs out of public repositories; reference private configuration instead |
| Run locally | Prerequisites and exact verified commands; where to find the current dev URL and how the host loads the app |
| Test | Commands actually run, browser checks and any missing verification; do not describe an unrun check as passing |
| Deploy / make available | The repository’s verified deployment commands, approval checkpoints, and links to the relevant publishing/BYO and layout-placement instructions; mark not deployed/published when applicable |
| Continue making changes | Where the UI/actions/config live, how to describe a change by named region, and how to rerun checks. Example: “Move Refresh in the toolbar; keep the agreed permission and data contract” |
| Configuration / secrets | Required variable **names**, safe example placeholders and how an authorized developer obtains credentials—never their values |

Before handoff, check that every command/path exists, known requirements are preserved and unfinished work is named. If the builder stops at a local preview, explicitly say the local server is required and list deployment/publication as not performed. Keep the Git remote or access blocker visible so another developer knows whether they can obtain the code.
