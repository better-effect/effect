import { NamedError, notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export const MAIN_REF = 'origin/main';
export const PULL_REQUEST_SUBJECT: Readonly<RegExp> = Object.freeze(/\(#(\d+)\)\s*$/);

export class PlanBaseError extends NamedError('PlanBaseError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export const isInsideRepository: (cwd: string) => Op<boolean> = notImplemented;

export const hasMain: (cwd: string) => Op<boolean> = notImplemented;

export const isCommit: (cwd: string, sha: string) => Op<boolean> = notImplemented;

export const isOnMain: (cwd: string, sha: string) => Op<boolean> = notImplemented;

export const changedPaths: (cwd: string, sha: string) => Op<readonly string[], PlanBaseError> =
  notImplemented;

export const changingPullRequest: (
  cwd: string,
  sha: string,
  file: string,
) => Op<number | undefined> = notImplemented;
