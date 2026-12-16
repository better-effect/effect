import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPO_ROOT, effectiveRules } from '../../../../lint/test/support/effective-rules.ts';

const RULE = '@typescript-eslint/promise-function-async';
const FILE = path.relative(REPO_ROOT, import.meta.filename);

describe('the promise-function-async catalogue row', () => {
  it('[PF-1] ESLint enforces the rule', async () => {
    expect((await effectiveRules('eslint', FILE))[RULE]).toBe('error');
  });

  it('[PF-2] [regression] the oxlint host carries no entry for the rule', async () => {
    expect((await effectiveRules('oxlint', FILE))[RULE]).toBeUndefined();
  });
});
