import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert } from '@rstest/core';
import { lookup } from '../../src/mapping.ts';
import type { MappingEntry } from '../../src/mapping/entry-types.ts';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '../../../..');
export const BUNDLES_DIR = resolve(REPO_ROOT, 'docs/conversion');
export const BUNDLES = [
  'C08-effect-core-01.md',
  'C09-effect-core-02.md',
  'C10-effect-core-03.md',
  'C11-effect-core-04.md',
  'C12-effect-core-05.md',
];

export function entryOf(module: string, member: string): MappingEntry {
  const entry = lookup(module, member);
  assert.isDefined(entry, `no entry for ${module}.${member}`);
  return entry;
}
