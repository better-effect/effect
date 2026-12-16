import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execAnswer } from './exec.ts';
import type { GitAnswer, GitRun, ListedWorktree, Worktree } from '../model.ts';

export type { ListedWorktree } from '../model.ts';

export const BRANCH_PREFIX = 'refs/heads/';
export const BROKEN_MARKS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['index.lock', 'a lock file is left'] as const),
  Object.freeze(['rebase-merge', 'a rebase is in progress'] as const),
  Object.freeze(['rebase-apply', 'a rebase is in progress'] as const),
  Object.freeze(['MERGE_HEAD', 'a merge is in progress'] as const),
]);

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

export const GITDIR_LINE = Object.freeze(/^gitdir: (?<folder>.+)$/mu);

export function gitDirectoryOf(worktree: string): string | undefined {
  const marker = join(worktree, '.git');
  if (!existsSync(marker)) return undefined;
  if (statSync(marker).isDirectory()) return marker;
  const folder = GITDIR_LINE.exec(readFileSync(marker, 'utf8'))?.groups?.['folder'];
  return folder === undefined ? undefined : resolve(worktree, folder.trim());
}

function brokenIn(gitDirectory: string): string | undefined {
  return BROKEN_MARKS.find(([file]) => existsSync(join(gitDirectory, file)))?.[1];
}

export const gitRun: GitRun = async (directory, args) =>
  execAnswer('git', ['-C', directory, ...args]);

function linesOf(answer: GitAnswer): readonly string[] {
  return answer.stdout.split('\n').filter((line) => line !== '');
}

function changedOf(answer: GitAnswer): readonly string[] {
  return linesOf(answer).map((line) => line.slice(3));
}

export async function inspectOne(
  listed: ListedWorktree,
  run: GitRun,
): Promise<Worktree | undefined> {
  const gitDirectory = gitDirectoryOf(listed.path);
  if (gitDirectory === undefined) return undefined;
  const [status, count] = await Promise.all([
    run(listed.path, ['status', '--porcelain']),
    run(listed.path, ['rev-list', '--count', 'HEAD', '--not', '--remotes']),
  ]);
  if (status.failed || count.failed) return undefined;
  return {
    ...listed,
    changed: changedOf(status),
    unpushed: Number(count.stdout.trim()),
    broken: brokenIn(gitDirectory),
  };
}

export async function topLevelOf(directory: string, run: GitRun): Promise<string | undefined> {
  const answer = await run(directory, ['rev-parse', '--show-toplevel']);
  return answer.failed ? undefined : answer.stdout.trim();
}

export async function mainCloneOf(directory: string, run: GitRun): Promise<string | undefined> {
  const common = await run(directory, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return common.failed ? undefined : join(common.stdout.trim(), '..');
}

export async function listedWorktrees(
  repository: string,
  run: GitRun,
): Promise<readonly ListedWorktree[] | undefined> {
  const answer = await run(repository, ['worktree', 'list', '--porcelain']);
  return answer.failed ? undefined : parseWorktreeList(answer.stdout);
}

export async function remoteBranchesOf(
  repository: string,
  run: GitRun,
): Promise<ReadonlySet<string> | undefined> {
  const answer = await run(repository, ['ls-remote', '--heads', 'origin']);
  if (answer.failed) return undefined;
  return new Set(
    answer.stdout.split('\n').flatMap((line) => {
      const ref = line.split('\t')[1];
      return ref?.startsWith(BRANCH_PREFIX) === true ? [ref.slice(BRANCH_PREFIX.length)] : [];
    }),
  );
}

export async function inspectMain(clone: string, run: GitRun): Promise<Worktree | undefined> {
  const [status, count] = await Promise.all([
    run(clone, ['status', '--porcelain', '--untracked-files=no']),
    run(clone, ['rev-list', '--count', 'HEAD', '--not', '--remotes']),
  ]);
  if (status.failed || count.failed) return undefined;
  return {
    path: clone,
    branch: undefined,
    changed: changedOf(status),
    unpushed: Number(count.stdout.trim()),
    broken: undefined,
  };
}
