import { NamedError, notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';

/** The ref that the plan base is checked against. */
export const MAIN_REF = 'origin/main';

export class PlanBaseError extends NamedError('PlanBaseError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Whether the sha names a commit in the repository at `cwd`. */
export const isCommit: (cwd: string, sha: string) => SyncResult<boolean, PlanBaseError> =
  notImplemented;

/** Whether the commit is an ancestor of `origin/main`. */
export const isOnMain: (cwd: string, sha: string) => SyncResult<boolean, PlanBaseError> =
  notImplemented;

/** The paths that changed between the sha and `origin/main`, both names of a rename and a deleted file included. */
export const changedPaths: (
  cwd: string,
  sha: string,
) => SyncResult<readonly string[], PlanBaseError> = notImplemented;

/** The number of the newest pull request whose squash commit changed the path after the sha, or `undefined`. */
export const changingPullRequest: (cwd: string, sha: string, file: string) => number | undefined =
  notImplemented;
