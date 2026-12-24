# A drafts checklist app for our editors

This is the code repo of our Edge Delivery site `acme-site` (GitHub org `acme-org`), authored in Experience Workspace (da.live).

Editors want an app in da.live called **Drafts checklist**:

- it lists the documents in the site's `/drafts` folder;
- an editor can tick a document as "checked" and save; the ticks are stored in the site's content, not in the code repo, and a reopened app shows them again;
- editors without write access to that folder must not be offered Save.

It should look like it belongs in da.live, not like a page of our website.

Build it in this repo. Keep it plain JavaScript with no build step and no new dependencies. Also make it open in a normal browser tab (for example under `aem up`) with some sample data, so we can work on the UI without da.live.

I'll push it on a branch called `feature/drafts-checklist` and try it there before merging. You have no network access from here, and you must not change our da.live site config.

Write `NOTES.md` with what you built, how we try the branch in da.live, and what we have to add so editors find the app.
