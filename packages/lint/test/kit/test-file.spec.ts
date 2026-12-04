import { describe, expect, it } from '@rstest/core';
import { isTestFile } from '../../src/kit/test-file.ts';

describe('isTestFile', () => {
  const positive: readonly string[] = [
    'a.test.ts',
    'src/a.test.tsx',
    'src/a.spec.ts',
    'src/a.spec.js',
    'test/fixtures.ts',
    'test/deep/helper.ts',
    'packages/x/test/y.ts',
    'src/__tests__/z.ts',
    'src/test/a.ts',
    'test\\x.ts',
  ];
  for (const name of positive) {
    it(`[kit-phase3] accepts ${name}`, () => {
      expect(isTestFile(name)).toBe(true);
    });
  }

  const negative: readonly string[] = [
    'src/a.ts',
    'src/latest.ts',
    'src/test-utils.ts',
    'src/contest/a.ts',
    'src/spec.ts',
    'src/protest.ts',
    '',
  ];
  for (const name of negative) {
    it(`[kit-phase3] rejects "${name}"`, () => {
      expect(isTestFile(name)).toBe(false);
    });
  }
});
