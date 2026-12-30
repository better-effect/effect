import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin } from '@better-effect/zf-job-contract';

const prepare: JobPlugin['prepare'] = () => notImplemented();
const optionProblems: NonNullable<JobPlugin['optionProblems']> = () => notImplemented();

export const polishJob: JobPlugin = Object.freeze({
  name: 'polish',
  fallbackMinutes: 360,
  model: Object.freeze({ phrase: 'polish the process' }),
  prepare,
  optionProblems,
});
