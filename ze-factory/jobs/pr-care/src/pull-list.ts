import { notImplemented } from '@better-effect/kernel';
import type { JobFile } from '@better-effect/zf-job-contract';
import type { PullFacts } from './pull-facts.ts';

export interface PassDone {
  readonly returned: number;
  readonly notRead: number;
}

export const pullListOf: (facts: readonly PullFacts[]) => JobFile = notImplemented;

export const summaryOf: (facts: readonly PullFacts[], done: PassDone) => string = notImplemented;
