import { describe, expect, it } from '@rstest/core';
import { HOST_NAMES, effectiveRules } from '../../../../lint/test/support/effective-rules.ts';
import type { HostName } from '../../../../lint/test/support/effective-rules.ts';

const EVAL_RULES = ['no-eval', 'no-new-func'] as const;

describe('borrowed no-eval and no-new-func', () => {
  it('[EV-06] the ESLint root config only reports string evaluation at error for source files', async () => {
    const levels: Readonly<Record<HostName, string | undefined>> = {
      eslint: 'error',
      oxlint: undefined,
    };
    for (const host of HOST_NAMES) {
      const found = await effectiveRules(host, 'packages/core/src/index.ts');
      for (const id of EVAL_RULES) {
        const entry: unknown = found[id];
        const level: unknown = Array.isArray(entry) ? entry.at(0) : entry;
        expect({ host, id, level }).toStrictEqual({ host, id, level: levels[host] });
      }
    }
  });
});
