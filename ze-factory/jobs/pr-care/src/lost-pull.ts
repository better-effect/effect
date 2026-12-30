import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { TrackerError } from '@better-effect/zf-model';
import type { PullFacts } from './pull-facts.ts';

export const sayLost: (
  ports: JobPassPorts,
  facts: PullFacts,
) => Op<'said' | 'stands' | 'changed', TrackerError> = notImplemented;
