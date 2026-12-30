import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import type { PullFacts } from './pull-facts.ts';

export const namesPerson: (text: string) => boolean = notImplemented;

export const adoptIssue: (
  ports: JobPassPorts,
  facts: PullFacts,
) => Op<'adopted' | 'changed' | 'for-a-person', JobFault> = notImplemented;
