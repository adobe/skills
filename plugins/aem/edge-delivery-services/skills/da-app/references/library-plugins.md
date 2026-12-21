# Library plugins

A library plugin opens from the editor's library panel and can insert into the open document. Build the page as for an app (an `.html` file in the code repo that imports `https://da.live/nx/utils/sdk.js`). Register it in the **`library`** sheet of the site config, not the `apps` sheet.

Sources: [Set up library](https://www.aem.live/docs/ew/administering/set-up-library) (the columns); [adobe/da-live](https://github.com/adobe/da-live) at `27422c8`, `blocks/edit/da-library/helpers/helpers.js` and `da-library.js` (how the classic editor reads them); the plugin READMEs of [adobe-rnd/aem-apps](https://github.com/adobe-rnd/aem-apps) `tools/plugins/*`. The canvas (`blocks/canvas/ew-panel-extensions/`) reads the same sheet with its own code.

## The row

Columns: `title`, `path`, `format`, `ref`, `icon`, `experience`.

- `title`: shown in the panel. Lowercased with spaces as hyphens it is the plugin's name; `blocks`, `templates`, `icons` and `placeholders` are the built-in library entries, not plugins.
- `path`: the page's full URL with `.html`, as aem-apps registers its plugins (`https://main--aem-apps--adobe-rnd.aem.page/tools/plugins/snapshots/snapshots.html`). A path starting with `/` is resolved against `{ref}--{site}--{org}.aem.live`, or `http://localhost:3000` when the editor is opened with `?ref=local`. This differs from the `apps` sheet, whose `path` is the `https://da.live/app/…` URL without `.html`.
- `experience` (classic editor): `inline`, the default, is a panel iframe; `window` opens a new tab, where the user signs in through Sidekick; any value containing `dialog` opens a dialog.
- `icon`: a URL. `format` applies to the built-in icons and placeholders rows only.
- `ref`: a row whose `ref` is not `main` shows only when the editor URL has the same `?ref=` (all rows show with `?ref=local`).

## What a plugin can do

- `actions.sendText(text)`, `actions.sendHTML(html)` insert at the cursor; `actions.closeLibrary()` closes the panel; `actions.setHref(url)`; `actions.getSelection()`.
- In the canvas, check `capabilities` before the newer actions: replacing a block with `sendHTML(html, {replace: true, expected})`, `subscribeLiveDocument`, `saveDocument`, `openComparison`, drag and drop. Adobe's block editor shows one host error and stops when a capability is missing.
- The canvas also loads a plugin module's default export as a panel, `init({ context, token, actions })`; loading the `.html` page directly uses `DA_SDK` instead (aem-apps `tools/plugins/snapshots/README.md`).

Not verified on a live site: the `experience` values and the canvas panel contract. They come from source and READMEs only.
