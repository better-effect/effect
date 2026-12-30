import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin } from '@better-effect/zf-job-contract';

const prepare: JobPlugin['prepare'] = () => {
  return notImplemented();
};
const optionProblems: NonNullable<JobPlugin['optionProblems']> = () => {
  return notImplemented();
};

export const polishJob: JobPlugin = Object.freeze({
  name: 'polish',
  fallbackMinutes: 360,
  model: Object.freeze({ phrase: 'polish the process' }),
  prepare,
  optionProblems,
});
