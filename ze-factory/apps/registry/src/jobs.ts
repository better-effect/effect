import type { JobPlugin } from '@better-effect/zf-job-contract';
import type { JobName } from '@better-effect/zf-model';
import { testCareJob } from '@better-effect/zf-job-test-care';
import { healJob } from '@better-effect/zf-job-heal';
import { mainCareJob } from '@better-effect/zf-job-main-care';
import { prCareJob } from '@better-effect/zf-job-pr-care';
import { closeFinishedJob } from '@better-effect/zf-job-close-finished';
import { questionsJob } from '@better-effect/zf-job-questions';
import { triageJob } from '@better-effect/zf-job-triage';
import { reviewLearningJob } from '@better-effect/zf-job-review-learning';
import { polishJob } from '@better-effect/zf-job-polish';
import { sweepJob, watchJob } from './model-only-jobs.ts';

export const JOBS: readonly JobPlugin[] = Object.freeze([
  sweepJob,
  watchJob,
  polishJob,
  healJob,
  triageJob,
  mainCareJob,
  prCareJob,
  closeFinishedJob,
  questionsJob,
  reviewLearningJob,
  testCareJob,
]);

export const JOB_NAMES: readonly JobName[] = Object.freeze(JOBS.map(({ name }) => name));
