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
export { FIX_MESSAGE_MISSING, checkFixMessages } from './catalogue.ts';
export type { FixMessageFinding, FixMessagePlugin } from './catalogue.ts';
export { CHECK_DEFAULTS } from './check-defaults.ts';
export { RULE_ALIASES } from './kit/rule-aliases.ts';
export type { CheckDefaults } from './check-defaults.ts';
export { GENERATED_NAMES, KNOWN_NAMES, MAPPING, MAPPING_HASH } from './mapping.ts';
export { MESSAGE_KEYS, MESSAGE_KEY_WINS } from './mapping/site-keys.ts';
export type {
  Confidence,
  FixKind,
  GeneratedName,
  GeneratedModuleId,
  GroupId,
  GuideAnchor,
  KnownName,
  MappingEntry,
  RuleId,
  SiteOutcome,
  TargetPackage,
} from './mapping.ts';
export type { RuleHints } from './kit/cross-file-hints.ts';
export { callSpecOf } from './rules/migrate-combinators/suggest.ts';
export type { CallSpec, TextOf } from './rules/migrate-combinators/suggest.ts';
export type { CoreCallee } from './kit/core-callee.ts';
export type { NodeRecord } from './kit/ast.ts';
export type {
  BetterEffectLintPlugin,
  QualifiedRuleName,
  RuleMeta,
  RuleModule,
  RuleName,
  RuleNeeds,
  RuleOptions,
  Severity,
} from './types.ts';
