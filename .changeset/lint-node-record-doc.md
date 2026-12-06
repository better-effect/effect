---
'@better-effect/lint': patch
---

New internal shape guards in `packages/lint/src/kit/node-guards.ts`, and `asRecord` and `asNode` are total. The
`NodeRecord` type loses its doc block, so its API report marker becomes `(undocumented)`. No export is added,
removed or renamed, and no behaviour changes.
