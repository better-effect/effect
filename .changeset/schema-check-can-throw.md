---
'@better-effect/lint': patch
---

`migrate-schema` now names a `Schema.makeFilter` whose check can throw, and `better-effect upgrade` lists it with SP-35, because such a throw now ends the decode as a defect, not an issue. The rewritten code is unchanged.
