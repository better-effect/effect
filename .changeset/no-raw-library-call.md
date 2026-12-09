---
'@better-effect/lint': patch
---

The rule `no-raw-throwing-call` is now `no-raw-library-call`, with no alias. With type information, it skips a call only when the result type rules out `then`.
