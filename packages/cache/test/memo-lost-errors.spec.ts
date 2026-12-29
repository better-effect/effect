import { all, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { defectOf, failing, suppressedOf, throwing } from '../../kernel/test/support/ops.ts';
import { memo } from '../src/index.ts';

const LOST = 'lost-failure';

describe('cache/memo-lost-errors', () => {
  it('[MLE-01] [regression] a load that is not shared keeps its lost errors on the defect', async () => {
    const boom = new Error('boom-in-load');
    const memoized = memo(() => all([failing(LOST), throwing(boom)]), { inFlight: 'separate' });
    const outcome = await run(memoized());
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toStrictEqual([LOST]);
  });
});
