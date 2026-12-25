---
'@better-effect/cli': patch
'@better-effect/lint': patch
---

The public string values written as capital codes are lowercase now:

- `SiteInput.fallback.kind` and `SiteRecord.fallback.kind`: `F1` is `f1`, `F2` is `f2`, `F3` is `f3`.
- `RuleEngine`: `L1` is `l1`, `L2` is `l2`, `L1+L3` is `l1+l3`, `L3` is `l3`.
- `GroupID`: `IL` is `il`.

A reader of `report.json` or of `CATALOGUE` compares with the new value.
