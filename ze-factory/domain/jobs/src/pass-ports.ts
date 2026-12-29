import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts, JobStore } from '@better-effect/zf-job-contract';
import type { JobName, StateError } from '@better-effect/zf-model';
import type { JobPorts } from './job-kit.ts';
import type { LeaseSelf } from './job-lease.ts';

export const JOB_MEMORY_FOLDER = 'job-memory';
export const UNREADABLE_EVENT = 'job-store-unreadable';

export const storeOf: (
  ports: Pick<JobPorts, 'files' | 'log' | 'config'>,
  job: JobName,
) => JobStore = notImplemented;

export const completedIn: (
  ports: Pick<JobPorts, 'files'>,
  pass: { readonly runId: string; readonly runDir: string },
) => (runId: string) => Op<boolean, StateError> = notImplemented;

export const passPortsOf: (
  ports: JobPorts,
  input: {
    readonly self: Pick<LeaseSelf, 'slot' | 'job' | 'agentId'>;
    readonly completed: JobPassPorts['completed'];
  },
) => JobPassPorts = notImplemented;
