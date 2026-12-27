import { describe, expect, it } from '@rstest/core';
import { yieldNow } from '../../kernel/src/yield-now.ts';

const NAMES =
  'AIRLOCK_RETRY_BASE AIRLOCK_RETRY_FACTOR AIRLOCK_RETRY_MAX_DELAY AIRLOCK_RETRY_TIMES AbandonedWork DEFAULT_ABANDON_AFTER DEFAULT_ATTEMPT DEFAULT_CLOCK DEFAULT_CONCURRENCY DEFAULT_DETACH_GRACE DEFAULT_EXIT_TIMEOUT DEFAULT_ON_EXIT DEFAULT_RANDOM DEFAULT_RELEASE_DEADLINE_MS DEFAULT_SIGNAL DEFAULT_SIGNALS NamedError TimeoutLimitError airlock airlockSync all allSettled any asResult causeOf cryptoIds err idempotent isTransient map mapError ok op orElse panic provide race recover resource run runMain scope settle settleSync shield tap timeout unreachable unwrap'.split(
    ' ',
  );

describe('core/yield-now', () => {
  it('[DL-19] the entry exports yieldNow as the same function', async () => {
    const ns: Record<string, unknown> = { ...(await import('../src/index.ts')) };
    expect(ns['yieldNow']).toBe(yieldNow);
    expect(yieldNow).toHaveLength(0);
    expect(Object.keys(ns).toSorted()).toStrictEqual([...NAMES, 'yieldNow'].toSorted());
  });
});
