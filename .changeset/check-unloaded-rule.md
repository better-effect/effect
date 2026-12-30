---
'@better-effect/cli': patch
---

`check` no longer reports a disable comment for a rule of another tool as a finding. A disable of `@better-effect/<rule>` now silences that finding, and `check --fix` keeps disable comments.
