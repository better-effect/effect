import { expect, it } from '@rstest/core';
import { retry } from '@better-effect/kit/schedule';
import { retry as scheduleRetry } from '@better-effect/schedule';

it('[KSP-01] [regression] the schedule subpath re-exports retry @DL-30', () => {
  expect(typeof retry).toBe('function');
  expect(retry).toBe(scheduleRetry);
});
