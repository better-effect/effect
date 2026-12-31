---
'@better-effect/cli': patch
---

`better-effect check` reports CK-16 when `all`, `wire` or `airlock` calls written by the last upgrade lack the option that preserves Effect behaviour. The report records the `missingOptionsBefore` counts for calls that existed before the upgrade.
