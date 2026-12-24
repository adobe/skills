# Testing an app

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

Also put `<script type="module" async src="https://da.live/nx/utils/sdk.js"></script>` in the page. The shell posts its ready message once, 750 ms after the page's `load` event, and a dynamic import alone does not hold that event back: when `sdk.js` arrives later than that, the message is missed and the app shows sample data inside da.live. The script tag holds `load` until the SDK listens.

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
