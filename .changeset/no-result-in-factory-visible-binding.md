---
'@better-effect/lint': patch
---

`no-result-in-factory` no longer reports or judges a local `wire`, `ok` or `err` that shadows the import. A local type or interface with the name of an import no longer hides that import from the rules that check a callee's binding.
