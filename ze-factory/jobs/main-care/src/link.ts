import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import type { TrackerComment } from '@better-effect/zf-model';
import type { MergeGroupRun } from '@better-effect/zf-ports';
import type { Counted } from './cause-count.ts';

export interface Link {
  readonly causes: readonly number[];
  readonly at: string;
}

export interface LinkRuns {
  readonly failed: readonly MergeGroupRun[];
  readonly counted: readonly Counted[];
}

export interface Linked {
  readonly said: readonly string[];
  readonly unread: ReadonlySet<number>;
}

export const linkOf: (comments: readonly TrackerComment[]) => Link | undefined = notImplemented;

export const linkEjected: (
  ports: JobPassPorts,
  causes: ReadonlyMap<string, number>,
  runs: LinkRuns,
) => Op<Linked, JobFault> = notImplemented;
