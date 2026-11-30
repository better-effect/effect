// Public entry of @better-effect/lint. Named re-exports only (no wildcard re-exports).
export { PLUGIN_PREFIX, borrowed, buildPresets, configs, plugin, presets } from './presets.ts';
export type {
  Borrowed,
  BorrowedRule,
  FlatConfigEntry,
  PresetRules,
  Presets,
  RuleLevel,
  YagniPlugin,
} from './presets.ts';
export { plugin as default } from './presets.ts';
