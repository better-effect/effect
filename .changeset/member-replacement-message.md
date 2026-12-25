---
'@better-effect/lint': patch
---

The `migrate-imports` report of a member with no mapping now names the replacement of its module, for example
one `wire` call for `Layer.scoped`. It has the new message id `fallbackMemberWithReplacement`.
