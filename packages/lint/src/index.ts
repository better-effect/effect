// Public entry of @better-effect/lint. Named re-exports only (no wildcard re-exports).
export {
  OXLINT_PRESET_FILES,
  PLUGIN_PREFIX,
  borrowed,
  buildPresets,
  configs,
  plugin,
  presetRowIds,
  presets,
  renderOxlintPreset,
  repoConfigs,
} from './presets.ts';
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
export { MAPPING, MAPPING_HASH } from './mapping.ts';
export type {
  Confidence,
  FixKind,
  GeneratedModuleId,
  GroupId,
  GuideAnchor,
  MappingEntry,
  RuleId,
  SiteOutcome,
  TargetPackage,
} from './mapping.ts';
