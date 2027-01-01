import { fakeClock } from '@better-effect/kit/test';

declare const Greeter: unknown;
declare const NOW_MS: number;

export const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });

export const adapters = { greeter: (): Greeter => ({ hi: 1 }), clock: () => fixedClock };
