import { spawnSync } from 'node:child_process';
import { lstatSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { airlock, airlockSync, err, NamedError, ok, run } from '@better-effect/core';
import type { Airlock, Result, SyncResult } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';

export class GitError extends NamedError('GitError')<{ readonly message: string }> {
  readonly transient = false;
}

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
export const GIT_OUTPUT_LIMIT = 256 * 1024 * 1024;

const EXECUTABLE_BITS = 0o111;
const STATUS_YES = 0;
const STATUS_NO = 1;

const failing = (): Airlock<GitError> =>
  airlock({
    classify: (thrown) => new GitError({ message: errorMessage(thrown) }),
    retryOnError: false,
  });

export interface GitOptions {
  readonly input?: string | Buffer | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

export interface GitRun {
  readonly status: number | null;
  readonly stdout: Buffer;
  readonly stderr: string;
}

export function gitRunSync(
  cwd: string,
  args: readonly string[],
  options: GitOptions = {},
): SyncResult<GitRun, GitError> {
  const spawned = airlockSync(
    () =>
      spawnSync('git', [...args], {
        cwd,
        env: options.env,
        input: options.input,
        maxBuffer: GIT_OUTPUT_LIMIT,
      }),
    (thrown) => new GitError({ message: errorMessage(thrown) }),
  );
  if (spawned.kind !== 'ok') return spawned;
  const { error, status, stdout, stderr } = spawned.value;
  if (error !== undefined) return err(new GitError({ message: error.message }));
  return ok({ status, stdout, stderr: stderr.toString('utf8').trim() });
}

export function gitBytesSync(
  cwd: string,
  args: readonly string[],
  options: GitOptions = {},
): SyncResult<Buffer, GitError> {
  const ran = gitRunSync(cwd, args, options);
  if (ran.kind !== 'ok') return ran;
  if (ran.value.status === STATUS_YES) return ok(ran.value.stdout);
  const { status, stderr } = ran.value;
  const detail = stderr === '' ? `ended with status ${String(status)}` : stderr;
  return err(new GitError({ message: `git ${args.join(' ')}: ${detail}` }));
}

export function gitSync(
  cwd: string,
  args: readonly string[],
  options: GitOptions = {},
): SyncResult<string, GitError> {
  const bytes = gitBytesSync(cwd, args, options);
  return bytes.kind === 'ok' ? ok(bytes.value.toString('utf8')) : bytes;
}

export async function git(
  cwd: string,
  args: readonly string[],
  input?: string,
): Promise<Result<string, GitError>> {
  return Promise.resolve(gitSync(cwd, args, { input }));
}

function succeeded(cwd: string, args: readonly string[]): SyncResult<boolean, GitError> {
  const ran = gitRunSync(cwd, args);
  if (ran.kind !== 'ok') return ran;
  if (ran.value.status === STATUS_YES) return ok(true);
  if (ran.value.status === STATUS_NO) return ok(false);
  const message = `git ${args.join(' ')}: ended with status ${String(ran.value.status)}`;
  return err(new GitError({ message }));
}

function merged(cwd: string, commits: MergeCommits): SyncResult<TreeMerge, GitError> {
  const args = [
    'merge-tree',
    '--write-tree',
    '--name-only',
    '-z',
    `--merge-base=${commits.base}`,
    commits.ours,
    commits.theirs,
  ];
  const ran = gitRunSync(cwd, args);
  if (ran.kind !== 'ok') return ran;
  const { status, stdout, stderr } = ran.value;
  const [tree = '', ...names] = stdout.toString('utf8').split('\0');
  if ((status !== STATUS_YES && status !== STATUS_NO) || tree === '') {
    const reason = stderr === '' ? `ended with status ${String(status)}` : stderr;
    return err(new GitError({ message: `git merge-tree: ${reason}` }));
  }
  const firstBreak = names.indexOf('');
  const conflicted = firstBreak === -1 ? names : names.slice(0, firstBreak);
  return ok({ tree, conflicted });
}

export async function gitSucceeds(
  cwd: string,
  args: readonly string[],
): Promise<Result<boolean, GitError>> {
  return Promise.resolve(succeeded(cwd, args));
}

export async function mergeTree(
  cwd: string,
  commits: MergeCommits,
): Promise<Result<TreeMerge, GitError>> {
  return Promise.resolve(merged(cwd, commits));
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
