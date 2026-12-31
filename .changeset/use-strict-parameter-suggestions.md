---
'@better-effect/lint': patch
---

`no-nested-run` and `forward-signal` no longer offer an edit that adds a destructured parameter to a function with a `'use strict'` directive, because the result does not parse. The reports stay.
