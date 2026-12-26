export {
  BORROWED_TYPESCRIPT_FILES,
  OXLINT_PRESET_FILES,
  PLUGIN_PREFIX,
  buildPresets,
  configs,
  presetRowIds,
  presets,
  renderOxlintPreset,
} from './presets.ts';
export type { FlatConfigEntry, PresetRules, YagniPlugin } from './presets.ts';
export { plugin as default } from './presets.ts';
export { borrowed } from './presets/borrowed.ts';
export type { BorrowedRule } from './presets/borrowed.ts';
export { filterByCompilerFlags } from './compiler-flags.ts';
export type { CompilerFlags, FlagFilteredEntries, LeftOutRule } from './compiler-flags.ts';
export { FIX_MESSAGE_MISSING, checkFixMessages, rowOf } from './catalogue.ts';
export type { FixMessageFinding, FixMessagePlugin } from './catalogue.ts';
export type {
  CatalogueRow,
  CompilerFlag,
  CompilerFlagNeed,
  RuleNeeds,
} from './catalogue/row-types.ts';
export { CHECK_DEFAULTS } from './check-defaults.ts';
export {
  DEFAULT_RECOMMENDED_COMPLEXITY,
  DEFAULT_RECOMMENDED_MAX_DEPTH,
  DEFAULT_RECOMMENDED_MAX_LINES_PER_FUNCTION,
  DEFAULT_STRICT_COMPLEXITY,
  DEFAULT_STRICT_MAX_DEPTH,
  DEFAULT_STRICT_MAX_LINES_PER_FUNCTION,
} from './limits.ts';
export { GENERATED_NAMES, KNOWN_NAMES, MAPPING, MAPPING_HASH } from './mapping.ts';
export { MESSAGE_KEYS, MESSAGE_KEY_WINS } from './mapping/site-keys.ts';
export type {
  Confidence,
  FixKind,
  GeneratedName,
  GeneratedModuleID,
  GroupID,
  GuideAnchor,
  KnownName,
  MappingEntry,
  RuleID,
  SiteOutcome,
  TargetPackage,
} from './mapping/entry-types.ts';
export type { CompatRuleName } from './compat/generated.ts';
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
  RuleOptions,
  Severity,
} from './types.ts';
