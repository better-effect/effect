import { NamedError, notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';

export const MAIN_REF = 'origin/main';

export class PlanBaseError extends NamedError('PlanBaseError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export const isCommit: (cwd: string, sha: string) => SyncResult<boolean, PlanBaseError> =
  notImplemented;

export const isOnMain: (cwd: string, sha: string) => SyncResult<boolean, PlanBaseError> =
  notImplemented;

export const changedPaths: (
  cwd: string,
  sha: string,
) => SyncResult<readonly string[], PlanBaseError> = notImplemented;

export const changingPullRequest: (cwd: string, sha: string, file: string) => number | undefined =
  notImplemented;
