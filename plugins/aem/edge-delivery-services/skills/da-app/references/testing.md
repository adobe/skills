# Testing and styling an app

## Offline mode

`await DA_SDK` never resolves outside da.live, so an app that waits on it shows nothing under `aem up`, in a unit test or in a plain browser tab. Give it two modes:

```js
// A dynamic import, so the page still runs when da.live can't be reached.
const sdk = import('https://da.live/nx/utils/sdk.js').then((m) => m.default).catch(() => null);
const inDaLive = await Promise.race([
  sdk.then((s) => (s?.context?.org && s.token ? s : null)),
  new Promise((resolve) => { setTimeout(() => resolve(null), 3000); }),
]);
// inDaLive is null: load ./sample/data.json and keep write actions off.
```

A sample file next to the app (fictional data) lets reviewers and tests see every state without a da.live session.

## Unit and browser tests

What Adobe's ew-extensions do ([adobe-rnd/ew-extensions](https://github.com/adobe-rnd/ew-extensions), `web-test-runner.config.mjs`, `test/unit/block-editor/fixtures/utils/sdk.js`, `test/e2e/utils/da-api-stubs.js`):

- an import map that points `https://da.live/nx/utils/sdk.js` at a one-line fake, `export default Promise.resolve(window.blockEditorTestSdk);`, so each test sets `context`, `token`, `email` and `actions`;
- a fetch tripwire that fails any request the test did not stub;
- Playwright with `page.route` stubs for `admin.da.live`.

A fake `actions.daFetch` that records calls is also how to test the config guard: assert that a 404, empty or odd read makes no POST.

## Checking it in da.live

1. Push the branch; the code bus serves it at `https://{branch}--{site}--{org}.aem.live/tools/<app>.html`. Check that URL first.
2. Open `https://da.live/app/{org}/{site}/tools/<app>?ref={branch}`. The user accepts the trust dialog for that branch.
3. For local code, run `aem up` and open `…?ref=local`. The dialog asks again for `local`.

The shell passes its query and hash on to the iframe, so app parameters (`?ref=x&id=42#/item/3`) reach the app.

## Styling

Two ways that work:

- **Use da.live's own CSS.** `https://da.live/nx2/styles/styles.css` (with `buttons.css`, `form.css`, `spinner.css` beside it) defines the `--s2-*` tokens with `light-dark()`, so dark mode follows `color-scheme`. Form controls: `https://da.live/nx2/public/sl/components.js` (`sl-button`, `sl-input`, `sl-select`, `sl-textarea`, `sl-dialog`). Icons: `https://da.live/img/icons/s2-icon-<name>-20-n.svg`. The shared components in `nx2/blocks/shared/*` import the bare specifier `da-lit`, so the page needs `<script type="importmap">{"imports":{"da-lit":"https://da.live/deps/lit/dist/index.js"}}</script>`. The files are served with `access-control-allow-origin: *`. Style guide: https://main--da-nx--adobe.aem.live/docs/style-guide/style-guide.html. Not tried in our app: loading the shared components cross-origin.
- **Copy the token values** into the app's CSS. It works offline and in tests, but has no dark mode and drifts when da.live changes.

The shell only sets the iframe; the app styles its whole page, and should handle the narrow width of a library panel if it is also a plugin.
