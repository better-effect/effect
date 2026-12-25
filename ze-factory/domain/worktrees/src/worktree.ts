import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  Attempt,
  GitError,
  StateError,
  WorkState,
  WorktreeRecord,
  SerialLock,
} from '@better-effect/zf-model';
import type { GitPort, WorktreeAdd } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { sameSha, attemptGit } from '@better-effect/zf-model';
import { NETWORK_WAITS_MS, retryGit, tryGitAgain } from './git-retry.ts';
import { tryMerge } from './main-merge.ts';
import type { MergedMain } from './main-merge.ts';
import { asideAt, setAside } from './leftover-aside.ts';
import { divergedRemoteOf } from './leftover-diverged.ts';
import { readLeftovers, resumedAfterMerges } from './leftover.ts';
import type { LeftoverRead } from './leftover.ts';
import type { PoolNote } from './room-pool-text.ts';
import type {
  Continued,
  FactsInput,
  MakeInput,
  WorktreeFacts,
  WorktreeMade,
  WorktreePlan,
} from './worktree-plan.ts';
import { NAME_SUFFIX_PATTERN } from './worktree-plan.ts';

export { standOnBase } from './base-stand.ts';
export type { BaseStand, StandInput } from './base-stand.ts';

function nameMatches(state: WorkState, issue: number, name: string): boolean {
  return new RegExp(`^${state}-${String(issue)}${NAME_SUFFIX_PATTERN}$`, 'u').test(name);
}

export function takenNamesOf(
  git: GitPort,
  files: RunFiles,
  root: string,
): Op<ReadonlySet<string>, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('taken-names')(async (ctx) => {
    const trees = await ctx.use(git.worktrees());
    const listed = await ctx.use(files.list(root));
    return new Set<string>([
      ...listed,
      ...trees.map((tree) => tree.path.slice(tree.path.lastIndexOf('/') + 1)),
    ]);
  });
}

function treeOfRun(
  git: GitPort,
  input: FactsInput,
  runID: string,
): Op<Continued | undefined, GitError> {
  return op<{ errors: GitError }>('worktree-of-run')(async (ctx) => {
    for (const tree of await ctx.use(git.worktrees())) {
      const name = tree.path.slice(tree.path.lastIndexOf('/') + 1);
      if (!nameMatches(input.state, input.issue, name)) continue;
      const mark = await ctx.use(git.readWorktreeMark(tree.path));
      if (mark !== runID) continue;
      if ((await ctx.use(asideAt(git, tree.path))) !== undefined) continue;
      const busy = await ctx.use(git.processesIn(tree.path));
      if (busy.length === 0) {
        return { path: tree.path, name, branch: tree.branch };
      }
    }
    return undefined;
  });
}

function continuedOf(git: GitPort, input: FactsInput): Op<Continued | undefined, GitError> {
  return op<{ errors: GitError }>('continued-worktree')(async (ctx) =>
    input.continues === undefined
      ? undefined
      : ctx.use(treeOfRun(git, input, input.continues.runId)),
  );
}

function ownOf(git: GitPort, input: FactsInput): Op<Continued | undefined> {
  return op('own-worktree')(async (ctx) => {
    if (input.runId === undefined || input.continues !== undefined) return undefined;
    const found = await ctx.use(attemptGit(treeOfRun(git, input, input.runId)));
    if (!found.ok || found.value === undefined) return undefined;
    const head = await ctx.use(attemptGit(git.head(found.value.path)));
    const status = await ctx.use(attemptGit(git.status(found.value.path)));
    return head.ok && status.ok && status.value.length === 0
      ? { ...found.value, ownHead: head.value }
      : undefined;
  });
}

function leftoversOf(
  git: GitPort,
  input: FactsInput,
  remoteSha: string | undefined,
): Op<LeftoverRead> {
  const { leftovers } = input;
  if (leftovers === undefined) {
    return op('no-leftovers')(async () => Promise.resolve({ resumed: undefined, pruned: [] }));
  }
  return readLeftovers(git, leftovers, {
    root: input.root,
    state: input.state,
    issue: input.issue,
    branch: input.branch,
    remoteSha,
    ...(input.holdHead === undefined ? {} : { holdHead: input.holdHead }),
  });
}

export function readWorktreeFacts(
  git: GitPort,
  files: RunFiles,
  input: FactsInput,
): Op<WorktreeFacts, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('read-worktree-facts')(async (ctx) => {
    const waits = input.waitsMs ?? NETWORK_WAITS_MS;
    const remoteSha = await ctx.use(retryGit(() => git.remoteHead(input.branch), waits));
    if (remoteSha !== undefined) await ctx.use(retryGit(() => git.fetch(input.branch), waits));
    const local = await ctx.use(git.localBranch(input.branch));
    const continued = await ctx.use(continuedOf(git, input));
    const own = await ctx.use(ownOf(git, input));
    const left =
      continued === undefined && own === undefined
        ? await ctx.use(leftoversOf(git, input, remoteSha))
        : { resumed: undefined, pruned: [] };
    const taken = await ctx.use(takenNamesOf(git, files, input.root));
    return {
      state: input.state,
      issue: input.issue,
      branch: input.branch,
      root: input.root,
      local,
      remoteSha,
      pull: input.pull,
      taken,
      continued,
      ...(own === undefined ? {} : { own }),
      ...(left.resumed === undefined ? {} : { resumed: left.resumed }),
      ...(left.pruned.length === 0 ? {} : { pruned: left.pruned }),
      ...(left.kept === undefined || left.kept.length === 0 ? {} : { kept: left.kept }),
    };
  });
}

function recordOf(
  plan: Extract<WorktreePlan, { kind: 'add' }>,
  path: string,
  scratch: boolean,
): WorktreeRecord {
  return {
    path,
    name: plan.name,
    branch: plan.branch,
    detached: plan.detached,
    scratch,
    madeByThisRun: true,
  };
}

type FailCause = 'no-worktree-name' | 'worktree-add-failed';

function failed(
  cause: FailCause,
  detail: string,
  record: WorktreeRecord | undefined,
): WorktreeMade {
  return { kind: 'failed', cause, detail, record };
}

export interface CaughtUp {
  readonly behindMain: number | undefined;
  readonly catchUpRefused: string | undefined;
  readonly mergedMain?: MergedMain;
  readonly mainConflicts?: readonly string[];
}

const CAUGHT_UP: CaughtUp = Object.freeze({ behindMain: 0, catchUpRefused: undefined });

export function catchUpOf(
  git: GitPort,
  path: string,
  base: string | undefined,
  holdHead = false,
): Op<CaughtUp> {
  return op('catch-up-to-main')(async (ctx) => {
    if (base === undefined) return CAUGHT_UP;
    const merged = await ctx.use(attemptGit(git.merge(path, base, 'ff-only')));
    if (merged.ok && merged.value === 'merged') return CAUGHT_UP;
    const behind = await ctx.use(attemptGit(git.countCommits(path, `HEAD..${base}`)));
    const behindMain = behind.ok ? behind.value : undefined;
    if (holdHead) return { behindMain, catchUpRefused: base };
    const tried = await ctx.use(tryMerge(git, { path, base, behind: behindMain }));
    if (tried.kind === 'merged') return { ...CAUGHT_UP, mergedMain: tried.merged };
    return {
      behindMain,
      catchUpRefused: base,
      ...(tried.kind === 'conflict' ? { mainConflicts: tried.files } : {}),
    };
  });
}

type ReusePlan = Extract<WorktreePlan, { kind: 'reuse' }>;

function remoteRefused(git: GitPort, plan: ReusePlan): Op<string | undefined> {
  const { path, resume } = plan;
  return op('leftover-remote-refused')(async (ctx) => {
    if (resume === undefined) return undefined;
    if (resume.fastForward !== undefined) {
      const moved = await ctx.use(attemptGit(git.merge(path, resume.fastForward, 'ff-only')));
      const stands = (moved.ok && moved.value === 'merged') || resume.facts.behind === 0;
      return stands
        ? undefined
        : `git refused the fast-forward to ${resume.fastForward}, for example because of a changed file`;
    }
    const base = divergedRemoteOf(resume);
    if (base === undefined) return undefined;
    const tried = await ctx.use(tryMerge(git, { path, base, behind: resume.facts.behind }));
    return tried.kind === 'merged'
      ? undefined
      : `it diverged from ${base} and git refused the merge, for example because of a changed file`;
  });
}

function reuseOrFresh(
  git: GitPort,
  lock: SerialLock,
  input: MakeInput,
  plan: ReusePlan,
): Op<WorktreeMade, StateError> {
  return op<{ errors: StateError }>('reuse-or-fresh-worktree')(async (ctx) => {
    const why = await ctx.use(remoteRefused(git, plan));
    if (why === undefined) return ctx.use(reuseWorktree(git, input, plan));
    if (plan.fallback === undefined) return failed('worktree-add-failed', why, undefined);
    await ctx.use(setAside(git, plan.path, why));
    const made = await ctx.use(makeWorktree(git, lock, { ...input, plan: plan.fallback }));
    return made.kind === 'made'
      ? { ...made, aside: { path: plan.path, name: plan.name, why } }
      : made;
  });
}

function reuseWorktree(
  git: GitPort,
  input: MakeInput,
  plan: ReusePlan,
): Op<WorktreeMade, StateError> {
  return op<{ errors: StateError }>('reuse-worktree')(async (ctx) => {
    const marked = await ctx.use(
      attemptGit(git.markWorktree(plan.path, input.runId, input.instance)),
    );
    if (!marked.ok) return failed('worktree-add-failed', marked.detail, undefined);
    const record: WorktreeRecord = {
      path: plan.path,
      name: plan.name,
      branch: plan.branch,
      detached: plan.branch === null,
      scratch: input.scratch,
      madeByThisRun: false,
    };
    await ctx.use(input.record(record));
    if (plan.fastForward !== undefined) {
      await ctx.use(attemptGit(git.merge(plan.path, plan.fastForward, 'ff-only')));
    }
    const caught = await ctx.use(catchUpOf(git, plan.path, plan.catchUp, input.holdHead));
    const head = await ctx.use(attemptGit(git.head(plan.path)));
    const resume =
      plan.resume === undefined ? undefined : await ctx.use(resumedAfterMerges(git, plan.resume));
    return {
      kind: 'made',
      record,
      baseSha: head.ok ? head.value : '',
      note: resume?.note,
      ...(resume === undefined ? {} : { resumed: resume.text }),
      ...caught,
    };
  });
}

function fetchFirst(
  git: GitPort,
  plan: Extract<WorktreePlan, { kind: 'add' }>,
  waits: readonly number[],
): Op<WorktreeMade | undefined, StateError> {
  return op<{ errors: StateError }>('fetch-before-add')(async (ctx) => {
    const { fetch } = plan;
    if (fetch === undefined) return undefined;
    const fetched = await ctx.use(tryGitAgain(() => git.fetch(fetch), waits));
    return fetched.ok ? undefined : failed('worktree-add-failed', fetched.detail, undefined);
  });
}

function headProblem(
  plan: Extract<WorktreePlan, { kind: 'add' }>,
  head: string,
): string | undefined {
  return plan.expectHead === undefined || sameSha(head, plan.expectHead)
    ? undefined
    : `the worktree is at ${head}, not at the pull head ${plan.expectHead}`;
}

function placedTree(
  git: GitPort,
  lock: SerialLock,
  input: MakeInput,
  add: WorktreeAdd,
): Op<Attempt<{ readonly room?: PoolNote }>, StateError> {
  const { takeRoom, runId, instance } = input;
  return op<{ errors: StateError }>('placed-tree')(async (ctx) => {
    const room =
      takeRoom === undefined ? undefined : await ctx.use(takeRoom({ add, runId, instance }));
    if (room !== undefined) return { ok: true, value: { room } };
    const added = await ctx.use(attemptGit(lock.run(git.addWorktree(add))));
    return added.ok ? { ok: true, value: {} } : added;
  });
}

function addWorktree(
  git: GitPort,
  lock: SerialLock,
  input: MakeInput,
  plan: Extract<WorktreePlan, { kind: 'add' }>,
): Op<WorktreeMade, StateError> {
  return op<{ errors: StateError }>('add-worktree')(async (ctx) => {
    const { path } = plan.add;
    const refused = await ctx.use(fetchFirst(git, plan, input.waitsMs ?? NETWORK_WAITS_MS));
    if (refused !== undefined) return refused;
    const placed = await ctx.use(placedTree(git, lock, input, plan.add));
    if (!placed.ok) return failed('worktree-add-failed', placed.detail, undefined);
    const record = recordOf(plan, path, input.scratch);
    const marked = await ctx.use(attemptGit(git.markWorktree(path, input.runId, input.instance)));
    await ctx.use(input.record(record));
    if (!marked.ok) return failed('worktree-add-failed', marked.detail, record);
    if (plan.fastForward !== undefined) {
      const forwarded = await ctx.use(attemptGit(git.merge(path, plan.fastForward, 'ff-only')));
      if (!forwarded.ok) return failed('worktree-add-failed', forwarded.detail, record);
      if (forwarded.value === 'conflict') {
        return failed('worktree-add-failed', `fast-forward to ${plan.fastForward} refused`, record);
      }
    }
    const caught = await ctx.use(catchUpOf(git, path, plan.catchUp, input.holdHead));
    const head = await ctx.use(attemptGit(git.head(path)));
    if (!head.ok) return failed('worktree-add-failed', head.detail, record);
    const wrong = headProblem(plan, head.value);
    if (wrong !== undefined) return failed('worktree-add-failed', wrong, record);
    return {
      kind: 'made',
      record,
      baseSha: head.value,
      note: plan.note,
      ...caught,
      ...placed.value,
    };
  });
}

export function makeWorktree(
  git: GitPort,
  lock: SerialLock,
  input: MakeInput,
): Op<WorktreeMade, StateError> {
  const { plan } = input;
  return op<{ errors: StateError }>('make-worktree')(async (ctx) => {
    switch (plan.kind) {
      case 'none':
        return { kind: 'none' };
      case 'no-name':
        return failed('no-worktree-name', 'no free worktree name', undefined);
      case 'refused':
        return failed('worktree-add-failed', plan.detail, undefined);
      case 'reuse':
        return ctx.use(reuseOrFresh(git, lock, input, plan));
      case 'add':
        return ctx.use(addWorktree(git, lock, input, plan));
      default:
        return plan satisfies never;
    }
  });
}
