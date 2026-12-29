import { fakeClock } from '@better-effect/test';
import { expect, it } from '@rstest/core';
import { breaker } from '../src/index.ts';
import type { BreakerOptions } from '../src/index.ts';
import { KEY, bad, call, good, switchable, trip } from './support/breaker.ts';

async function atBoundary(options: BreakerOptions): Promise<void> {
  const clock = fakeClock();
  const guard = breaker({ ...options, failureThreshold: 2, cooldown: 1200, halfOpenTrials: 1 });
  await trip(guard(bad().op), clock, 2);
  const trial = good();
  const target = guard(trial.op);
  await clock.advance(1199);
  expect(await call(target, clock)).toBe(1);
  expect(trial.runs()).toBe(0);
  await clock.advance(1);
  expect(await call(target, clock)).toBe('ok');
  expect(trial.runs()).toBe(1);
}

it('[BCDP-01] memory admits a trial exactly at the cooldown boundary @DL-566', async () => {
  await atBoundary({});
});

it('[BCDP-02] a store admits a trial exactly at the cooldown boundary @DL-566', async () => {
  await atBoundary({ store: switchable().store, key: KEY });
});
