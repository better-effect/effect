import { causeOf, NamedError, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { git, mapIoError } from '@better-effect/tools-io';

export const MAIN_REF = 'origin/main';
export const PULL_REQUEST_SUBJECT: Readonly<RegExp> = Object.freeze(/\(#(\d+)\)\s*$/);

export class PlanBaseError extends NamedError('PlanBaseError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

function textOf(cwd: string, args: readonly string[]): Op<string, PlanBaseError> {
  return op<{ errors: PlanBaseError }>('text-of')(async (ctx) => {
    const answer = mapIoError(
      git(cwd, args),
      (error) => new PlanBaseError({ message: error.message, cause: error }),
    );
    if (answer.kind === 'ok') return Promise.resolve(answer.value.toString('utf8'));
    return answer.kind === 'failure' ? ctx.fail(answer.error) : panic(answer.defect);
  });
}

function succeeds(name: string, cwd: string, args: readonly string[]): Op<boolean> {
  return op(name)(async () => Promise.resolve(git(cwd, args).kind === 'ok'));
}

export function isInsideRepository(cwd: string): Op<boolean> {
  return succeeds('is-inside-repository', cwd, ['rev-parse', '--is-inside-work-tree']);
}

export function hasMain(cwd: string): Op<boolean> {
  return succeeds('has-main', cwd, ['rev-parse', '--verify', '--quiet', MAIN_REF]);
}

export function isCommit(cwd: string, sha: string): Op<boolean> {
  return succeeds('is-commit', cwd, ['cat-file', '-e', `${sha}^{commit}`]);
}

export function isOnMain(cwd: string, sha: string): Op<boolean> {
  return succeeds('is-on-main', cwd, ['merge-base', '--is-ancestor', sha, MAIN_REF]);
}

export function changedPaths(cwd: string, sha: string): Op<readonly string[], PlanBaseError> {
  return op<{ errors: PlanBaseError }>('changed-paths')(async (ctx) => {
    const listed = await ctx.use(
      textOf(cwd, ['diff', '--name-only', '--no-renames', sha, MAIN_REF]),
    );
    return Promise.resolve(
      listed
        .split('\n')
        .filter((line) => line.length > 0)
        .toSorted(),
    );
  });
}

export function changingPullRequest(
  cwd: string,
  sha: string,
  file: string,
): Op<number | undefined> {
  return op('changing-pull-request')(async (ctx) => {
    const subject = await ctx.use(
      settle(textOf(cwd, ['log', '-1', '--format=%s', `${sha}..${MAIN_REF}`, '--', file])),
    );
    if (subject.kind === 'failure') return undefined;
    if (subject.kind !== 'ok') return panic(causeOf(subject));
    const found = PULL_REQUEST_SUBJECT.exec(subject.value.trim());
    return Promise.resolve(found?.[1] === undefined ? undefined : Number(found[1]));
  });
}
