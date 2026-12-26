---
'@better-effect/cli': patch
---

The `check --fix` agent step reads the optional list `better-effect.agentRules` in the root `package.json`, asks the agent once to repair a new finding of a listed rule, and does not apply a batch that still has one.
