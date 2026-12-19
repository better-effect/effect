import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Continuation } from './documents.ts';
import type { GitError, StateError } from './errors.ts';
import type { WorkState, WorktreeRecord } from './model.ts';
import type { GitPort, LocalBranch, WorktreeAdd } from './ports.ts';
import type { RunFiles } from './run-files.ts';
import { sameSha } from './sha.ts';
import { attempt } from './serial-lock.ts';
import type { SerialLock } from './serial-lock.ts';

export { standOnBase } from './base-stand.ts';
export type { BaseStand, StandInput } from './base-stand.ts';

export interface Continued {
  readonly path: string;
  readonly name: string;
  readonly branch: string | undefined;
}
export interface PullHead {
  readonly number: number;
  readonly headSha: string;
}
export interface WorktreeFacts {
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly root: string;
  readonly local: LocalBranch | undefined;
  readonly remoteSha: string | undefined;
  readonly pull: PullHead | undefined;
  readonly taken: ReadonlySet<string>;
  readonly continued: Continued | undefined;
}
export type WorktreePlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'no-name' }
  | { readonly kind: 'refused'; readonly detail: string }
  | {
      readonly kind: 'reuse';
      readonly name: string;
      readonly path: string;
      readonly branch: string | null;
    }
  | {
      readonly kind: 'add';
      readonly row: number;
      readonly name: string;
      readonly add: WorktreeAdd;
      readonly fastForward: string | undefined;
      readonly fetch: string | undefined;
      readonly expectHead: string | undefined;
      readonly detached: boolean;
      readonly branch: string | null;
      readonly note: string | undefined;
    };
export type WorktreeMade =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'made';
      readonly record: WorktreeRecord;
      readonly baseSha: string;
      readonly note: string | undefined;
    }
  | {
      readonly kind: 'failed';
      readonly cause: 'no-worktree-name' | 'worktree-add-failed';
      readonly detail: string;
      readonly record: WorktreeRecord | undefined;
    };
export type ScratchBase = 'origin/main' | 'issue-branch' | 'issue-branch-merged-with-main';
export interface FactsInput {
  readonly mainClone: string;
  readonly root: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly pull: PullHead | undefined;
  readonly continues: Continuation | undefined;
}
export interface MakeInput {
  readonly plan: WorktreePlan;
  readonly runId: string;
  readonly scratch: boolean;
  readonly record: (worktree: WorktreeRecord) => Op<void, StateError>;
}
export interface ScratchInput {
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly base: ScratchBase;
  readonly taken: ReadonlySet<string>;
  readonly root: string;
}

export const NAME_SUFFIX_LIMIT = 9;
export const MAIN_REF = 'origin/main';
export const SCRATCH_SUBFOLDER = 'scratch';

export function scratchRootOf(mainClone: string, worktreesFolder: string, run: string): string {
  return `${mainClone}/${worktreesFolder}/${SCRATCH_SUBFOLDER}/${run.replaceAll('/', '-')}`;
}
export const NO_WORKTREE_STATES: readonly WorkState[] = Object.freeze([
  'plan',
  'plan-review',
  'decide',
  'merge',
]);
export const DETACHED_STATES: readonly WorkState[] = Object.freeze(['red-review', 'code-review']);

export function nameOf(base: string, taken: ReadonlySet<string>): string | undefined {
  if (!taken.has(base)) return base;
  for (let suffix = 2; suffix <= NAME_SUFFIX_LIMIT; suffix += 1) {
    const name = `${base}-${String(suffix)}`;
    if (!taken.has(name)) return name;
  }
  return undefined;
}

function detachedAdd(
  facts: WorktreeFacts,
  name: string,
  row: number,
  commitish: string,
  note?: string,
): WorktreePlan {
  return {
    kind: 'add',
    row,
    name,
    add: { kind: 'detached', path: `${facts.root}/${name}`, commitish },
    fastForward: undefined,
    fetch: undefined,
    expectHead: undefined,
    detached: true,
    branch: null,
    note,
  };
}

function branchAdd(
  facts: WorktreeFacts,
  name: string,
  row: number,
  fastForward: string | undefined,
): WorktreePlan {
  return {
    kind: 'add',
    row,
    name,
    add: { kind: 'branch', path: `${facts.root}/${name}`, branch: facts.branch },
    fastForward,
    fetch: undefined,
    expectHead: undefined,
    detached: false,
    branch: facts.branch,
    note: undefined,
  };
}

function ownedPlan(facts: WorktreeFacts, name: string, local: LocalBranch): WorktreePlan {
  const remote = facts.remoteSha !== undefined;
  const origin = `origin/${facts.branch}`;
  if (local.checkedOutAt !== undefined) {
    return detachedAdd(
      facts,
      name,
      5,
      remote ? origin : MAIN_REF,
      `${facts.branch} is checked out in ${local.checkedOutAt}`,
    );
  }
  if (local.ownCommits > 0) {
    return remote
      ? detachedAdd(
          facts,
          name,
          6,
          origin,
          `local ${facts.branch} holds ${String(local.ownCommits)} commits not on the remote, newest ${local.sha}`,
        )
      : detachedAdd(
          facts,
          name,
          7,
          MAIN_REF,
          `local ${facts.branch} holds commits not on main, newest ${local.sha}; left as it is`,
        );
  }
  return remote ? branchAdd(facts, name, 8, origin) : branchAdd(facts, name, 9, MAIN_REF);
}

function reviewPlan(facts: WorktreeFacts, name: string): WorktreePlan {
  const { pull } = facts;
  if (pull === undefined || pull.headSha === '') {
    return {
      kind: 'refused',
      detail: `a ${facts.state} worktree needs the head of a pull request`,
    };
  }
  return {
    kind: 'add',
    row: 2,
    name,
    add: { kind: 'detached', path: `${facts.root}/${name}`, commitish: pull.headSha },
    fastForward: undefined,
    fetch: `pull/${String(pull.number)}/head`,
    expectHead: pull.headSha,
    detached: true,
    branch: null,
    note: undefined,
  };
}

export function worktreePlan(facts: WorktreeFacts): WorktreePlan {
  if (NO_WORKTREE_STATES.includes(facts.state)) return { kind: 'none' };
  if (facts.continued !== undefined) {
    return {
      kind: 'reuse',
      name: facts.continued.name,
      path: facts.continued.path,
      branch: facts.continued.branch ?? null,
    };
  }
  const name = nameOf(`${facts.state}-${String(facts.issue)}`, facts.taken);
  if (name === undefined) return { kind: 'no-name' };
  if (DETACHED_STATES.includes(facts.state)) return reviewPlan(facts, name);
  if (facts.local === undefined) {
    if (facts.remoteSha === undefined) {
      return {
        kind: 'add',
        row: 3,
        name,
        add: {
          kind: 'new-branch',
          path: `${facts.root}/${name}`,
          branch: facts.branch,
          base: MAIN_REF,
        },
        fastForward: undefined,
        fetch: undefined,
        expectHead: undefined,
        detached: false,
        branch: facts.branch,
        note: undefined,
      };
    }
    return branchAdd(facts, name, 4, undefined);
  }
  return ownedPlan(facts, name, facts.local);
}

export function scratchPlan(input: ScratchInput): WorktreePlan {
  const name = nameOf(`${input.state}-${String(input.issue)}-scratch`, input.taken);
  if (name === undefined) return { kind: 'no-name' };
  const commitish = input.base === 'origin/main' ? MAIN_REF : `origin/${input.branch}`;
  return {
    kind: 'add',
    row: 10,
    name,
    add: { kind: 'detached', path: `${input.root}/${name}`, commitish },
    fastForward: undefined,
    fetch: undefined,
    expectHead: undefined,
    detached: true,
    branch: null,
    note: undefined,
  };
}

function nameMatches(state: WorkState, issue: number, name: string): boolean {
  return new RegExp(`^${state}-${String(issue)}(?:-[2-9])?$`, 'u').test(name);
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

export function readWorktreeFacts(
  git: GitPort,
  files: RunFiles,
  input: FactsInput,
): Op<WorktreeFacts, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('read-worktree-facts')(async (ctx) => {
    const remoteSha = await ctx.use(git.remoteHead(input.branch));
    if (remoteSha !== undefined) await ctx.use(git.fetch(input.branch));
    const local = await ctx.use(git.localBranch(input.branch));
    const taken = await ctx.use(takenNamesOf(git, files, input.root));
    const trees = await ctx.use(git.worktrees());
    let continued: Continued | undefined;
    if (input.continues !== undefined) {
      for (const tree of trees) {
        const name = tree.path.slice(tree.path.lastIndexOf('/') + 1);
        if (!nameMatches(input.state, input.issue, name)) continue;
        const mark = await ctx.use(git.readWorktreeMark(tree.path));
        const busy = await ctx.use(git.processesIn(tree.path));
        if (mark === input.continues.runId && busy.length === 0) {
          continued = { path: tree.path, name, branch: tree.branch };
          break;
        }
      }
    }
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

function reuseWorktree(
  git: GitPort,
  input: MakeInput,
  plan: Extract<WorktreePlan, { kind: 'reuse' }>,
): Op<WorktreeMade, StateError> {
  return op<{ errors: StateError }>('reuse-worktree')(async (ctx) => {
    const marked = await ctx.use(attempt(git.markWorktree(plan.path, input.runId)));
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
    const head = await ctx.use(attempt(git.head(plan.path)));
    return { kind: 'made', record, baseSha: head.ok ? head.value : '', note: undefined };
  });
}

function fetchFirst(
  git: GitPort,
  plan: Extract<WorktreePlan, { kind: 'add' }>,
): Op<WorktreeMade | undefined, StateError> {
  return op<{ errors: StateError }>('fetch-before-add')(async (ctx) => {
    if (plan.fetch === undefined) return undefined;
    const fetched = await ctx.use(attempt(git.fetch(plan.fetch)));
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

function addWorktree(
  git: GitPort,
  lock: SerialLock,
  input: MakeInput,
  plan: Extract<WorktreePlan, { kind: 'add' }>,
): Op<WorktreeMade, StateError> {
  return op<{ errors: StateError }>('add-worktree')(async (ctx) => {
    const { path } = plan.add;
    const refused = await ctx.use(fetchFirst(git, plan));
    if (refused !== undefined) return refused;
    const added = await ctx.use(attempt(lock.run(git.addWorktree(plan.add))));
    if (!added.ok) return failed('worktree-add-failed', added.detail, undefined);
    const record = recordOf(plan, path, input.scratch);
    const marked = await ctx.use(attempt(git.markWorktree(path, input.runId)));
    await ctx.use(input.record(record));
    if (!marked.ok) return failed('worktree-add-failed', marked.detail, record);
    if (plan.fastForward !== undefined) {
      const forwarded = await ctx.use(attempt(git.merge(path, plan.fastForward, 'ff-only')));
      if (!forwarded.ok) return failed('worktree-add-failed', forwarded.detail, record);
      if (forwarded.value === 'conflict') {
        return failed('worktree-add-failed', `fast-forward to ${plan.fastForward} refused`, record);
      }
    }
    const head = await ctx.use(attempt(git.head(path)));
    if (!head.ok) return failed('worktree-add-failed', head.detail, record);
    const wrong = headProblem(plan, head.value);
    if (wrong !== undefined) return failed('worktree-add-failed', wrong, record);
    return { kind: 'made', record, baseSha: head.value, note: plan.note };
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
        return ctx.use(reuseWorktree(git, input, plan));
      case 'add':
        return ctx.use(addWorktree(git, lock, input, plan));
      default:
        return plan satisfies never;
    }
  });
}
