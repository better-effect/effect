export { changedHints, gateBlocks, repoConfigsFor, rootBlocks } from '../repo/repo-configs.ts';
export type { RepoConfigs, RepoSettings } from '../repo/repo-configs.ts';
export type {
  HostBlock,
  InternalGate,
  InternalLevel,
  InternalSetting,
  LintHost,
  RuleRow,
} from '../repo/rule-blocks.ts';
export { scopeRef } from '../repo/scopes.ts';
export type { RepoLayout, Scope, ScopeRef, Scopes } from '../repo/scopes.ts';
export { deepFreeze } from '../catalogue/freeze.ts';
export { NAMING_OPTIONS } from '../catalogue/rows/naming.ts';
export { STRICT_BOOLEAN_OPTIONS } from '../catalogue/strict-boolean.ts';
export { findUndeclaredUses } from '../kit/undeclared-uses.ts';
export type { UndeclaredUse } from '../kit/undeclared-uses.ts';
export { defineRow } from './define-row.ts';
export { findConflictingDepNames } from '../rules/no-conflicting-dep-names/conflicts.ts';
export type {
  DepDeclaration,
  DepNameConflict,
} from '../rules/no-conflicting-dep-names/conflicts.ts';

export { PLUGIN_PREFIX, presets } from '../presets.ts';
export { borrowed } from '../presets/borrowed.ts';
export type { BorrowedRule } from '../presets/borrowed.ts';
export type { PresetRules } from '../presets.ts';
export { CATALOGUE, checkFixMessages } from '../catalogue.ts';
export { GENERATED_NAMES, KNOWN_NAMES, MAPPING, MAPPING_HASH } from '../mapping.ts';
export { MESSAGE_KEYS, MESSAGE_KEY_WINS } from '../mapping/site-keys.ts';
export { NAME_LENGTH_RULE } from '../name-length.ts';
export type { KnownName } from '../mapping/entry-types.ts';
export { callSpecOf } from '../rules/migrate-combinators/suggest.ts';
export type { CallSpec, TextOf } from '../rules/migrate-combinators/suggest.ts';
export type { CoreCallee } from '../kit/core-callee.ts';
export type { NodeRecord } from '../kit/ast.ts';
