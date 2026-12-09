import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, readlinkSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { airlock, err, NamedError, ok, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';

export class GitError extends NamedError('GitError')<{ readonly message: string }> {}

export type WorktreeFile =
  | { readonly kind: 'symlink'; readonly target: string }
  | { readonly kind: 'file'; readonly executable: boolean };

export interface TreeMerge {
  readonly tree: string;
  readonly conflicted: readonly string[];
}

export interface MergeCommits {
  readonly ours: string;
  readonly base: string;
  readonly theirs: string;
}

export const SHORT_SHA_LENGTH = 7;
export const GIT_OUTPUT_LIMIT = 64 * 1024 * 1024;

const EXECUTABLE_BITS = 0o111;
const STATUS_YES = 0;
const STATUS_NO = 1;

const failing = (): Airlock<GitError> =>
  airlock({
    classify: (thrown) => new GitError({ message: errorMessage(thrown) }),
    retryOnError: false,
  });

export async function git(
  cwd: string,
  args: readonly string[],
  input?: string,
): Promise<Result<string, GitError>> {
  const call = failing();
  return run(
    call(() =>
      execFileSync('git', [...args], {
        cwd,
        encoding: 'utf8',
        input,
        stdio: ['pipe', 'pipe', 'pipe'],
        maxBuffer: GIT_OUTPUT_LIMIT,
      }),
    ),
  );
}

async function statusOf(
  cwd: string,
  args: readonly string[],
): Promise<Result<number | null, GitError>> {
  const probe = failing();
  return run(probe(() => spawnSync('git', [...args], { cwd, stdio: 'ignore' }).status));
}

export async function gitSucceeds(
  cwd: string,
  args: readonly string[],
): Promise<Result<boolean, GitError>> {
  const status = await statusOf(cwd, args);
  if (status.kind !== 'ok') return status;
  if (status.value === STATUS_YES) return ok(true);
  if (status.value === STATUS_NO) return ok(false);
  const message = `git ${args.join(' ')}: ended with status ${String(status.value)}`;
  return err(new GitError({ message }));
}

export async function gitBlob(cwd: string, id: string): Promise<Result<Buffer, GitError>> {
  const call = failing();
  return run(
    call(() =>
      execFileSync('git', ['cat-file', 'blob', id], {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: GIT_OUTPUT_LIMIT,
      }),
    ),
  );
}

export async function hashBytes(cwd: string, content: Buffer): Promise<Result<string, GitError>> {
  const call = failing();
  return run(
    call(() =>
      execFileSync('git', ['hash-object', '--stdin'], {
        cwd,
        input: content,
        encoding: 'utf8',
        maxBuffer: GIT_OUTPUT_LIMIT,
      }).trim(),
    ),
  );
}

export async function mergeTree(
  cwd: string,
  commits: MergeCommits,
): Promise<Result<TreeMerge, GitError>> {
  const args = [
    'merge-tree',
    '--write-tree',
    '--name-only',
    '-z',
    `--merge-base=${commits.base}`,
    commits.ours,
    commits.theirs,
  ];
  const call = failing();
  const merged = await run(
    call(() => spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: GIT_OUTPUT_LIMIT })),
  );
  if (merged.kind !== 'ok') return merged;
  const { status, stdout, stderr } = merged.value;
  if (status !== STATUS_YES && status !== STATUS_NO) {
    const detail = stderr.trim();
    const reason = detail === '' ? `ended with status ${String(status)}` : detail;
    return err(new GitError({ message: `git merge-tree: ${reason}` }));
  }
  const [tree = '', ...names] = stdout.split('\0');
  const firstBreak = names.indexOf('');
  const conflicted = firstBreak === -1 ? names : names.slice(0, firstBreak);
  return ok({ tree, conflicted });
}

export async function worktreeFile(
  cwd: string,
  file: string,
): Promise<Result<WorktreeFile | undefined, GitError>> {
  const inspect = failing();
  return run(
    inspect((): WorktreeFile | undefined => {
      const absolute = path.join(cwd, file);
      const stats = lstatSync(absolute, { throwIfNoEntry: false });
      if (stats === undefined) return undefined;
      if (stats.isSymbolicLink()) return { kind: 'symlink', target: readlinkSync(absolute) };
      if (!stats.isFile()) return undefined;
      return { kind: 'file', executable: (stats.mode & EXECUTABLE_BITS) !== 0 };
    }),
  );
}

export async function realPath(file: string): Promise<Result<string, GitError>> {
  const resolve = failing();
  return run(resolve(() => realpathSync(file)));
}
