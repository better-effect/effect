import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import type { Move } from './move.ts';
import type { PullFacts } from './pull-facts.ts';

export const returnItem: (
  ports: JobPassPorts,
  move: Move,
  facts: PullFacts,
) => Op<'moved' | 'changed', JobFault> = notImplemented;

export const markerTextOf: (move: Move, facts: PullFacts) => string = notImplemented;
