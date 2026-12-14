---
'@better-effect/lint': patch
'@better-effect/cli': patch
---

Add the `disable-needs-reason` lint rule. It is an error in every preset: an inline lint disable comment that names no rule, or gives no reason after `--`, is reported with the fix to make. `better-effect check` now prints the number of lint disable comments on its progress line and returns it as `progress.disables`.
