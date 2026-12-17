---
'@better-effect/lint': patch
---

The rule `no-io-outside-op` accepts a call of a synchronous door outside an op when the caller reads the `kind` of the result and does not unwrap it. A door that is awaited, and a result that is unwrapped or ignored, are still reported.
