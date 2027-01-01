import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin } from '@better-effect/zf-job-contract';
export const questionsJob: JobPlugin = Object.freeze({
  name: 'questions',
  fallbackMinutes: 15,
  prepare: () => notImplemented(),
});
