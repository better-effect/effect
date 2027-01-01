import type { JobPlugin } from '@better-effect/zf-job-contract';
import { optionProblems } from './classification.ts';
import { triagePass } from './intake-pass.ts';
import { unblockBetween } from './triage-between.ts';

export const triageJob: JobPlugin = Object.freeze({
  name: 'triage',
  fallbackMinutes: 10,
  model: Object.freeze({ phrase: 'triage the backlog' }),
  prepare: triagePass,
  optionProblems,
  between: unblockBetween,
});
