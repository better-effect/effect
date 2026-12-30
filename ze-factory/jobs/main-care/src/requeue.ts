import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import type { TrackerError } from '@better-effect/zf-model';

export type Repair =
  | { readonly kind: 'open' }
  | { readonly kind: 'unmerged' }
  | { readonly kind: 'merged'; readonly at: number };

export const repairedAt: (ports: JobPassPorts, cause: number) => Op<Repair, TrackerError> =
  notImplemented;

export const requeueRepaired: (
  ports: JobPassPorts,
  pass: JobPass,
  unlinked: ReadonlySet<number>,
) => Op<readonly string[], JobFault> = notImplemented;
