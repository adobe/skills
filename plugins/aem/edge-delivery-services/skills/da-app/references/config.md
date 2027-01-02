# Writing the site config safely

Registering an app or plugin means a row in the site config. The safest route is to tell the user the row and let them add it in the config editor at `https://da.live/config#/{org}/{site}/`. Write it yourself only when the user asks, and ask again before the request that writes.

## What a write does

- `POST` (or `PUT`, which da.live's own editor sends) `https://admin.da.live/config/{org}/{site}/`, with the trailing slash as the editor sends it (`https://da.live/nx2/utils/api.js`), and a multipart form whose field `config` holds the whole config as JSON. Another field name returns 400 `No config or form data.`
- The body **replaces the whole config**. There is no merge and no history ([adobe/da-admin](https://github.com/adobe/da-admin) at `a7041ac`, `src/storage/kv/put.js`).
- Permissions, roles and the lockout risk are in the `ops` skill of the aem-project-management plugin.
- It needs `CONFIG` write permission, on the site or the org (`src/routes/config.js`). Without it: 403, while reads may still work. For a 403 on config with a token from the da-auth helper on a Source Bus site, see **da-auth**.
- If the body has a `permissions` sheet, it must keep a row with `path` `CONFIG`, `actions` `write` and a group, or the write is refused with 400.
- Shapes: a multi-sheet config is `{":names": [...], ":type": "multi-sheet", "apps": {"data": [...]}, ...}`; da.live saves a one-sheet config as a single sheet (`":type": "sheet"`, `":sheetname": "apps"`, `data` at the top). Read both. A new sheet also goes into `:names`, as ew-extensions' `syncConfigMeta` does.
- A config just created can return 404 to a GET for a few seconds.
- Sites upgraded to the newer API (Source Bus, "Helix 6") keep the editor config at `https://api.aem.live/{org}/sites/{site}/config/editor/da.json` as plain JSON instead; da.live detects them with `GET https://admin.hlx.page/ping/{org}/{site}` and the header `x-api-upgrade-available` (`https://da.live/nx2/utils/api.js`, `config.get` / `config.save`). This recipe does not cover them: not tried on a live site.

## The guard

Adobe lost a site's config this way and now guards every write ([adobe-rnd/ew-extensions#96](https://github.com/adobe-rnd/ew-extensions/pull/96), `blocks/skills/skills-editor-api.js`): a 404 can be a config that exists but has not propagated, and writing back an empty or stale read wipes every other sheet.

0. `GET https://admin.hlx.page/ping/{org}/{site}` with `daFetch`. If the response has `x-api-upgrade-available`, stop: tell the user to add the row in the config editor.
1. GET a fresh copy right before the write.
2. Refuse to write when the GET is 404, the body is empty, or the shape is not one you recognise. Report it; never create a config from nothing.
3. Change one row of one sheet. Send every other sheet back unchanged.
4. Refuse to send a config with no sheets.
5. Cover the refusals with tests that assert no POST was made.

```js
const ping = await actions.daFetch(`https://admin.hlx.page/ping/${org}/${site}`);
if (ping.headers.get('x-api-upgrade-available') !== null) throw new Error('Helix 6 site: use the config editor');
const url = `https://admin.da.live/config/${org}/${site}/`;
const read = await actions.daFetch(url);
if (!read.ok) throw new Error(`Config read returned ${read.status}: not writing`);
const config = await read.json();
const multi = config[':type'] === 'multi-sheet';
const single = config[':type'] === 'sheet' && config[':sheetname'];
if (!multi && !single) throw new Error('Unknown config shape: not writing');
// ...add one row to config.apps.data (or convert the single sheet to multi-sheet, keeping it)...
const body = new FormData();
body.append('config', JSON.stringify(config));
const write = await actions.daFetch(url, { method: 'POST', body });
```
