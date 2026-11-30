import { fakeClock } from '@better-effect/test';

declare const Greeter: unknown;
declare const NOW_MS: number;

export const fixedClock = (nowMs: number) =>
  fakeClock({ now: nowMs, sleep: 'real' });

export const adapters = { greeter: () => ({ greet: () => 'hi' }), clock: () => fixedClock(NOW_MS) };
