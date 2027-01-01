import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import type { IssueStanding } from '@better-effect/zf-ports';
export type MissingPart =
  | 'not-open'
  | 'reopened'
  | 'answer'
  | 'record'
  | 'enforcement'
  | 'later-word'
  | 'dependents';
export interface DecisionInput {
  readonly issue: BoardIssue;
  readonly standing: IssueStanding;
  readonly comments: readonly TrackerComment[];
}
export interface DecisionsDone {
  readonly closed: readonly number[];
  readonly failed: readonly number[];
  readonly ready: readonly number[];
  readonly unread: readonly number[];
  readonly missing: ReadonlyMap<number, MissingPart>;
}
export const missingPartOf: (input: DecisionInput) => MissingPart | undefined = () =>
  notImplemented();
export const closeDecisions: (
  ports: JobPassPorts,
  pass: JobPass,
  board: { readonly issues: readonly BoardIssue[] },
) => Op<DecisionsDone, JobFault> = () => notImplemented();
