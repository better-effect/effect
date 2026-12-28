import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { kernelBoundaryRule } from '../src/rules/kernel-boundary.ts';
import { noGenericErrorRule } from '../src/rules/no-generic-error.ts';
import { lintWith } from './support/parse.ts';

const SOURCES: readonly string[] = [
  'kit/typed.ts',
  'kit/create-rule.ts',
  'rules/migrate-gen/sync.ts',
  'rules/migrate-gen/typed-inline.ts',
  'rules/explicit-return-type/annotation.ts',
];

describe('raw sites of the lint source', () => {
  for (const source of SOURCES) {
    it(`[RS-01] ${source} has no kernel-boundary and no no-generic-error finding`, () => {
      const text = readFileSync(new URL(`../src/${source}`, import.meta.url), 'utf8');
      expect(lintWith(kernelBoundaryRule, text, [], source)).toStrictEqual([]);
      expect(lintWith(noGenericErrorRule, text, [], source)).toStrictEqual([]);
    });
  }

  it('[RS-02] [regression] the scan reports a throw of a generic Error', () => {
    const text = "export function f() { throw new Error('x'); }";
    expect(lintWith(noGenericErrorRule, text)).toHaveLength(1);
  });
});
