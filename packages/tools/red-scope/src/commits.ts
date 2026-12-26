import { err, NamedError, ok } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import { git, gitSucceeds } from '@better-effect/tools-io/git';
import type { GitError } from '@better-effect/tools-io/git';

export class RedScopeError extends NamedError('RedScopeError')<{ readonly message: string }> {}

export type GateFailure = GitError | RedScopeError;

export const refuse = (message: string): Err<RedScopeError> => err(new RedScopeError({ message }));

export async function knowsCommit(cwd: string, sha: string): Promise<Result<boolean, GitError>> {
  return gitSucceeds(cwd, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]);
}

export async function mergeBase(
  cwd: string,
  left: string,
  right: string,
): Promise<Result<string, GitError>> {
  const output = await git(cwd, ['merge-base', left, right]);
  return output.kind === 'ok' ? ok(output.value.trim()) : output;
}
