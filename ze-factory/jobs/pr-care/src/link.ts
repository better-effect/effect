import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import type { PullFacts } from './pull-facts.ts';

export const linkedBodyOf: (body: string, issue: number) => string = notImplemented;

export const linkPull: (
  ports: JobPassPorts,
  facts: PullFacts,
  isOpen: (issue: number) => boolean,
) => Op<'linked' | 'stands', JobFault> = notImplemented;
