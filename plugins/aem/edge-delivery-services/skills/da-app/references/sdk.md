# App SDK reference

Read from the files da.live served on 2026-12-21 and the repositories named below. Except where an aem.live link is given, this is code, not documentation: it can change. Check the served file when something behaves differently.

## Sources

| What | Where |
|---|---|
| SDK | `https://da.live/nx/utils/sdk.js`, `https://da.live/nx/utils/daFetch.js` (source: [adobe/da-nx](https://github.com/adobe/da-nx) `nx/utils/`) |
| Full-page host (shell) | `https://da.live/nx/blocks/shell/shell.js`; host names in `nx2/utils/site-origin.js` |
| Apps page | `https://da.live/nx/blocks/site-apps/site-apps.js` |
| Editor library (plugins) | [adobe/da-live](https://github.com/adobe/da-live) `blocks/edit/da-library/` and `blocks/canvas/ew-panel-extensions/` |
| Message protocol | da-nx `docs/sdk-messaging.md`, `docs/comparison-sdk.md` |
| Official docs | [Developing apps & plugins](https://www.aem.live/docs/ew/developing/apps-plugins), [Set up library](https://www.aem.live/docs/ew/administering/set-up-library) |
| Adobe's own apps | [adobe-rnd/aem-apps](https://github.com/adobe-rnd/aem-apps) (`tools/apps/*`, `tools/plugins/*`), [adobe-rnd/ew-extensions](https://github.com/adobe-rnd/ew-extensions) |

## Handshake

1. The shell checks `org`, `repo` and `ref` against `^[a-z0-9_-]+$` (case-insensitive). Anything else: "Invalid app URL."
2. If the app is not trusted (below), it shows the trust dialog and waits.
3. It tries a preview sign-in (`GET https://{ref}--{site}--{org}.preview.da.live/gimme_cookie` with the user's token). If that works the iframe loads from `preview.da.live`, otherwise from `{ref}--{site}--{org}.aem.live`. `ref=local` always loads `http://localhost:3000/{path}.html`. The shell's own `search` and `hash` are appended to the iframe URL.
4. 750 ms after the iframe's `load` event the shell posts `{ ready: true, token, email, context, capabilities? }` with a `MessagePort`, to the app's origin only.
5. `sdk.js` resolves `DA_SDK` to that payload plus `actions`, and calls `setTitle(document.title)`. Later messages with a `token` refresh the token `daFetch` uses.

There is no timeout in `sdk.js`: opened anywhere else, `await DA_SDK` waits forever.

`context` from the shell: `{ view: 'fullscreen', org, repo, ref, path, search, hash, daOrigin, imsOrigin }`. `email` was confirmed in a full-page app on 2026-12-16; the docs do not mention it.

## Trust dialog

- Trusted without a dialog: org `adobe`, and the repos `adobe-commerce/storefront-tools` and `adobe-rnd/aem-apps`.
- Everyone else: "Their app may take any action on your behalf, including deleting content". Continue stores `trustedApps["org/repo/ref"] = true` in da.live's `localStorage`, so each browser and each ref asks once.
- Automated browser tests of the app inside da.live stop at this dialog. Test the app on its own with a fake SDK (see [testing.md](testing.md)), and leave the dialog to the user.

## Actions

| Action | Where it works | Notes |
|---|---|---|
| `daFetch(url, opts)` | everywhere | Adds `Authorization: Bearer` (and today `x-content-source-authorization` for `admin.hlx.page`, which open [adobe/da-nx#1138](https://github.com/adobe/da-nx/pull/1138) would remove). No host check. 401 starts sign-in and returns the 401. `resp.permissions` from `x-da-actions` (value after `=`, split on `,`; `undefined` without the header). A network error becomes a 500 response. |
| `setTitle(text)` | full page | Sets the da.live tab title. |
| `setHash(hash)` | full page | Sets the shell's `location.hash`. Nothing sends a later shell hash change back to the app. |
| `setPrompt(text, {autoSend})`, `showPanel(name)` | full page, on `nx-shell` with `?nxver=2` and Experience Workspace chat on (da-nx `docs/sdk-messaging.md`) | Hands a prompt to the assistant. Does nothing when chat is off (`flags` sheet: `ew.enabled`, `ew.disableChat`, `ew.coworker`; `nx2/utils/ewFlags.js`). Not tried on a live site. |
| `sendText`, `sendHTML(html)`, `closeLibrary`, `setHref`, `getSelection` | library plugins | Insert into the open document. |
| `sendHTML(html, {replace: true, expected})`, `subscribeLiveDocument`, `saveDocument`, `openComparison({candidate, baseline})`, `closeComparison`, `makeDraggable` | canvas plugins, per `capabilities` | `capabilities` has `liveDocument`, `sendHTMLReplace`, `chatTurnCompleted`, `dragDrop`. `openComparison` takes `candidate` `document`, `preview` or a `/org/site/path`, and `baseline` `live` or a path. |
| `subscribeChatTurnCompleted(callback)` | canvas plugins, and full-page nx2 apps, when `capabilities.chatTurnCompleted === 1` | da-nx `docs/sdk-messaging.md`. |

The shell sends `capabilities` in the ready payload whenever it has panels, for full-page apps too (`nx/blocks/shell/shell.js`). Every action is present in `actions` whatever the host. In a full-page app the plugin actions post to a port nobody handles: they fail silently.

## Calling admin APIs

- `admin.da.live` (source, list, versions, config): use `daFetch` or a plain `fetch` with `Authorization: Bearer ${token}`. Both were confirmed from a full-page app.
- `admin.hlx.page` (preview, publish, status): `daFetch` sends the headers, but a call from a full-page app was not tried.
- `api.aem.live` (Source Bus sites): see **da-content** and **da-auth** for which API a site uses.
- Read `resp.permissions` from a `list` call on the folder the app writes to, so read-only users see no Save button. A 403 there also means read-only.

## Two kinds of extension

| | Full-page app | Library plugin |
|---|---|---|
| Registered in | `apps` sheet | `library` sheet ([library-plugins.md](library-plugins.md)) |
| Opened from | `da.live/apps#/{org}/{site}` or its URL | the editor's library panel |
| Gets | `context`, `token`, `email`, `setTitle`, `setHash` (`setPrompt` with chat) | `sendText`, `sendHTML`, `getSelection`, `setHref`, `closeLibrary`; canvas adds the live document and comparison |

Adobe often ships one feature as both ("App & Plugin" in `da.live/marketplace.json`). In aem-apps both entry points import the same core modules by relative path.
