import type { JobPlugin } from '@better-effect/zf-job-contract';
import type { JobName } from '@better-effect/zf-model';
import { healJob, polishJob, sweepJob, triageJob, watchJob } from './model-only-jobs.ts';

export const JOBS: readonly JobPlugin[] = Object.freeze([
  sweepJob,
  watchJob,
  polishJob,
  healJob,
  triageJob,
]);

export const JOB_NAMES: readonly JobName[] = Object.freeze([
  'sweep',
  'watch',
  'polish',
  'heal',
  'triage',
]);
