import { describe, expect, it } from '@rstest/core';
import { effectiveRules } from './support/effective-rules.ts';

const RULE = '@typescript-eslint/promise-function-async';
const NORMAL_FILES: readonly string[] = [
  'packages/core/src/a.ts',
  'packages/core/test/a.spec.ts',
  'tools/scripts/a.ts',
  'packages/kernel/src/a.ts',
];
const FAKE_CLOCK = 'packages/kernel/src/fake-clock.ts';
const EXCEPTION_FILES: readonly string[] = [
  FAKE_CLOCK,
  'packages/kernel/src/internal/invoke.ts',
  'packages/kernel/test/fake-clock.spec.ts',
  'packages/test/test/fake-clock.spec.ts',
  'packages/core/test/transform.spec.ts',
];
const ENDED_EXCEPTION_FILES: readonly string[] = [
  'packages/core/test/resource.spec.ts',
  'packages/test/test/support/async.ts',
  'tools/scripts/vocabulary-check.ts',
  'packages/tools/behaviour-coverage/src/behaviour-coverage.ts',
];
const OTHER_HOST_FILES: readonly string[] = [...NORMAL_FILES, FAKE_CLOCK];

describe('the promise-function-async catalogue row', () => {
  it('[PF-1] the eslint host holds the rule at error on code files and off on the five exception files', async () => {
    const normal = await Promise.all(
      NORMAL_FILES.map(async (file) => (await effectiveRules('eslint', file))[RULE]),
    );
    expect(normal).toEqual(NORMAL_FILES.map(() => 'error'));
    const exceptions = await Promise.all(
      EXCEPTION_FILES.map(async (file) => (await effectiveRules('eslint', file))[RULE]),
    );
    expect(exceptions).toEqual(EXCEPTION_FILES.map(() => undefined));
  });

  it('[PF-4] the eslint host holds the rule at error on the files whose exceptions ended', async () => {
    const ended = await Promise.all(
      ENDED_EXCEPTION_FILES.map(async (file) => (await effectiveRules('eslint', file))[RULE]),
    );
    expect(ended).toEqual(ENDED_EXCEPTION_FILES.map(() => 'error'));
  });

  it('[PF-2] [regression] the oxlint host carries no entry for the rule', async () => {
    const entries = await Promise.all(
      OTHER_HOST_FILES.map(async (file) => (await effectiveRules('oxlint', file))[RULE]),
    );
    expect(entries).toEqual(OTHER_HOST_FILES.map(() => undefined));
  });
});
