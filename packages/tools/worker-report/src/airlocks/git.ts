import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { airlockSync, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';
import { BRANCH_PREFIX, changedPaths, parseWorktreeList } from '../worktree-list.ts';
import type { ListedWorktree } from '../worktree-list.ts';
import type { Worktree } from '../model.ts';

export const GIT_OUTPUT_LIMIT = 67_108_864;
export const BROKEN_MARKS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['index.lock', 'a lock file is left'] as const),
  Object.freeze(['rebase-merge', 'a rebase is in progress'] as const),
  Object.freeze(['rebase-apply', 'a rebase is in progress'] as const),
  Object.freeze(['MERGE_HEAD', 'a merge is in progress'] as const),
]);

function git(directory: string, args: readonly string[]): SyncResult<string, WorkerReportError> {
  return airlockSync(
    () =>
      execFileSync('git', ['-C', directory, ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: GIT_OUTPUT_LIMIT,
      }),
    failureOf,
  );
}

export function listWorktrees(
  repository: string,
): SyncResult<readonly ListedWorktree[], WorkerReportError> {
  const listed = git(repository, ['worktree', 'list', '--porcelain']);
  return listed.kind === 'ok' ? ok(parseWorktreeList(listed.value)) : listed;
}

function unpushedOf(directory: string): SyncResult<number, WorkerReportError> {
  const counted = git(directory, ['rev-list', '--count', 'HEAD', '--not', '--remotes']);
  return counted.kind === 'ok' ? ok(Number(counted.value.trim())) : counted;
}

export function inspectWorktree(listed: ListedWorktree): SyncResult<Worktree, WorkerReportError> {
  const status = git(listed.path, ['status', '--porcelain']);
  if (status.kind !== 'ok') return status;
  const unpushed = unpushedOf(listed.path);
  if (unpushed.kind !== 'ok') return unpushed;
  const gitDirectory = git(listed.path, ['rev-parse', '--absolute-git-dir']);
  if (gitDirectory.kind !== 'ok') return gitDirectory;
  const root = gitDirectory.value.trim();
  const broken = BROKEN_MARKS.find(([file]) => existsSync(join(root, file)))?.[1];
  return ok({
    ...listed,
    changed: changedPaths(status.value, 3),
    unpushed: unpushed.value,
    broken,
  });
}

export function inspectMainClone(clone: string): SyncResult<Worktree, WorkerReportError> {
  const status = git(clone, ['status', '--porcelain', '--untracked-files=no']);
  if (status.kind !== 'ok') return status;
  const unpushed = unpushedOf(clone);
  if (unpushed.kind !== 'ok') return unpushed;
  return ok({
    path: clone,
    branch: undefined,
    changed: changedPaths(status.value, 3),
    unpushed: unpushed.value,
    broken: undefined,
  });
}

export function topLevel(directory: string): SyncResult<string, WorkerReportError> {
  const found = git(directory, ['rev-parse', '--show-toplevel']);
  return found.kind === 'ok' ? ok(found.value.trim()) : found;
}

export function mainClone(directory: string): SyncResult<string, WorkerReportError> {
  const found = git(directory, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return found.kind === 'ok' ? ok(join(found.value.trim(), '..')) : found;
}

export function remoteBranches(
  repository: string,
): SyncResult<ReadonlySet<string>, WorkerReportError> {
  const listed = git(repository, ['ls-remote', '--heads', 'origin']);
  if (listed.kind !== 'ok') return listed;
  return ok(
    new Set(
      listed.value.split('\n').flatMap((line) => {
        const ref = line.split('\t')[1];
        return ref?.startsWith(BRANCH_PREFIX) === true ? [ref.slice(BRANCH_PREFIX.length)] : [];
      }),
    ),
  );
}
