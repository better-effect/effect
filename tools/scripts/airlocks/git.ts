import { NamedError, unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export class GitError extends NamedError('GitError')<{ readonly message: string }> {}

export function git(
  cwd: string,
  args: readonly string[],
  input?: string,
): Promise<Result<string, GitError>> {
  const given = input === undefined ? 'no input' : 'input';
  return unreachable(`git ${args.join(' ')} in ${cwd} with ${given} is not implemented`);
}
