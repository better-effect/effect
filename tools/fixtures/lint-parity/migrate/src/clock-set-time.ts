import { TestClock } from 'effect';
import { fakeClock } from '@better-effect/test';

declare const use: (effect: unknown) => Promise<void>;

const clock = fakeClock({ now: 0 });

export const jump = async (): Promise<void> => {
  await use(TestClock.setTime(new Date('2024-01-01T00:00:00Z')));
};
