import { createHash } from 'node:crypto';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError, WorkOrder } from '@better-effect/zf-model';
import { namedPatch } from './plan-proof.ts';
import type { RequestContext } from './request-kinds.ts';
import type { RunRequest } from './run-requests.ts';
import { scratchTargetOf } from './scratch-request.ts';

export interface TreeStamp {
  readonly head: string;
  readonly tree: string;
}

const UNTRACKED_MARK = '?? ';

function digestOf(parts: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function worktreeStamp(
  { git }: Pick<RequestContext, 'git'>,
  path: string,
): Op<TreeStamp, GitError> {
  return op<{ errors: GitError }>('worktree-stamp')(async (ctx) => {
    const head = await ctx.use(git.head(path));
    const status = await ctx.use(git.strayStatus(path));
    const loose = status
      .split('\0')
      .filter((line) => line.startsWith(UNTRACKED_MARK))
      .map((line) => line.slice(UNTRACKED_MARK.length));
    const staged = await ctx.use(git.diffCached(path));
    const working = await ctx.use(git.diffWorking(path));
    const hashes = loose.length === 0 ? [] : await ctx.use(git.hashFiles(path, loose));
    return { head, tree: digestOf([status, staged, working, hashes]) };
  });
}

function refsOf(context: RequestContext, order: WorkOrder): Op<readonly string[], GitError> {
  return op<{ errors: GitError }>('refs-stamp')(async (ctx) => {
    const { branch } = scratchTargetOf(order);
    const main = await ctx.use(context.git.revParse('origin/main', context.mainClone));
    const own = await ctx.use(context.git.revParse(`origin/${branch}`, context.mainClone));
    return [main ?? 'none', own ?? 'none'];
  });
}

function usesRefs(order: WorkOrder, request: RunRequest): boolean {
  if (order.worktree === null) return true;
  return request.base !== undefined || request.patch !== undefined;
}

function proofParts(
  context: RequestContext,
  order: WorkOrder,
  request: RunRequest,
): Op<readonly unknown[]> {
  return op('proof-stamp')(async (ctx) => {
    const named = await ctx.use(namedPatch(context.files, order.runDir, request.patch));
    return named.kind === 'patch' && named.patch === request.patch ? [] : [named];
  });
}

export function treeStampOf(
  context: RequestContext,
  order: WorkOrder,
  request: RunRequest,
): Op<TreeStamp | undefined> {
  return op('tree-stamp')(async (ctx) => {
    const read = op<{ errors: GitError }>('tree-stamp-read')(async (inner) => {
      const refs = usesRefs(order, request) ? await inner.use(refsOf(context, order)) : [];
      const proof = await inner.use(proofParts(context, order, request));
      if (order.worktree === null) return { head: refs.join(' '), tree: digestOf(proof) };
      const own = await inner.use(worktreeStamp(context, order.worktree.path));
      const tree = proof.length === 0 ? own.tree : digestOf([own.tree, ...proof]);
      return { head: [own.head, ...refs].join(' '), tree };
    });
    const done = await ctx.use(settle(read));
    return done.kind === 'ok' ? done.value : undefined;
  });
}
