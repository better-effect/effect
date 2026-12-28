import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock, StateError } from '@better-effect/zf-model';
import type { GitPort, WorktreeAdd } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { aheadProblem } from './ahead-take.ts';
import { entryAt } from './room-clone.ts';
import type { PoolNote } from './room-pool-text.ts';
import { builtThere, modulesHashOf } from './room-reuse.ts';

export interface PoolTakeDeps {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly files: RunFiles;
}
export interface PoolTakeInput {
  readonly path: string;
  readonly mark: string;
  readonly instance: string;
  readonly note: PoolNote;
  readonly built: readonly string[];
  readonly add: WorktreeAdd;
  readonly runId: string;
}
export type TakeRoomAsk = Pick<PoolTakeInput, 'add' | 'runId' | 'instance'>;
export type TakeRoom = (ask: TakeRoomAsk) => Op<PoolNote | undefined, StateError>;
export type PoolTaken =
  | { readonly kind: 'taken' }
  | { readonly kind: 'returned'; readonly why: string }
  | { readonly kind: 'refused'; readonly why: string; readonly path: string };

function preparedProblem(deps: PoolTakeDeps, input: PoolTakeInput): Op<string | undefined> {
  const { path, note } = input;
  return op('pool-prepared-problem')(async (ctx) => {
    const entry = await ctx.use(entryAt(deps.git, path));
    if (entry === undefined) return 'it is not listed';
    if (entry.branch !== undefined) return `it stands on the branch ${entry.branch}`;
    if (entry.head !== note.sha) return 'its head moved';
    const modules = await ctx.use(modulesHashOf(deps.files, path));
    if (modules !== note.modules) return 'its installed modules changed';
    const built = await ctx.use(builtThere(deps.files, path, input.built));
    return built ? undefined : 'a built file is missing';
  });
}

function standsOn(git: GitPort, path: string, add: WorktreeAdd): Op<string | undefined> {
  return op('pool-stand-on')(async (ctx) => {
    if (add.kind !== 'detached') {
      const base = add.kind === 'new-branch' ? add.base : undefined;
      const switched = await ctx.use(attemptGit(git.checkoutBranch(path, add.branch, base)));
      return switched.ok ? undefined : switched.detail;
    }
    const sha = await ctx.use(attemptGit(git.revParse(add.commitish)));
    if (!sha.ok) return sha.detail;
    if (sha.value === undefined) return `${add.commitish} cannot be resolved`;
    const moved = await ctx.use(attemptGit(git.checkoutDetached(path, sha.value)));
    return moved.ok ? undefined : moved.detail;
  });
}

function putBack(deps: PoolTakeDeps, input: PoolTakeInput, why: string): Op<PoolTaken> {
  const { git } = deps;
  const { path, note, add } = input;
  return op('pool-put-back')(async (ctx) => {
    const stood = await ctx.use(attemptGit(git.checkoutDetached(add.path, note.sha)));
    if (!stood.ok) return { kind: 'refused', why, path: add.path };
    const back = await ctx.use(attemptGit(git.moveWorktree(add.path, path)));
    return back.ok ? { kind: 'returned', why } : { kind: 'refused', why, path: add.path };
  });
}

function handedOver(deps: PoolTakeDeps, input: PoolTakeInput): Op<PoolTaken> {
  const { git } = deps;
  const { path, add } = input;
  return op('pool-hand-over')(async (ctx) => {
    const moved = await ctx.use(attemptGit(git.moveWorktree(path, add.path)));
    if (!moved.ok) return { kind: 'returned', why: moved.detail };
    const stuck = await ctx.use(standsOn(git, add.path, add));
    if (stuck !== undefined) return ctx.use(putBack(deps, input, stuck));
    const marked = await ctx.use(
      attemptGit(git.markWorktree(add.path, input.runId, input.instance)),
    );
    return marked.ok ? { kind: 'taken' } : { kind: 'refused', why: marked.detail, path: add.path };
  });
}

export function takePoolRoom(deps: PoolTakeDeps, input: PoolTakeInput): Op<PoolTaken> {
  const { path, mark, instance } = input;
  return op('take-pool-room')(async (ctx): Promise<PoolTaken> => {
    const problem =
      (await ctx.use(preparedProblem(deps, input))) ??
      (await ctx.use(aheadProblem(deps.git, { path, mark, instance })));
    if (problem !== undefined) return { kind: 'refused', why: problem, path };
    return ctx.use(deps.lock.run(handedOver(deps, input)));
  });
}
