import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin } from '@better-effect/zf-job-contract';

export const closeFinishedJob: JobPlugin = Object.freeze({
  name: 'close-finished',
  fallbackMinutes: 30,
  prepare: () => {
    return notImplemented();
  },
});
