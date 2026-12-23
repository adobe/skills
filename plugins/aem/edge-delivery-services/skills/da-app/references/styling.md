# Style guide for apps

Use these styles for every app, so that apps built with this skill share the same elements and feel at home in da.live. The shell only sets the iframe; the app styles its whole page. The values are the Spectrum 2 tokens da.live serves, checked on 2026-12-23.

## Basics

Copy the values you need into the app's CSS. Linking `https://da.live/nx2/styles/styles.css` also works (it is served with `access-control-allow-origin: *`), but its address is not documented, it can change under the app, and offline tests lose the look.

- Tokens: `nx2/styles/styles.css` (`--s2-*`). Components: `nx2/styles/buttons.css`, `form.css`, and `nx2/blocks/shared/{segmented-btn/segmented,dialog/dialog,search/search,toast/toast}.css`.
- **Light only.** The tokens use `light-dark()`, but da.live pins `color-scheme: light`, even in its `.dark-scheme` class, and sends the iframe no theme. An app that follows the system's dark mode clashes with the shell around it: set `color-scheme: light`.
- **Font:** Adobe Clean, 400 and 700 only (800 renders as the bold file). Load it with `@font-face` from `https://da.live/nx2/styles/fonts/adobe-clean-regular.woff2` and `adobe-clean-bold.woff2`; never copy the files into a site repo (the font is licensed). Naming `"Adobe Clean"` in `font-family` without loading it shows the fallback on most machines.

## Elements

| Part | Value |
|---|---|
| Page | `#fff`, content 1200px wide, 64px above, 24px at the sides |
| Text | 14px/1.5 `#292929`; secondary `#505050`; titles `#131313` |
| Title, section heading | 36px bold; 20px bold |
| Button | 32px high, radius 16px, padding 7px 12px, 14px bold; main `#3b63fb` (hover `#274dea`) with white text; others transparent with `inset 0 0 0 2px #dadada` (hover `#e1e1e1`); disabled opacity .4; active `scale(.97)` |
| Segmented control | `#e9e9e9`, radius 9px, padding and gap 2px; segments 32px, radius 7px, `#505050`; the active one `#fff` |
| List row | no box, 1px `#e1e1e1` between rows; title 16px bold, details 14px `#505050`, button on the right |
| Card | `#f8f8f8`, radius 16px, padding 16px, no border |
| Input | 32px high, 2px `#8f8f8f` border (`#dadada`, the token da.live uses, misses the 3:1 contrast of WCAG 1.4.11), radius 8px, padding 0 12px; search radius 16px |
| Empty state | `#f3f3f3`, radius 8px, padding 24px, centred 16px text |
| Dialog | at most 480px, padding 32px, 1px `#e1e1e1`, radius 8px, title 18px bold, buttons bottom right |

- Risky choice: a red (`#d73220`) outlined button beside a blue Cancel, as in the shell's trust dialog.
- Badges and tabs: build them from the same tokens.
- Focus: a visible 2px `#3b63fb` outline on every control.

## No jumps while loading

- Preload both font files (`<link rel="preload" as="font" type="font/woff2" crossorigin>`) and use `font-display: swap`.
- Put a size-matched fallback after Adobe Clean, so text does not re-wrap when the font arrives: a second `@font-face` with `src: local("Arial")` and `size-adjust: 89.9%` (regular) or `87.5%` (bold).
- The list arrives after the SDK handshake, a second or more after the page: keep its place, or show what sits below it only once it is there.
- da.live's side panel can take a large part of the window: check about 800px as well as phone widths.

## Ready-made components

Form controls: `https://da.live/nx2/public/sl/components.js` (`sl-button`, `sl-input`, `sl-select`, `sl-textarea`, `sl-dialog`). Icons: `https://da.live/img/icons/s2-icon-<name>-20-n.svg`. The shared components in `nx2/blocks/shared/*` import the bare specifier `da-lit`, so the page needs `<script type="importmap">{"imports":{"da-lit":"https://da.live/deps/lit/dist/index.js"}}</script>`. Style guide: https://main--da-nx--adobe.aem.live/docs/style-guide/style-guide.html. Not tried in our app: loading the shared components cross-origin.
