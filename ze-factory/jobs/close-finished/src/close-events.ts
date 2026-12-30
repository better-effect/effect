import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import type { BoardIssue } from '@better-effect/zf-model';
import type { CloseEnd } from './close-issue.ts';

export interface Board {
  readonly issues: readonly BoardIssue[];
  readonly claimRefs: ReadonlySet<string>;
}

export interface EventResult {
  readonly number: number;
  readonly end:
    | CloseEnd
    | 'not-happened'
    | 'no-check'
    | 'unclear'
    | 'untrusted'
    | 'owner'
    | 'blocked'
    | 'failed';
}

export const closeEvents: (
  ports: JobPassPorts,
  pass: JobPass,
  board: Board,
) => Op<readonly EventResult[], JobFault> = () => {
  return notImplemented();
};
