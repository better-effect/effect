---
'@better-effect/cli': patch
---

`better-effect check` reports three more ids. CK-07 lists the fallback sites of the last upgrade report
and CK-08 lists markdown lines that name a retired API; both are notes that never fail the run. CK-12
fails the run when a source imports a removed export or a removed package. `CheckResult` gains an
optional `notes` list.
