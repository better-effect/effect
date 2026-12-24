import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export function operationReason(git: GitPort, path: string): Op<string | undefined> {
  return op('worktree-operation-reason')(async (ctx) => {
    const operation = await ctx.use(attemptGit(git.operationIn(path)));
    if (!operation.ok) return `its operation state cannot be read: ${operation.detail}`;
    return operation.value === undefined
      ? undefined
      : `an operation is in progress in it (${operation.value})`;
  });
}
