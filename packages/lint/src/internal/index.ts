import { notImplemented } from '@better-effect/kernel';
import type { NodeRecord } from '../kit/ast.ts';
import type { CoreCallee } from '../kit/core-callee.ts';
import type { KnownName } from '../mapping/entry-types.ts';
import type { CallSpec, TextOf } from '../rules/migrate-combinators/suggest.ts';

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

export { PLUGIN_PREFIX, borrowed, presets } from '../presets.ts';
export type { BorrowedRule, PresetRules } from '../presets.ts';
export { CATALOGUE, checkFixMessages } from '../catalogue.ts';
export { GENERATED_NAMES, MAPPING, MAPPING_HASH } from '../mapping.ts';
export { MESSAGE_KEYS, MESSAGE_KEY_WINS } from '../mapping/site-keys.ts';

export type { CallSpec, CoreCallee, KnownName, NodeRecord, TextOf };
export declare const KNOWN_NAMES: readonly KnownName[];
export const callSpecOf: (
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
  hoisted?: ReadonlySet<string>,
) => CallSpec | undefined = notImplemented;
