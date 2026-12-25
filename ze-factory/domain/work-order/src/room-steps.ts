import { valueOp } from '@better-effect/zf-model';
import type { Op } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import { roomStepsReady } from '@better-effect/zf-worktrees';
import type { PoolNote } from '@better-effect/zf-worktrees';

export function readyStepsOf(
  context: { readonly git: GitPort },
  made: { readonly room?: PoolNote | undefined; readonly head: string },
): Op<readonly string[]> {
  const { room, head } = made;
  return room === undefined ? valueOp([]) : roomStepsReady(context.git, room, head);
}
