import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FAKE_CLOCK_START, fakeClock } from '../src/index.ts';

describe('test/fake-clock-reexport', () => {
  it('[new] the test entry re-exports the kernel fakeClock and DEFAULT_FAKE_CLOCK_START as the same values', async () => {
    const kernel = await import('@better-effect/kernel');
    expect(fakeClock).toBe(kernel.fakeClock);
    expect(DEFAULT_FAKE_CLOCK_START).toBe(kernel.DEFAULT_FAKE_CLOCK_START);
  });

  it('[regression] the test entry exports exactly these eight names', async () => {
    const entry = await import('../src/index.ts');
    expect(Object.keys(entry).toSorted()).toStrictEqual([
      'DEFAULT_FAKE_CLOCK_START',
      'Unimplemented',
      'assertFailure',
      'assertOk',
      'fakeClock',
      'fakeDeps',
      'fakeIds',
      'fakeRandom',
    ]);
  });
});
