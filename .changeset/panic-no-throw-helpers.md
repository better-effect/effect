---
'@better-effect/cache': patch
'@better-effect/cli': patch
'@better-effect/schema': patch
'@better-effect/test': patch
'@better-effect/wire': patch
---

The throw helpers in `airlocks/` (`refuse`, `rethrow`, `raise` and the expect failure helper) are gone. Each call site calls `panic` directly. The thrown values, error names and messages are unchanged.
