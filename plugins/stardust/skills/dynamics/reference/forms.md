# Forms

## 1. Record the live form as a definition — controls, not `<form>` tags

`scripts/snapshot-forms.mjs` collects content-area `input/select/textarea` controls (chrome, search,
consent, login excluded; forms inside dialogs included), groups radio/checkbox by name, reads label,
section heading, required, options **after settle** (servers ship selects empty and fill them
client-side), conditional visibility, the submit label and hidden field names, and flags
`piiSignals` and `protection`. Output `data/forms/<name>.json` with provenance. Forms
the source has retired become the same notice, not a form.

## 2. Key the inventory on name + field signature, never on `action`

Modern forms carry no action (endpoint injected at runtime) or no form tag at all. Field-signature
→ disposition heuristics that held across sites: `tel:amount,rate,term` = calculator
(`client-only`); `select:score,issuer` = in-DOM filter (`client-only`); `text:q` / `role=search` =
site search (`index-backed`, needs a results page); email + message = intake (`rebuild-native`,
`needs-backend`).

## 3. Decide the intake by content source

| content source | sheet intake | interim | production |
|---|---|---|---|
| SharePoint / Google Drive | POST to the published `incoming` sheet works | sheet | sheet, forms service, vendor endpoint |
| Document Authoring | **none** (origin `.json` POST → 405, admin form endpoint → 404) | definition-driven block + configurable endpoint + **local capture with an explicit "no backend connected" message** | forms service, the customer's endpoint on the production host, or a relay the owner runs |

Never pretend: a form that sends nothing yet says so at its end, in a sentence of ours that the visitor sees, on an
element with the attribute `data-not-sent`. The source's own thank-you does not appear there: it says that it was sent.
`form-flow` with `sends: false` goes through the form to its last step and fails without that sentence.

## 4. The block — or the widget

Definition-driven with no authored copy is a widget (`widgets/forms/<name>`, mounted as
`<p><a href="/widgets/forms/<name>.html?definition=/data/forms/<name>.json">…</a></p>`); a form with
authored `Intro` / `Success` rows, or field rows, stays a block (optional `Action`). Either way:
sections, selects with a placeholder option, choice groups, required marks, validation copy
from the live page's code (never by sending its form), dependent fields follow their controlling option, **empty submission refused**, honeypot
instead of the source's anti-forgery token; a recorded `protection` (captcha) renders the same
widget in the same slot with the vendor's published always-pass test key and posts its response
field with the data — the owner's real key, domain allowlist and server-side verify are one
`needs-backend` decision row, **never a silent drop**; posts `{ data, page, timestamp }` as JSON to
`Action` or a per-page endpoint in `scripts/site-config.js` (empty = native post). Vendor-backed
flows **cannot be replayed off-origin**: keep the token fetch client-side and let the owner name the
vendor form id and field mapping.

## 5. Regulated data — hard rule

`regulated-pii` (SSN, date of birth, financial account, minors, ID upload): rebuild the UI with
submission **blocked** until a human configures the secured endpoint; never route to a sheet or a
generic handler; never replicate a payment or card capture on a sandbox (triage.md rule 3).

## 6. Verify (flow)

Only `dynamics-check.mjs` type `form-flow` presses a send button, empty or filled, and on our own page only: never by
hand, never on the live page. Empty submit → refused with the live wording; filled submit → sent to the right address;
success copy shown; no page errors. A send to another host is caught and answered by the check: it never arrives, and a
pass says nothing about that service. The final report names each form whose service was not tried, for the owner.
