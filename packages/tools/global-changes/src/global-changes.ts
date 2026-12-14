import { notImplemented } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import type { GlobalProbeError } from './errors.ts';

export { diffSnapshots, snapshotObjects, watchedObjects } from './global-changes-probe.ts';
export type {
  OwnerState,
  PropertyState,
  Snapshot,
  WatchedObjects,
} from './global-changes-probe.ts';

export interface GlobalChangesOptions {
  readonly timeoutMs?: number;
  readonly conditions?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface PackageEntriesOptions {
  readonly published?: boolean;
}

type Probed<A> = SyncResult<A, GlobalProbeError>;

export const SOURCE_CONDITION = '@better-effect/source';

export const ENTRY_CONDITIONS: readonly string[] = Object.freeze([
  SOURCE_CONDITION,
  'import',
  'default',
]);

export const PROBE_TIMEOUT_MS = 30_000;

export const PROBE_CONDITIONS: readonly string[] = Object.freeze([SOURCE_CONDITION]);

export const FOLLOWED_CONDITIONS: readonly string[] = Object.freeze(['node', 'import', 'default']);

export const IGNORED_CONDITIONS: readonly string[] = Object.freeze([
  SOURCE_CONDITION,
  'development',
  'types',
  'require',
]);

export const PLAIN_TARGET: RegExp = Object.freeze(
  /^(?!.*\/node_modules(?:\/|$))\.\/[\w@+*-][\w.@+*-]*(?:\/[\w@+*-][\w.@+*-]*)*$/iu,
);

export const globalChanges: (
  moduleUrl: string,
  options?: GlobalChangesOptions,
) => Op<Probed<readonly string[]>> = notImplemented;

export const packageEntries: (
  packagesDir: string,
  options?: PackageEntriesOptions,
) => Op<Probed<readonly string[]>> = notImplemented;
