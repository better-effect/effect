---
'@better-effect/cli': patch
---

A generated airlock starts with the line `// better-effect template <id> <version>`. `better-effect check`
warns with `be/airlock-differs-from-template` when the code of such a file differs from the latest
template, and it never overwrites the file. `check --fix` applies no mechanical fix to a file with this
line and names the file instead.
