import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export interface RegistryEntry<V> {
  readonly file: string;
  readonly value: V;
}

export interface Registry<V> {
  replaceFile: (key: string, file: string, values: readonly V[]) => void;
  others: (key: string, file: string) => readonly RegistryEntry<V>[];
}

export function packageKeyOf(filename: string): string {
  if (filename === '') return '';
  let directory = dirname(resolve(filename));
  while (!existsSync(join(directory, 'package.json'))) {
    const parent = dirname(directory);
    if (parent === directory) return '';
    directory = parent;
  }
  return directory;
}

export function createRegistry<V>(): Registry<V> {
  const byKey = new Map<string, readonly RegistryEntry<V>[]>();
  return {
    replaceFile(key, file, values) {
      const kept = (byKey.get(key) ?? []).filter((entry) => entry.file !== file);
      byKey.set(key, [...kept, ...values.map((value) => ({ file, value }))]);
    },
    others(key, file) {
      return (byKey.get(key) ?? []).filter((entry) => entry.file !== file);
    },
  };
}
