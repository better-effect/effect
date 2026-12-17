import { describe, expect, it } from '@rstest/core';
import { effectiveRules } from '../../../../lint/test/support/effective-rules.ts';

const FLAT_ID = '@typescript-eslint/consistent-type-imports';
const OXLINT_ID = 'typescript/consistent-type-imports';
const OPTIONS = { prefer: 'type-imports', fixStyle: 'separate-type-imports' };
const VALUE = ['error', OPTIONS];

describe('DL-166 generated presets', () => {
  it('[DL-166] the type import rule is enabled in the ESLint root config only', async () => {
    const eslint = await effectiveRules('eslint', 'packages/core/src/index.ts');
    const oxlint = await effectiveRules('oxlint', 'packages/core/src/index.ts');
    expect(eslint[FLAT_ID]).toStrictEqual(VALUE);
    expect(oxlint[OXLINT_ID]).toBeUndefined();
  });
});
