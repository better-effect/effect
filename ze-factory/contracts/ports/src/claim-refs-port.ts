import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';

export interface ClaimRefReads {
  readonly refSha?: (ref: string) => Op<string | undefined, TrackerError>;
}

export interface ClaimRefsPort {
  claimRefs: () => Op<readonly string[], TrackerError>;
  questionRefs: () => Op<readonly string[], TrackerError>;
  createRef: (
    ref: string,
    sha: string,
    createsAfter?: number,
  ) => Op<'created' | 'exists', TrackerError>;
  deleteRef: (ref: string, createsAfter?: number) => Op<'deleted' | 'gone', TrackerError>;
}
