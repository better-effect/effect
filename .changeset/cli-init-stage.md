---
'@better-effect/cli': patch
---

`upgrade` runs an `init` stage after the preflight. The stage prints the detected layout, platform and React setup, and writes no file. `UpgradeStages` has a new `init` member.
