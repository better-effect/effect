---
'@better-effect/lint': patch
---

The root entry drops names that only this repository uses. `presets`, `borrowed`, `PLUGIN_PREFIX`, `MAPPING`, `MAPPING_HASH`, `GENERATED_NAMES`, `MESSAGE_KEYS`, `MESSAGE_KEY_WINS`, `checkFixMessages` and the types `BorrowedRule` and `PresetRules` move to `@better-effect/lint/internal`. `configs`, `buildPresets`, `presetRowIds`, `renderOxlintPreset`, `OXLINT_PRESET_FILES` and `BORROWED_TYPESCRIPT_FILES` are removed from the root entry: read `plugin.configs` of the default export in place of `configs`.
