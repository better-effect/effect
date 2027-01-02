import { askModel } from '@better-effect/zf-job-contract';
import type { JobPlugin } from '@better-effect/zf-job-contract';

export const SAMPLE_JOBS: readonly JobPlugin[] = Object.freeze([
  Object.freeze({
    name: 'sweep',
    fallbackMinutes: 5,
    model: Object.freeze({ phrase: 'run a sweep' }),
    prepare: askModel,
  }),
  Object.freeze({
    name: 'watch',
    fallbackMinutes: 15,
    otherVendorThan: 'sweep',
    model: Object.freeze({ phrase: 'watch the team' }),
    prepare: askModel,
  }),
  Object.freeze({
    name: 'polish',
    fallbackMinutes: 360,
    model: Object.freeze({ phrase: 'polish the process' }),
    prepare: askModel,
  }),
  Object.freeze({
    name: 'heal',
    fallbackMinutes: 60,
    model: Object.freeze({ phrase: 'heal the process' }),
    prepare: askModel,
  }),
  Object.freeze({
    name: 'triage',
    fallbackMinutes: 10,
    model: Object.freeze({ phrase: 'triage the backlog' }),
    prepare: askModel,
  }),
]);
