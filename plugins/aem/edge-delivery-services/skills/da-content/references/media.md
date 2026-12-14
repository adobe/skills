# Media: storage, formats, limits

Conventions for binaries in DA / Experience Workspace. Carried over from the
previous reference without a fresh live check, except where marked
**checked**. Authoring and upload rules are in `../SKILL.md`.

## Where binaries live

DA accepts any file under `{org}/{repo}/<path>` and serves it at
`https://content.da.live/{org}/{repo}/<path>`. Three patterns:

| Pattern | Path | Use |
|---|---|---|
| Dot-folder (editor drag and drop) | `/{parent}/.{docname}/<file>` | One author, one document. Copies are not shared between documents |
| `/media` folder | `/media/<any depth>/<file>`, created on first PUT | Shared assets, scripted or migration uploads, survives document renames. Branch-independent |
| AEM Assets DAM | AEMaaCS URLs | Governed assets; not written by the DA source API |

Reference an uploaded image with its absolute `content.da.live` URL.
Relative paths never work (they resolve against the editor URL).
Re-uploading a changed PNG/JPG needs a new preview of the pages using it.

## What gets delivered

DA stores any type; the pipeline delivers only:

- Media Bus (hashed, responsive variants, permanent cache): PNG, JPG, AVIF,
  WEBP, MP4. GIF goes through it without variants.
- Content Bus (original bytes, updated by preview/publish): SVG, PDF, JSON,
  ICO, WOFF2, HTML.

OTF, TTF, WOFF, ZIP, MP3, AVI and MOV are not delivered; use WOFF2, the code
repo or external hosting. The detected type must match the extension (a
WEBP renamed `.png` does not deliver). Send the matching `Content-Type` on
the multipart part.

The DA editor refuses WEBP, but the source API accepts it and the pipeline
delivers it with variants.

## Limits

| Type | Cap |
|---|---|
| PNG, JPG, AVIF, WEBP, PDF | 20 MB |
| MP4 | 36 MB |
| ICO | 16 KB |
| SVG | **40 KB** (**checked**: standalone preview returns 409 `AEM_BACKEND_SVG_TOO_BIG`; a page referencing an over-cap SVG was previously seen failing with 409 `AEM_BACKEND_FETCH_FAILED` "Images N have failed validation") |

The SVG cap applies to SVGs the preview fetches for `<img>`. SVGs served from
the code repo (`/icons/`) have no cap. To fit: run SVGO, reduce coordinate
precision, replace embedded rasters, or rasterize. Check `content-length` of
every referenced SVG before previewing.

Sources are never upscaled; upload at the largest size you need (about
2000 px wide, 2400 for a retina 1200 px hero).

## Source Bus (api.aem.live)

**Checked** 2026-12-07 on a Source Bus site. Calls use the **da-auth** Bearer
token; `{base}` is `https://api.aem.live/{org}/sites/{site}`. API reference:
https://www.aem.live/docs/api.html.

**Image already on a public URL**: no upload. Reference it in the page and
`POST {base}/source/{path}.html`: the API downloads it, stores it in the media
bus and rewrites the `src` to the hashed `media_` URL.

**Local image** (not reachable by URL):

1. Upload: `PUT {base}/source/media/<path>.jpg` with `Content-Type: image/jpeg`
   and the raw bytes (not a multipart form).
2. Preview it: `POST {base}/preview/media/<path>.jpg`.
3. `https://main--{site}--{org}.aem.page/media/<path>.jpg` now answers `301`
   to `/media/<dir>/media_<hash>.jpg`. Read that `Location` without following
   it.
4. Reference the absolute hashed URL in the page:
   `https://main--{site}--{org}.aem.page/media/<dir>/media_<hash>.jpg`.
   It delivers as a responsive `<picture>`. Referencing the unhashed
   `/media/<path>.jpg` delivers a plain `<img>` without variants.

A file name starting with `_` is refused (`PUT` returns 400, empty body).
