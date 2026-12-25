---
'@better-effect/lint': patch
---

The `recommended` preset, and the oxlint file `recommended.json`, now warn on three core limits: `complexity` 15,
`max-depth` 4 and `max-lines-per-function` 600. The `strict` preset reports 10, 3 and 400 as errors, and `adopt` warns at
the strict values. Blank lines and comments do not count as lines. The package exports the six values, for example
`DEFAULT_RECOMMENDED_COMPLEXITY` and `DEFAULT_STRICT_MAX_DEPTH`. Fix a finding by moving a group of branches into a named
helper, by returning early, or by extracting named steps into functions of their own.
