import { NamedError, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { git, mapIoError } from '@better-effect/tools-io';

export const MAIN_REF = 'origin/main';
export const PULL_REQUEST_SUBJECT: Readonly<RegExp> = Object.freeze(/\(#(\d+)\)\s*$/);

export class PlanBaseError extends NamedError('PlanBaseError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

function textOf(cwd: string, args: readonly string[]): SyncResult<string, PlanBaseError> {
  const answer = mapIoError(
    git(cwd, args),
    (error) => new PlanBaseError({ message: error.message, cause: error }),
  );
  if (answer.kind !== 'ok') return answer;
  return ok(answer.value.toString('utf8'));
}

export function isInsideRepository(cwd: string): boolean {
  return git(cwd, ['rev-parse', '--is-inside-work-tree']).kind === 'ok';
}

export function hasMain(cwd: string): boolean {
  return git(cwd, ['rev-parse', '--verify', '--quiet', MAIN_REF]).kind === 'ok';
}

export function isCommit(cwd: string, sha: string): boolean {
  return git(cwd, ['cat-file', '-e', `${sha}^{commit}`]).kind === 'ok';
}

export function isOnMain(cwd: string, sha: string): boolean {
  return git(cwd, ['merge-base', '--is-ancestor', sha, MAIN_REF]).kind === 'ok';
}

export function changedPaths(
  cwd: string,
  sha: string,
): SyncResult<readonly string[], PlanBaseError> {
  const listed = textOf(cwd, ['diff', '--name-only', '--no-renames', sha, MAIN_REF]);
  if (listed.kind !== 'ok') return listed;
  return ok(
    listed.value
      .split('\n')
      .filter((line) => line.length > 0)
      .toSorted(),
  );
}

export function changingPullRequest(cwd: string, sha: string, file: string): number | undefined {
  const subject = textOf(cwd, ['log', '-1', '--format=%s', `${sha}..${MAIN_REF}`, '--', file]);
  if (subject.kind !== 'ok') return undefined;
  const found = PULL_REQUEST_SUBJECT.exec(subject.value.trim());
  return found?.[1] === undefined ? undefined : Number(found[1]);
}
