import type {
  PLUGIN_PREFIX as PluginPrefixValue,
  borrowed as BorrowedValue,
  presets as PresetsValue,
} from '../presets.ts';
import type { checkFixMessages as CheckFixMessagesValue } from '../catalogue.ts';
import type {
  GENERATED_NAMES as GeneratedNamesValue,
  MAPPING as MappingValue,
  MAPPING_HASH as MappingHashValue,
} from '../mapping.ts';
import type {
  MESSAGE_KEYS as MessageKeysValue,
  MESSAGE_KEY_WINS as MessageKeyWinsValue,
} from '../mapping/site-keys.ts';

export { repoConfigs } from '../repo/repo-configs.ts';
export type { RepoConfigs } from '../repo/repo-configs.ts';
export { findUndeclaredUses } from '../kit/undeclared-uses.ts';
export type { UndeclaredUse } from '../kit/undeclared-uses.ts';
export { defineRow } from './define-row.ts';
export { findConflictingDepNames } from '../rules/no-conflicting-dep-names/conflicts.ts';
export type {
  DepDeclaration,
  DepNameConflict,
} from '../rules/no-conflicting-dep-names/conflicts.ts';

export declare const PLUGIN_PREFIX: typeof PluginPrefixValue;
export declare const borrowed: typeof BorrowedValue;
export declare const presets: typeof PresetsValue;
export declare const checkFixMessages: typeof CheckFixMessagesValue;
export declare const GENERATED_NAMES: typeof GeneratedNamesValue;
export declare const MAPPING: typeof MappingValue;
export declare const MAPPING_HASH: typeof MappingHashValue;
export declare const MESSAGE_KEYS: typeof MessageKeysValue;
export declare const MESSAGE_KEY_WINS: typeof MessageKeyWinsValue;
export type { BorrowedRule, PresetRules } from '../presets.ts';
