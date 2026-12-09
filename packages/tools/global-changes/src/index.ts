export {
  EXIT_ERROR,
  EXIT_FINDINGS,
  NODE_OPTIONS_VARIABLE,
  PACKAGES_DIR,
  main,
} from './check-built-globals.ts';
export { GlobalProbeError } from './errors.ts';
export {
  ENTRY_CONDITIONS,
  FOLLOWED_CONDITIONS,
  IGNORED_CONDITIONS,
  PLAIN_TARGET,
  PROBE_CONDITIONS,
  PROBE_TIMEOUT_MS,
  SOURCE_CONDITION,
  diffSnapshots,
  globalChanges,
  packageEntries,
  snapshotObjects,
  watchedObjects,
} from './global-changes.ts';
export type {
  GlobalChangesOptions,
  OwnerState,
  PackageEntriesOptions,
  PropertyState,
  Snapshot,
  WatchedObjects,
} from './global-changes.ts';
