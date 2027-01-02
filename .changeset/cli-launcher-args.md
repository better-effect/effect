---
'@better-effect/cli': patch
---

The agent step of `better-effect check --fix` now forwards cancellation to the agent process. The agent keeps the same confinement flags.
