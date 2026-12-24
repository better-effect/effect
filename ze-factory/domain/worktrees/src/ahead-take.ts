import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, sameSha } from '@better-effect/zf-model';
import type { SerialLock, StateError, WorkState, WorktreeRecord } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { isBuildDaemon } from './daemon.ts';
import { isAheadMark, parseAheadNote, AHEAD_FILE } from './ahead-text.ts';
import type { AheadNote } from './ahead-text.ts';
import type { StopSignal } from './prepare.ts';
import { catchUpOf } from './worktree.ts';
import { issueOfName } from './leftover.ts';
import { MAIN_REF } from './worktree-plan.ts';
import type { WorktreeMade } from './worktree-plan.ts';

export type MadeTree = Extract<WorktreeMade, { readonly kind: 'made' }>;
export interface AheadTree {
  readonly path: string;
  readonly mark: string;
  readonly instance: string;
  readonly branch?: string;
  readonly sha?: string;
}
export type AheadDropped =
  | { readonly kind: 'removed' }
  | { readonly kind: 'kept'; readonly reason: string };
export interface AdoptInput {
  readonly path: string;
  readonly name: string;
  readonly branch: string;
  readonly mark: string;
  readonly instance: string;
  readonly runId: string;
  readonly preparedSha: string;
  readonly holdHead?: boolean;
  readonly record: (worktree: WorktreeRecord) => Op<void, StateError>;
}
export interface AdoptAsk {
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly runId: string;
  readonly signal: StopSignal;
  readonly holdHead?: boolean;
  readonly record: (worktree: WorktreeRecord) => Op<void, StateError>;
}
export type AheadTaken =
  | { readonly kind: 'none'; readonly why: string }
  | { readonly kind: 'made'; readonly made: MadeTree; readonly fresh: boolean }
  | { readonly kind: 'failed'; readonly detail: string; readonly record: WorktreeRecord };
export interface AheadFound {
  readonly path: string;
  readonly name: string;
  readonly mark: string;
  readonly note: AheadNote | undefined;
}
export interface ScanInput {
  readonly root: string;
  readonly owner: string;
  readonly instance: string;
}

function markProblem(git: GitPort, tree: AheadTree): Op<string | undefined> {
  return op('ahead-mark-problem')(async (ctx) => {
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(tree.path)));
    if (!mark.ok) return `its mark cannot be read: ${mark.detail}`;
    if (mark.value !== tree.mark) return 'its mark changed';
    const instance = await ctx.use(attemptGit(git.readWorktreeInstance(tree.path)));
    if (!instance.ok) return `its instance cannot be read: ${instance.detail}`;
    return instance.value === tree.instance ? undefined : 'its instance changed';
  });
}

function busyProblem(git: GitPort, tree: AheadTree): Op<string | undefined> {
  return op('ahead-busy-problem')(async (ctx) => {
    const processes = await ctx.use(attemptGit(git.processesIn(tree.path)));
    if (!processes.ok) return `its processes cannot be listed: ${processes.detail}`;
    const busy = processes.value.find((entry) => !isBuildDaemon(entry.command, tree.path));
    if (busy !== undefined) return `process ${String(busy.pid)} works in it`;
    const operation = await ctx.use(attemptGit(git.operationIn(tree.path)));
    if (!operation.ok) return `its operation state cannot be read: ${operation.detail}`;
    return operation.value === undefined
      ? undefined
      : `an operation is in progress (${operation.value})`;
  });
}

function stateProblem(git: GitPort, tree: AheadTree): Op<string | undefined> {
  return op('ahead-state-problem')(async (ctx) => {
    const status = await ctx.use(attemptGit(git.status(tree.path)));
    if (!status.ok) return `its status cannot be read: ${status.detail}`;
    if (status.value.length > 0) return `it holds ${String(status.value.length)} changed paths`;
    if (tree.sha === undefined) return undefined;
    const head = await ctx.use(attemptGit(git.head(tree.path)));
    if (!head.ok) return `its head cannot be read: ${head.detail}`;
    return sameSha(head.value, tree.sha) ? undefined : 'its head moved';
  });
}

function branchProblem(git: GitPort, tree: AheadTree): Op<string | undefined> {
  return op('ahead-branch-problem')(async (ctx) => {
    if (tree.branch === undefined) return undefined;
    const trees = await ctx.use(attemptGit(git.worktrees()));
    if (!trees.ok) return `the worktrees cannot be listed: ${trees.detail}`;
    const entry = trees.value.find((candidate) => candidate.path === tree.path);
    if (entry === undefined) return 'it is not listed';
    return entry.branch === tree.branch ? undefined : 'it stands on another branch';
  });
}

export function aheadProblem(git: GitPort, tree: AheadTree): Op<string | undefined> {
  return op('ahead-problem')(async (ctx) => {
    for (const check of [
      markProblem(git, tree),
      busyProblem(git, tree),
      branchProblem(git, tree),
      stateProblem(git, tree),
    ]) {
      const problem = await ctx.use(check);
      if (problem !== undefined) return problem;
    }
    return undefined;
  });
}

export function dropAhead(
  git: GitPort,
  lock: SerialLock,
  tree: AheadTree,
): Op<AheadDropped, StateError> {
  const guarded = op('drop-ahead-checked')(async (ctx): Promise<AheadDropped> => {
    const problem = await ctx.use(aheadProblem(git, tree));
    if (problem !== undefined) return { kind: 'kept', reason: problem };
    const removed = await ctx.use(attemptGit(git.removeWorktree(tree.path, false)));
    return removed.ok
      ? { kind: 'removed' }
      : { kind: 'kept', reason: `it was not removed: ${removed.detail}` };
  });
  return op<{ errors: StateError }>('drop-ahead')(async (ctx) => ctx.use(lock.run(guarded)));
}

function recordOf(input: AdoptInput): WorktreeRecord {
  return {
    path: input.path,
    name: input.name,
    branch: input.branch,
    detached: false,
    scratch: false,
    madeByThisRun: true,
  };
}

function forwardRemote(git: GitPort, input: AdoptInput): Op<string | undefined> {
  return op('adopt-ahead-forward')(async (ctx) => {
    const remote = await ctx.use(attemptGit(git.remoteHead(input.branch)));
    if (!remote.ok) return remote.detail;
    if (remote.value === undefined) return undefined;
    const fetched = await ctx.use(attemptGit(git.fetch(input.branch)));
    if (!fetched.ok) return fetched.detail;
    const merged = await ctx.use(
      attemptGit(git.merge(input.path, `origin/${input.branch}`, 'ff-only')),
    );
    if (!merged.ok) return merged.detail;
    return merged.value === 'conflict'
      ? `fast-forward to origin/${input.branch} refused`
      : undefined;
  });
}

export function adoptAhead(
  git: GitPort,
  lock: SerialLock,
  input: AdoptInput,
): Op<AheadTaken, StateError> {
  const tree: AheadTree = {
    path: input.path,
    mark: input.mark,
    instance: input.instance,
    branch: input.branch,
  };
  return op<{ errors: StateError }>('adopt-ahead')(async (ctx): Promise<AheadTaken> => {
    const problem = await ctx.use(aheadProblem(git, tree));
    if (problem !== undefined) return { kind: 'none', why: problem };
    const marked = await ctx.use(
      attemptGit(lock.run(git.markWorktree(input.path, input.runId, input.instance))),
    );
    if (!marked.ok) return { kind: 'none', why: marked.detail };
    const record = recordOf(input);
    await ctx.use(input.record(record));
    const refused = await ctx.use(forwardRemote(git, input));
    if (refused !== undefined) return { kind: 'failed', detail: refused, record };
    const caught = await ctx.use(catchUpOf(git, input.path, MAIN_REF, input.holdHead));
    const head = await ctx.use(attemptGit(git.head(input.path)));
    if (!head.ok) return { kind: 'failed', detail: head.detail, record };
    const made: MadeTree = {
      kind: 'made',
      record,
      baseSha: head.value,
      note: `prepared ahead for ${input.name}`,
      ...caught,
    };
    return { kind: 'made', made, fresh: sameSha(head.value, input.preparedSha) };
  });
}

function nameOfPath(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function foundOf(git: GitPort, scan: ScanInput, path: string): Op<AheadFound | undefined> {
  return op('scan-ahead-one')(async (ctx) => {
    const name = nameOfPath(path);
    if (path !== `${scan.root}/${name}` || issueOfName(name) === undefined) return undefined;
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(path)));
    if (!mark.ok || mark.value === undefined) return undefined;
    if (!isAheadMark(mark.value) || !mark.value.startsWith(scan.owner)) return undefined;
    const instance = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    if (!instance.ok || instance.value !== scan.instance) return undefined;
    const text = await ctx.use(attemptGit(git.readGitFile(path, AHEAD_FILE)));
    return { path, name, mark: mark.value, note: parseAheadNote(text.ok ? text.value : undefined) };
  });
}

export function scanAhead(git: GitPort, scan: ScanInput): Op<readonly AheadFound[]> {
  return op('scan-ahead')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    const found: AheadFound[] = [];
    for (const tree of trees.ok ? trees.value : []) {
      const one = await ctx.use(foundOf(git, scan, tree.path));
      if (one !== undefined) found.push(one);
    }
    return found;
  });
}
