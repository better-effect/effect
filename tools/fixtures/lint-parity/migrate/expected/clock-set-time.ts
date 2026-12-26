import { fakeClock } from '@better-effect/test';

declare const use: (effect: unknown) => Promise<void>;

const clock = fakeClock({ now: 0 });

export const jump = async (): Promise<void> => {
  await clock.setTime(1704067200000);
};
