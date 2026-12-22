import { join } from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { brokenIn, gitDirectoryOf } from './airlocks/git.ts';
import type { GitAnswer, GitRun, ListedWorktree, Worktree } from './model.ts';
import { BRANCH_PREFIX, parseWorktreeList } from './worktree-list.ts';

function linesOf(answer: GitAnswer): readonly string[] {
  return answer.stdout.split('\n').filter((line) => line !== '');
}

function changedOf(answer: GitAnswer): readonly string[] {
  return linesOf(answer).map((line) => line.slice(3));
}

export function inspectOne(
  listed: ListedWorktree,
  run: GitRun,
  trackedOnly = false,
  admin?: string,
): Op<Worktree | undefined> {
  return op('inspect-one')(async () => {
    const gitDirectory =
      admin === undefined ? gitDirectoryOf(listed.path) : { kind: 'ok' as const, value: admin };
    if (gitDirectory.kind !== 'ok' || gitDirectory.value === undefined) return undefined;
    const [status, count] = await Promise.all([
      run(listed.path, ['status', '--porcelain', ...(trackedOnly ? ['--untracked-files=no'] : [])]),
      run(listed.path, ['rev-list', '--count', 'HEAD', '--not', '--remotes']),
    ]);
    if (status.failed || count.failed) return undefined;
    const broken = brokenIn(gitDirectory.value);
    return {
      ...listed,
      changed: changedOf(status),
      unpushed: Number(count.stdout.trim()),
      broken: broken.kind === 'ok' ? broken.value : undefined,
    };
  });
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
