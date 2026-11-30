function notImplemented(...context: readonly unknown[]): never {
  throw new Error(`not implemented (${String(context.length)} arguments)`);
}

/** One value a file contributed to a rule's registry. */
export interface RegistryEntry<V> {
  readonly file: string;
  readonly value: V;
}

/** Per-rule store of values by package key. */
export interface Registry<V> {
  /** Replaces every entry the file contributed under `key`. */
  replaceFile(key: string, file: string, values: readonly V[]): void;
  /** Entries under `key` contributed by files other than `file`. */
  others(key: string, file: string): readonly RegistryEntry<V>[];
}

/** Directory of the nearest `package.json` (existence probe only, memoised); `''` when none. */
export function packageKeyOf(filename: string): string {
  return notImplemented(filename);
}

/** The per-process registry of a rule. */
export function registryFor<V>(ruleId: string): Registry<V> {
  return notImplemented(ruleId);
}

/** Empties every registry (tests). */
export function resetRegistries(): void {
  notImplemented();
}
