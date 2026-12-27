---
'@better-effect/lint': patch
---

Preset names use the names that typescript-eslint uses for its type-checked tiers.

| Old name | New name                   |
| -------- | -------------------------- |
| `typed`  | `recommended-type-checked` |
| none     | `strict-type-checked`      |
| none     | `adopt`                    |

The type-checked tiers include their base rules. `adopt` sets strict rules to warnings.

Breaking: `typed` is removed. Use `recommended-type-checked` for the recommended tier with its type-checked rules, or use `strict-type-checked` for the strict tier with its type-checked rules.
Breaking: `all` is removed from `BetterEffectLintPlugin['configs']`. The plugin does not ship an `all` config.
