import { fakeClock } from '@better-effect/kit/test';

declare const NOW_MS: number;

export const pinnedClock = fakeClock({ now: NOW_MS, sleep: 'real' });
