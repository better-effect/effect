import { describe, expect, it } from '@rstest/core';
import { HOST_NAMES, effectiveRules } from '../../../../lint/test/support/effective-rules.ts';
import type { HostName } from '../../../../lint/test/support/effective-rules.ts';

describe('DL-85 presets', () => {
  it('[DL-85] the ESLint root config only switches the core rule on for source files', async () => {
    const expected: Readonly<Record<HostName, unknown>> = {
      eslint: ['error', { allowEmptyCatch: false }],
      oxlint: undefined,
    };
    for (const host of HOST_NAMES) {
      const found = await effectiveRules(host, 'packages/core/src/index.ts');
      expect({ host, entry: found['no-empty'] }).toStrictEqual({ host, entry: expected[host] });
    }
  });
});
