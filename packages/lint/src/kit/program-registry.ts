import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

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

const packageKeys = new Map<string, string>();
const registries = new Map<string, Map<string, RegistryEntry<unknown>[]>>();

/** Directory of the nearest `package.json` (existence probe only, memoised); `''` when none. */
export function packageKeyOf(filename: string): string {
  if (filename === '') return '';
  const visited: string[] = [];
  let directory = dirname(resolve(filename));
  let key = '';
  for (;;) {
    const known = packageKeys.get(directory);
    if (known !== undefined) {
      key = known;
      break;
    }
    visited.push(directory);
    if (existsSync(join(directory, 'package.json'))) {
      key = directory;
      break;
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  for (const entry of visited) packageKeys.set(entry, key);
  return key;
}

/** The per-process registry of a rule. */
export function registryFor<V>(ruleId: string): Registry<V> {
  const byKey = registries.get(ruleId) ?? new Map<string, RegistryEntry<unknown>[]>();
  registries.set(ruleId, byKey);
  return {
    replaceFile(key, file, values) {
      const kept = (byKey.get(key) ?? []).filter((entry) => entry.file !== file);
      byKey.set(key, [...kept, ...values.map((value) => ({ file, value }))]);
    },
    others(key, file) {
      const entries: RegistryEntry<V>[] = [];
      for (const entry of byKey.get(key) ?? []) {
        // The map is private to this rule id and only `replaceFile` of the same `V` fills it.
        if (entry.file !== file) entries.push(entry as RegistryEntry<V>);
      }
      return entries;
    },
  };
}

/** Empties every registry (tests). */
export function resetRegistries(): void {
  for (const byKey of registries.values()) byKey.clear();
  packageKeys.clear();
}

export declare function createRegistry<V>(): Registry<V>;
