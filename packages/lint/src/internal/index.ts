export { changedHints, gateBlocks, repoConfigsFor, rootBlocks } from '../repo/repo-configs.ts';
export type { RepoConfigs } from '../repo/repo-configs.ts';
export type { HostBlock, RuleRow } from '../repo/rule-blocks.ts';
export { SCOPE_NAMES } from '../catalogue/scopes.ts';
export type { ScopeName, Scopes } from '../catalogue/scopes.ts';
export { findUndeclaredUses } from '../kit/undeclared-uses.ts';
export type { UndeclaredUse } from '../kit/undeclared-uses.ts';
export { defineRow } from './define-row.ts';
export { findConflictingDepNames } from '../rules/no-conflicting-dep-names/conflicts.ts';
export type {
  DepDeclaration,
  DepNameConflict,
} from '../rules/no-conflicting-dep-names/conflicts.ts';
