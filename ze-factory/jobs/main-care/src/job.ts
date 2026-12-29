import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin } from '@better-effect/zf-job-contract';

export const mainCareJob: JobPlugin = Object.freeze({
  name: 'main-care',
  fallbackMinutes: 10,
  prepare: () => notImplemented(),
});
