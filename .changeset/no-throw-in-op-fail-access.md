---
'@better-effect/lint': patch
---

`no-throw-in-op` no longer offers `returnFail` where the inserted `fail` would not be the one of the op context: the function assigns that binding, or a nearer name hides it, or adding the parameter would change a name the body already uses. The throw is still reported. A body that redeclares the context binding with a function, or that declares a TypeScript `this` parameter, gets no suggestion either, nor does a body with no parameter that starts with a `'use strict'` directive.
