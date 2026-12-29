import type { JobPlugin } from '@better-effect/zf-job-contract';
import type { JobName } from '@better-effect/zf-model';
import { closeFinishedJob } from '@better-effect/zf-job-close-finished';
import { triageJob } from '@better-effect/zf-job-triage';
import { healJob, polishJob, sweepJob, watchJob } from './model-only-jobs.ts';

export const JOBS: readonly JobPlugin[] = Object.freeze([
  sweepJob,
  watchJob,
  polishJob,
  healJob,
  triageJob,
  closeFinishedJob,
]);

export const JOB_NAMES: readonly JobName[] = Object.freeze(JOBS.map(({ name }) => name));
