import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { TrackerError } from '@better-effect/zf-model';
import type { SharedCause } from './cause-count.ts';

export type Filed =
  | { readonly kind: 'off' }
  | { readonly kind: 'filed' | 'said' | 'stands'; readonly number: number };

export type IssuePorts = Pick<JobPassPorts, 'tracker' | 'board' | 'clock' | 'setup'>;

export const fileCause: (ports: IssuePorts, cause: SharedCause) => Op<Filed, TrackerError> = () =>
  notImplemented();
