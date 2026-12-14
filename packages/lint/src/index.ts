export {
  BORROWED_TYPESCRIPT_FILES,
  OXLINT_PRESET_FILES,
  PLUGIN_PREFIX,
  borrowed,
  buildPresets,
  configs,
  presetRowIds,
  presets,
  renderOxlintPreset,
} from './presets.ts';
export type {
  BorrowedRule,
  FlatConfigEntry,
  PresetRules,
  RuleLevel,
  YagniPlugin,
} from './presets.ts';
export { plugin as default } from './presets.ts';
export { filterByCompilerFlags } from './compiler-flags.ts';
export type { CompilerFlags, FlagFilteredEntries, LeftOutRule } from './compiler-flags.ts';
export { FIX_MESSAGE_MISSING, checkFixMessages, rowOf } from './catalogue.ts';
export type { FixMessageFinding, FixMessagePlugin } from './catalogue.ts';
export type { CatalogueRow, CompilerFlag, CompilerFlagNeed } from './catalogue/row-types.ts';
export { CHECK_DEFAULTS } from './check-defaults.ts';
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
} from './mapping/entry-types.ts';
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
