---
'@better-effect/cli': patch
---

Step 1 of `better-effect check --fix` now rewrites allow-listed await-free `async` callbacks and test-local `airlock({ classify })` constructions in test files, and names each site it leaves for the agent. With `--agent`, those sites count as findings.
