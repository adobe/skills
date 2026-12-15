# Personalization detection: http://127.0.0.1:4790

Pages scanned and probed: /, /about. Visitors: base, base-2, mobile, consent, returning, campaign, search-referrer, language, vendor-off.

| page | region | side | criterion | disposition | confidence |
|---|---|---|---|---|---|
| / | #hero | client | device: mobile | rules | high |
| / | #welcome | client | visitor: returning (new section) | rules | high |
| / | #promo | client | segment (Web SDK activity 111) | api (alt. target) | medium |
| / | #rotator | client | — | noise | high |
| / | #campaign | client | param: utm_campaign=spring-sale | rules | high |
| / | #greeting | client | Accept-Language | locale | high |
| / | #members | server | visitor: returning | rules | high |

Owner questions: see personalization-inventory.json `openQuestions`.
