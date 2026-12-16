import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { airlockSync, notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { WorkerReportError } from '../errors.ts';
import type { ListedWorktree, Worktree } from '../model.ts';

export type { ListedWorktree } from '../model.ts';

export const GIT_OUTPUT_LIMIT = 67_108_864;
export const BRANCH_PREFIX = 'refs/heads/';
export const BROKEN_MARKS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['index.lock', 'a lock file is left'] as const),
  Object.freeze(['rebase-merge', 'a rebase is in progress'] as const),
  Object.freeze(['rebase-apply', 'a rebase is in progress'] as const),
  Object.freeze(['MERGE_HEAD', 'a merge is in progress'] as const),
]);

function failureOf(thrown: unknown): WorkerReportError {
  return new WorkerReportError({ message: errorMessage(thrown), cause: thrown });
}

function git(directory: string, args: readonly string[]): string {
  return execFileSync('git', ['-C', directory, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: GIT_OUTPUT_LIMIT,
  });
}

export function parseWorktreeList(text: string): readonly ListedWorktree[] {
  return text
    .split('\n\n')
    .map((block) => block.split('\n'))
    .filter((lines) => !lines.some((line) => line.startsWith('prunable')))
    .flatMap((lines) => {
      const path = lines.find((line) => line.startsWith('worktree '))?.slice('worktree '.length);
      const ref = lines.find((line) => line.startsWith('branch '))?.slice('branch '.length);
      if (path === undefined) return [];
      return [
        {
          path,
          branch: ref?.startsWith(BRANCH_PREFIX) === true ? ref.slice(BRANCH_PREFIX.length) : ref,
        },
      ];
    });
}

export function listWorktrees(
  repository: string,
): SyncResult<readonly ListedWorktree[], WorkerReportError> {
  return airlockSync(
    () => parseWorktreeList(git(repository, ['worktree', 'list', '--porcelain'])),
    failureOf,
  );
}

function brokenOf(directory: string): string | undefined {
  const gitDirectory = git(directory, ['rev-parse', '--absolute-git-dir']).trim();
  return BROKEN_MARKS.find(([file]) => existsSync(join(gitDirectory, file)))?.[1];
}

function inspect(listed: ListedWorktree): Worktree {
  const changed = git(listed.path, ['status', '--porcelain'])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.slice(3));
  const unpushed = Number(
    git(listed.path, ['rev-list', '--count', 'HEAD', '--not', '--remotes']).trim(),
  );
  return { ...listed, changed, unpushed, broken: brokenOf(listed.path) };
}

export function inspectWorktree(listed: ListedWorktree): SyncResult<Worktree, WorkerReportError> {
  return airlockSync(() => inspect(listed), failureOf);
}

function tracked(clone: string): Worktree {
  const changed = git(clone, ['status', '--porcelain', '--untracked-files=no'])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.slice(3));
  const unpushed = Number(git(clone, ['rev-list', '--count', 'HEAD', '--not', '--remotes']).trim());
  return { path: clone, branch: undefined, changed, unpushed, broken: undefined };
}

export function inspectMainClone(clone: string): SyncResult<Worktree, WorkerReportError> {
  return airlockSync(() => tracked(clone), failureOf);
}

export function topLevel(directory: string): SyncResult<string, WorkerReportError> {
  return airlockSync(() => git(directory, ['rev-parse', '--show-toplevel']).trim(), failureOf);
}

export function mainClone(directory: string): SyncResult<string, WorkerReportError> {
  return airlockSync(() => {
    const common = git(directory, [
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir',
    ]).trim();
    return join(common, '..');
  }, failureOf);
}

export function remoteBranches(
  repository: string,
): SyncResult<ReadonlySet<string>, WorkerReportError> {
  return airlockSync(
    () =>
      new Set(
        git(repository, ['ls-remote', '--heads', 'origin'])
          .split('\n')
          .flatMap((line) => {
            const ref = line.split('\t')[1];
            return ref?.startsWith(BRANCH_PREFIX) === true ? [ref.slice(BRANCH_PREFIX.length)] : [];
          }),
      ),
    failureOf,
  );
}

export const gitDirectoryOf: (worktree: string) => string | undefined = notImplemented;
