import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { DAY_MS } from '@better-effect/zf-model';
import type { PullFacts } from './pull-facts.ts';

export const BEHIND_COMMITS = 50;
export const UPDATE_EVERY_MS: number = DAY_MS;
export const UPDATES_PER_PASS = 2;

export interface Updates {
  readonly updated: number;
  readonly notRead: readonly number[];
}

export const updateDue: (facts: PullFacts) => boolean = notImplemented;

export const updateBranches: (
  ports: JobPassPorts,
  pass: JobPass,
  pulls: readonly PullFacts[],
) => Op<Updates, JobFault> = notImplemented;
