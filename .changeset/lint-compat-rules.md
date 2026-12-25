---
'@better-effect/lint': minor
---

Add eight `no-legacy-*` rules, generated from the compat table, to the `migrate-from-effect` preset at warn, and the `CompatRuleName` type.

Breaking: the option `minMs` of `no-suspicious-duration` is now `minimum`, with the same meaning and the same default, and `minMs` is refused.
