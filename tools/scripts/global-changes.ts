// Probe of global and prototype changes (G8 PC-056): imports one module in a fresh Node process and
// lists what the import added to, changed on or removed from `globalThis` and the built-ins.
// A test helper of `tools:test`.

/** A property of a watched object; `current` is the value read from a global with a getter and a setter. */
export type PropertyState = PropertyDescriptor & { readonly current?: unknown };

/** The own state of one watched object. */
export interface OwnerState {
  readonly prototype: object | null;
  readonly extensible: boolean;
  readonly properties: ReadonlyMap<PropertyKey, PropertyState>;
}

/** State of the watched objects, by identity. */
export type Snapshot = ReadonlyMap<object, OwnerState>;

/** Watched objects and the label each one is printed with. */
export type WatchedObjects = ReadonlyMap<object, string>;

/** Options of one probe. */
export interface GlobalChangesOptions {
  /** Bound of the child process, in milliseconds. */
  readonly timeoutMs?: number;
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** `globalThis` and every built-in object reachable from it. */
export const watchedObjects: () => WatchedObjects = () => notImplemented();

/** The prototype link, extensibility and own properties of each object. */
export const snapshotObjects: (objects: readonly object[]) => Snapshot = () => notImplemented();

/** One sorted line for each added, changed or removed part of a watched object. */
export const diffSnapshots: (
  before: Snapshot,
  after: Snapshot,
  labels: WatchedObjects,
) => readonly string[] = () => notImplemented();

/** The changes that importing the module makes, measured in a fresh process. */
export const globalChanges: (
  moduleUrl: string,
  options?: GlobalChangesOptions,
) => readonly string[] = () => notImplemented();

/** The file URL of every JavaScript export of every package under the directory, sorted. */
export const packageEntries: (packagesDir: string) => readonly string[] = () => notImplemented();
