import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin } from '@better-effect/zf-job-contract';

export const prCareJob: JobPlugin = Object.freeze({
  name: 'pr-care',
  fallbackMinutes: 15,
  prepare: notImplemented,
});
