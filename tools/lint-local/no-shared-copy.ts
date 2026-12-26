import { notImplemented } from '@better-effect/kernel';
import type { CreateOnceRule } from '@oxlint/plugins';
import type { SharedHelperEntry } from './shared-helpers.ts';

export const MIN_HELPER_TOKENS = 12;

export const GUARD_COPY_FILES: readonly string[] = Object.freeze([]);

export interface SharedHelper {
  readonly entry: SharedHelperEntry;
  readonly shape: string;
  readonly guardsUnknown: boolean;
}

export interface SharedHelpers {
  readonly helpers: readonly SharedHelper[];
  readonly aliases: ReadonlyMap<string, string>;
}

export type ReadHome = (home: string) => string;

export const sharedHelpersFrom: (
  entries: readonly SharedHelperEntry[],
  readHome: ReadHome,
) => SharedHelpers = notImplemented;

export const createNoSharedCopy: (load: () => SharedHelpers) => CreateOnceRule = notImplemented;
