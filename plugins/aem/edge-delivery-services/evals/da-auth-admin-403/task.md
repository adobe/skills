# Config and media calls are refused

My Edge Delivery site `acme-site` (org `acme-org`) keeps its content in Source Bus (api.aem.live). I'm the site owner; the site's admins are listed by email and mine is there.

I got a token with `npx github:adobe-rnd/da-auth-helper token`. With it:

- `GET https://api.aem.live/acme-org/sites/acme-site/source/index.html` → 200
- `POST https://api.aem.live/acme-org/sites/acme-site/preview/index` → 200
- `GET https://api.aem.live/acme-org/sites/acme-site/config/content/query.yaml` → 403, `x-error: [admin] not authorized`
- `POST https://api.aem.live/acme-org/sites/acme-site/media/` with a JPEG → 403, same error

I need to define the query index and upload 20 product photos. You have no network access from here, so you cannot run anything.

## What I need

Write `ANSWER.md` in the project root with:

- why the last two calls are refused while the first two work
- whether logging out and in again with the helper will fix it
- what to use instead, and what I have to do for it

Do not change any other file.
