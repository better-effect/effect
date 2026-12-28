import { describe, expect, it } from '@rstest/core';
import { yieldNow } from '../../kernel/src/yield-now.ts';

describe('core/yield-now', () => {
  it('[DL-19] the entry exports yieldNow as the same function', async () => {
    const ns: Record<string, unknown> = { ...(await import('../src/index.ts')) };
    expect(ns['yieldNow']).toBe(yieldNow);
    expect(yieldNow).toHaveLength(0);
  });
});
