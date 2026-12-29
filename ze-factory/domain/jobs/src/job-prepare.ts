import type { TimeoutLimitError } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPlugin, PassPlan } from '@better-effect/zf-job-contract';
import { LEASE_MS } from '@better-effect/zf-model';
import type { JobPorts, PassCause } from './job-kit.ts';
import type { LeaseSelf } from './job-lease.ts';

export const PREPARE_WORK_MS = LEASE_MS / 3;
export const PREPARE_LIMIT_MS = LEASE_MS / 2;
export const PREPARE_FAILED_EVENT = 'job-prepare-failed';
export const INPUT_NAME = Object.freeze(/^[a-z0-9][a-z0-9-]*\.json$/u);

export type Prepared =
  | { readonly kind: 'planned'; readonly plan: PassPlan }
  | { readonly kind: 'failed'; readonly cause: PassCause };

export interface PrepareInput {
  readonly plugin: JobPlugin;
  readonly self: LeaseSelf;
  readonly runId: string;
  readonly runDir: string;
  readonly now: number;
  readonly endsAt: string;
}

export const faultCauseOf: (fault: JobFault | TimeoutLimitError) => PassCause = notImplemented;

export const preparePass: (ports: JobPorts, input: PrepareInput) => Op<Prepared> = notImplemented;
