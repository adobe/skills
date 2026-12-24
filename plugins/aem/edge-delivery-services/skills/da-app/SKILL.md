---
name: da-app
description: "Use when building, styling, testing, registering or debugging an Experience Workspace (formerly DA, da.live) app or library plugin: a page in an Edge Delivery site's code repo that runs inside da.live with the App SDK (sdk.js, DA_SDK). Covers where the code lives and how da.live loads it, the SDK handshake, user, token and daFetch, ?ref= branch and local testing, the trust dialog, the apps and library sheets of the site config, safe config writes, and storing app data in DA. Not for page HTML (da-content), tokens for scripts outside da.live (da-auth) or block library entries (aem-block-library)."
license: Apache-2.0
---

# Experience Workspace apps and plugins

An app is an HTML page plus modules in the site's code repo, usually `tools/<app>.html` and `tools/<app>/`. The official page covers only the basics: https://www.aem.live/docs/ew/developing/apps-plugins. Everything below was checked against the code da.live serves; see [references/sdk.md](references/sdk.md) for the sources.

## How da.live loads it

- `https://da.live/app/{org}/{site}/{path}` loads `{path}.html`. The code bus serves files only with their extension (`/tools/x` is 404, `/tools/x.html` is 200), so links inside the app use real file names.
- The iframe host is `{ref}--{site}--{org}.preview.da.live` for a signed-in user, `….aem.live` otherwise, and `http://localhost:3000` for `?ref=local` (run `aem up`, see **aem-cli**).
- `?ref=<branch>` loads that branch. Branch names other than letters, digits, `-` and `_` (for example `feat/x`) show "Invalid app URL."
- **Trust dialog:** every `org/repo/ref` except org `adobe`, `adobe-commerce/storefront-tools` and `adobe-rnd/aem-apps` asks once per browser before the app loads. Only the user accepts it; never click it or write `localStorage.trustedApps` for them. A new branch or `ref=local` asks again.

## The SDK

- `import DA_SDK from 'https://da.live/nx/utils/sdk.js'` in each module that uses it. It is not a global, though the docs' first example reads it as one.
- `const { context, token, email, actions } = await DA_SDK`. `context` is `{org, repo, ref, path, search, hash, …}`; the site is `context.repo`. `email` is the signed-in user.
- Outside da.live the promise never resolves: no timeout, no error. A page opened from `aem up` or a test hangs; see [references/testing.md](references/testing.md).
- `actions.daFetch(url, opts)` adds `Authorization: Bearer <IMS token>` to **any** URL it gets. Pass it only `admin.da.live`, `admin.hlx.page` or `api.aem.live` URLs. Never log the token or send it to another host. On 401 it starts a new sign-in and returns the 401: it does not retry.
- `resp.permissions` (from `x-da-actions`, e.g. `['read','write']`) says what the user may do on that path. It is `undefined` without that header: test `resp.permissions?.includes('write')`.
- `actions.setHash('#/…')` puts the app's state in the da.live URL. It goes one way: nothing sends a later change of the shell's hash back to the app.
- Plugin, canvas and chat actions are in `actions` in every host but work only where the host supports them: check `capabilities` in the ready payload first. See [references/sdk.md](references/sdk.md).

## Register it

The `apps` sheet of the site config (`https://da.live/config#/{org}/{site}/`) makes a card in `https://da.live/apps#/{org}/{site}`. Columns `title`, `description`, `image`, `path`, `ref`.

- `path` is the full app URL, `https://da.live/app/{org}/{site}/tools/<app>`. A relative path opens `da.live/tools/…` and 404s.
- A row whose `ref` is not `main` shows only when the Apps page is opened with the same `?ref=` (or `?ref=dev`, which shows every row).
- Library plugins are rows of the `library` sheet instead: [references/library-plugins.md](references/library-plugins.md).

## Writing the site config

A config write replaces the whole config and keeps no history, and it needs `CONFIG` write permission (403 otherwise). Sites on the newer API ("Helix 6") keep it elsewhere. Prefer telling the user which row to add in the config editor. If you must write it, ask first, then follow [references/config.md](references/config.md): check for Helix 6, fresh GET, refuse on 404, empty or unknown shape, change one row, send every sheet back.

## App data

Keep the app's own files in a dot-folder of the site, such as `/.my-app/`, with `PUT https://admin.da.live/source/{org}/{site}/.my-app/<file>` (upload rules: **da-content**). They are not public: `content.da.live` returns 401 without a token. An `<img src>` cannot send the token, so load images with `daFetch`, not a bare `<img src>`.

## More

- [references/sdk.md](references/sdk.md): handshake, every action, hosts, sources.
- [references/testing.md](references/testing.md): offline mode, a fake SDK in tests, checking in da.live.
- [references/styling.md](references/styling.md): the style guide every app follows: page, text, buttons, lists, forms, dialogs, the font, light only, no jumps while loading.
