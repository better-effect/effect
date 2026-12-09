---
'@better-effect/cli': patch
---

`better-effect check --fix --agent` now gives each isolated checkout a folder name that no other run can take, and a refused checkout shows the reason that git gave.
