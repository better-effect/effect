import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { GlobalProbeError } from './errors.ts';

export { GlobalProbeError };

export type PropertyState = PropertyDescriptor & { readonly current?: unknown };

export interface OwnerState {
  readonly prototype: object | null;
  readonly extensible: boolean;
  readonly properties: ReadonlyMap<PropertyKey, PropertyState>;
}

export type Snapshot = ReadonlyMap<object, OwnerState>;

export type WatchedObjects = ReadonlyMap<object, string>;

export interface GlobalChangesOptions {
  readonly timeoutMs?: number;
  readonly conditions?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface PackageEntriesOptions {
  readonly published?: boolean;
}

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

export const PACKAGES_DIR = 'packages';

export const NODE_OPTIONS_VARIABLE = 'NODE_OPTIONS';

export const EXIT_FINDINGS = 1;

export const EXIT_ERROR = 2;

export const watchedObjects: () => WatchedObjects = notImplemented;

export const snapshotObjects: (objects: readonly object[]) => Snapshot = notImplemented;

export const diffSnapshots: (
  before: Snapshot,
  after: Snapshot,
  labels: WatchedObjects,
) => readonly string[] = notImplemented;

export const globalChanges: (
  moduleUrl: string,
  options?: GlobalChangesOptions,
) => SyncResult<readonly string[], GlobalProbeError> = notImplemented;

export const packageEntries: (
  packagesDir: string,
  options?: PackageEntriesOptions,
) => SyncResult<readonly string[], GlobalProbeError> = notImplemented;

export const main: (args: readonly string[], cwd: string) => number = notImplemented;
