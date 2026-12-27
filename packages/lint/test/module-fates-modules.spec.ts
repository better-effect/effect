import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { MODULE_FATES, fateOf } from '../src/mapping.ts';

const MAX_MODULE_LINES = 400;
const FATE_COUNT = 149;
const SOURCE_DIR = path.resolve(import.meta.dirname, '../src/mapping');
const FATE_FILES: readonly string[] = Object.freeze([
  'module-fates.ts',
  'module-fates/bundle-c08.ts',
  'module-fates/bundle-c09.ts',
  'module-fates/bundle-c10.ts',
  'module-fates/bundle-c11.ts',
  'module-fates/bundle-c12.ts',
]);
const ORDER_DIGEST = 'd2297c09e45291185d76b5bce3837984e57d59352e3c885f80385c37b1b33b46';

const lineCount = (file: string): number =>
  readFileSync(path.join(SOURCE_DIR, file), 'utf8').replace(/\n$/, '').split('\n').length;

const isDeeplyFrozen = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every(isDeeplyFrozen));

const orderDigest = (): string =>
  createHash('sha256')
    .update(MODULE_FATES.map(({ module, source }) => `${module} ${source}`).join('\n'))
    .digest('hex');

describe('module fate modules', () => {
  it('[FTM-01] holds the fate table in one module per source bundle, each at most 400 lines', () => {
    for (const file of FATE_FILES) {
      expect(lineCount(file), file).toBeLessThanOrEqual(MAX_MODULE_LINES);
    }
  });

  it('[FTM-02] gives a fate table no caller can change, down to every row', () => {
    const [first] = MODULE_FATES;
    expect(isDeeplyFrozen(MODULE_FATES)).toBe(true);
    expect(() => Object.assign(MODULE_FATES, [first])).toThrow(TypeError);
    expect(() => Object.assign(first ?? {}, { target: 'changed' })).toThrow(TypeError);
  });

  it('[regression] keeps every module with its source, in the same order', () => {
    expect(MODULE_FATES).toHaveLength(FATE_COUNT);
    expect(orderDigest()).toBe(ORDER_DIGEST);
  });

  it('[regression] finds each row by its module name and nothing for an unknown name', () => {
    expect(MODULE_FATES.filter((fate) => fateOf(fate.module) !== fate)).toStrictEqual([]);
    expect(fateOf('NoSuchModule')).toBeUndefined();
    expect(fateOf('__proto__')).toBeUndefined();
  });
});
