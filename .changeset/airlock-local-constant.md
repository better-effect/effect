---
'@better-effect/lint': patch
---

Six rules that read airlock callbacks (`unwrap-at-edges`, `no-orphan-promise`, `no-signal-swallow`, `no-promise-all-in-op`, `no-instant-network-retry`, `no-raw-library-call`) now recognise an airlock constant declared inside a function, and a shadowing binding of the same name is no longer an airlock. A `let` or `var` bound to `airlock(...)` is no longer an airlock: write `const`.
