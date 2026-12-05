import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readlinkSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { airlock, err, NamedError, ok, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';

export class GitError extends NamedError('GitError')<{ readonly message: string }> {}

export type WorktreeFile =
  | { readonly kind: 'symlink'; readonly target: string }
  | { readonly kind: 'file'; readonly executable: boolean };

export const GIT_OUTPUT_LIMIT = 64 * 1024 * 1024;
export const MERGE_TEMP_PREFIX = 'pr-frozen-';

const EXECUTABLE_BITS = 0o111;
const STATUS_YES = 0;
const STATUS_NO = 1;
const MERGE_NAMES: readonly string[] = ['ours', 'base', 'theirs'];

function detailOf(thrown: unknown): string {
  if (!(thrown instanceof Error)) return String(thrown);
  const stderr: unknown = Reflect.get(thrown, 'stderr');
  const text =
    typeof stderr === 'string' || Buffer.isBuffer(stderr) ? stderr.toString().trim() : '';
  return text === '' ? thrown.message : text;
}

const failing = (describe: (thrown: unknown) => string): Airlock<GitError> =>
  airlock({
    classify: (thrown) => new GitError({ message: describe(thrown) }),
    retryOnError: false,
  });

const failingGit = (args: readonly string[]): Airlock<GitError> =>
  failing((thrown) => `git ${args.join(' ')}: ${detailOf(thrown)}`);

export function git(
  cwd: string,
  args: readonly string[],
  input?: string,
): Promise<Result<string, GitError>> {
  const call = failingGit(args);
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

function statusOf(cwd: string, args: readonly string[]): Promise<Result<number | null, GitError>> {
  const probe = failingGit(args);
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

export function gitBlob(cwd: string, id: string): Promise<Result<Buffer, GitError>> {
  const args = ['cat-file', 'blob', id];
  const call = failingGit(args);
  return run(
    call(() =>
      execFileSync('git', args, {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: GIT_OUTPUT_LIMIT,
      }),
    ),
  );
}

export function hashBytes(cwd: string, content: Buffer): Promise<Result<string, GitError>> {
  const args = ['hash-object', '--stdin'];
  const call = failingGit(args);
  return run(
    call(() =>
      execFileSync('git', args, {
        cwd,
        input: content,
        encoding: 'utf8',
        maxBuffer: GIT_OUTPUT_LIMIT,
      }).trim(),
    ),
  );
}

export function mergeFile(
  cwd: string,
  versions: { readonly ours: Buffer; readonly base: Buffer; readonly theirs: Buffer },
): Promise<Result<Buffer | undefined, GitError>> {
  const call = failingGit(['merge-file', '-p']);
  return run(
    call(() => {
      const folder = mkdtempSync(path.join(tmpdir(), MERGE_TEMP_PREFIX));
      try {
        const files = MERGE_NAMES.map((name) => path.join(folder, name));
        const contents = [versions.ours, versions.base, versions.theirs];
        files.forEach((file, index) => {
          writeFileSync(file, contents[index] ?? Buffer.alloc(0));
        });
        const merged = spawnSync('git', ['merge-file', '-p', ...files], {
          cwd,
          stdio: ['ignore', 'pipe', 'pipe'],
          maxBuffer: GIT_OUTPUT_LIMIT,
        });
        return merged.status === STATUS_YES ? merged.stdout : undefined;
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    }),
  );
}

export function worktreeFile(
  cwd: string,
  file: string,
): Promise<Result<WorktreeFile | undefined, GitError>> {
  const inspect = failing((thrown) => `${file} cannot be inspected: ${detailOf(thrown)}`);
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

export function realPath(file: string): Promise<Result<string, GitError>> {
  const resolve = failing((thrown) => `${file} cannot be resolved: ${detailOf(thrown)}`);
  return run(resolve(() => realpathSync(file)));
}
