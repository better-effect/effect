import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin } from '@better-effect/zf-job-contract';

export const healJob: JobPlugin = Object.freeze({
  name: 'heal',
  fallbackMinutes: 60,
  model: Object.freeze({ phrase: 'heal the process' }),
  prepare: notImplemented,
  optionProblems: notImplemented,
});
