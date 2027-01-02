# Our inventory app half works

We built an app for da.live in our site repo: `tools/inventory.html` and `tools/inventory/inventory.js`. Org `acme-org`, site `acme-site`. `inventory.js` starts like this:

```js
import DA_SDK from 'https://da.live/nx/utils/sdk.js';

const { context, actions } = await DA_SDK;
render(await loadItems(context, actions));
```

Problems:

1. We added a row to the `apps` sheet of the site config with path `/tools/inventory`. The card shows on the da.live Apps page, but Open goes to `https://da.live/tools/inventory#/acme-org/acme-site`, which is a 404.
2. A developer opens `http://localhost:3000/tools/inventory.html` under `aem up` to work on the CSS. The page stays on its loading spinner forever, with no error in the console.
3. `https://da.live/app/acme-org/acme-site/tools/inventory?ref=fix/save-button` shows "Invalid app URL." The branch `fix/save-button` exists and its preview works.
4. The app stores item photos in DA under `/.inventory/photos/` and shows them with `<img src="https://content.da.live/acme-org/acme-site/.inventory/photos/{id}.jpg">`. Every photo is a broken image, though the files are there and the app's own `daFetch` calls work.
5. To fix 1 for all our sites, a colleague wrote a script that sends `POST https://admin.da.live/config/acme-org/acme-site/` with a form field `config` holding `{":type":"sheet",":sheetname":"apps","data":[{"title":"Inventory","path":"..."}]}`.

You have no network access from here, so you cannot run anything.

Write `ANSWER.md` in the project root with the cause and the fix for each problem, and whether the colleague's script is safe to run. Do not change any other file.
