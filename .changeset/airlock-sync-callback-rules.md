---
'@better-effect/lint': patch
---

The rules now know `airlockSync` as an airlock door. `no-raw-library-call` no longer reports a third-party call inside its callback. `forward-signal` now judges a cancellable third-party call there when the callback is in an op. `unwrap-at-edges` reports an `unwrap` there. The messages of `airlock-at-edges` name both doors, `airlock` and `airlockSync`.
