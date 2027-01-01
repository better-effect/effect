import type { NamedError, Op } from '@better-effect/kernel';

export interface Blocker {
  readonly number: number;
  readonly open: boolean;
  readonly labels: readonly string[];
}

export interface DatedBlocker extends Blocker {
  readonly closedAt?: string;
}

export interface BoardIssue {
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
  readonly createdAt: string;
  readonly body: string;
  readonly blockedBy: number;
  readonly blocking: number;
  readonly updatedAt?: string;
  readonly comments?: number;
}

interface BoardPullSignals {
  readonly failed: boolean;
  readonly running: boolean;
  readonly approved: boolean;
  readonly conflict: boolean | undefined;
}
export interface BoardPull {
  readonly baseBranch?: string;
  readonly signals?: BoardPullSignals;
  readonly number: number;
  readonly trusted: boolean;
  readonly sameRepository: boolean;
  readonly draft: boolean;
  readonly branch: string;
  readonly headSha: string;
  readonly body: string;
  readonly labels?: readonly string[];
  readonly updatedAt?: string;
}

export interface BoardComment {
  readonly createdAt: string;
  readonly body: string;
  readonly trusted: boolean;
  readonly updatedAt?: string;
}

export interface Board {
  readonly issues: readonly BoardIssue[];
  readonly pulls: readonly BoardPull[];
  readonly claimRefs: ReadonlySet<string>;
  readonly now: number;
}

export interface Details extends BlockerReads {
  readonly comments: (
    issue: number,
    pull: number | undefined,
    fresh?: boolean,
  ) => Op<readonly BoardComment[]>;
  readonly checksDone: (sha: string) => Op<boolean>;
  readonly conflicted?: (pull: BoardPull) => Op<boolean>;
}

type IssueRead<T> = (issue: number) => Op<T>;

interface BlockerReads {
  readonly knownBlockers?: (issue: number) => readonly Blocker[] | undefined;
  readonly blocksOpen?: IssueRead<boolean>;
  readonly blockers: IssueRead<readonly Blocker[]>;
  readonly confirmBlockers?: IssueRead<readonly Blocker[] | undefined>;
}

export type BoardFailure =
  | (NamedError<'PickError'> & { readonly message: string; readonly cause?: unknown })
  | (NamedError<'GhRateLimitError'> & {
      readonly message: string;
      readonly cause?: unknown;
      readonly transient: true;
    });
