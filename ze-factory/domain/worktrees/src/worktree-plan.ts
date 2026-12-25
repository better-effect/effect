import type { Op } from '@better-effect/kernel';
import type {
  Continuation,
  RunRecord,
  SerialLock,
  StateError,
  WorkState,
  WorktreeRecord,
} from '@better-effect/zf-model';
import type { MergedMain } from './main-merge.ts';
import type { ResumeFacts } from './leftover-text.ts';
import type { StandingOf } from './standing.ts';
import type { TakeRoom } from './room-pool-take.ts';
import type { PoolNote } from './room-pool-text.ts';
import type { LocalBranch, WorktreeAdd } from '@better-effect/zf-ports';
import { worktreesRootOf } from './worktrees-root.ts';
import { shaOfBase } from './scratch-base.ts';
import type { ScratchBase } from './scratch-base.ts';

export type { ScratchBase } from './scratch-base.ts';

export interface Continued {
  readonly path: string;
  readonly name: string;
  readonly branch: string | undefined;
  readonly ownHead?: string | undefined;
}
export interface Resumed {
  readonly path: string;
  readonly name: string;
  readonly branch: string | undefined;
  readonly text: string;
  readonly note: string;
  readonly facts: ResumeFacts;
  readonly fastForward: string | undefined;
}
export interface Pruned {
  readonly path: string;
  readonly name: string;
  readonly why: string;
  readonly merged?: boolean;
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
  readonly own?: Continued | undefined;
  readonly resumed?: Resumed | undefined;
  readonly pruned?: readonly Pruned[] | undefined;
  readonly kept?: readonly Pruned[] | undefined;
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
      readonly resume?: Resumed;
      readonly catchUp?: string;
      readonly fastForward?: string;
      readonly fallback?: WorktreePlan;
    }
  | {
      readonly kind: 'add';
      readonly row: number;
      readonly name: string;
      readonly add: WorktreeAdd;
      readonly fastForward: string | undefined;
      readonly catchUp?: string;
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
      readonly resumed?: string;
      readonly behindMain: number | undefined;
      readonly catchUpRefused: string | undefined;
      readonly mergedMain?: MergedMain;
      readonly mainConflicts?: readonly string[];
      readonly aside?: Pruned;
      readonly room?: PoolNote;
    }
  | {
      readonly kind: 'failed';
      readonly cause: 'no-worktree-name' | 'worktree-add-failed';
      readonly detail: string;
      readonly record: WorktreeRecord | undefined;
    };
export interface LeftoverOptions {
  readonly owner: string;
  readonly instance: string;
  readonly standing: StandingOf;
  readonly lock: SerialLock;
}
export interface FactsInput {
  readonly mainClone: string;
  readonly root: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly pull: PullHead | undefined;
  readonly continues: Continuation | undefined;
  readonly runId?: string;
  readonly leftovers?: LeftoverOptions;
  readonly holdHead?: boolean;
  readonly waitsMs?: readonly number[];
}
export interface MakeInput {
  readonly plan: WorktreePlan;
  readonly runId: string;
  readonly instance: string;
  readonly scratch: boolean;
  readonly record: (worktree: WorktreeRecord) => Op<void, StateError>;
  readonly takeRoom?: TakeRoom | undefined;
  readonly holdHead?: boolean;
  readonly waitsMs?: readonly number[];
}
export interface ScratchInput {
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly base: ScratchBase;
  readonly taken: ReadonlySet<string>;
  readonly root: string;
  readonly commitish?: string;
}

export const NAME_SUFFIX_LIMIT = 99;
export const NAME_SUFFIX_PATTERN = '(?:-(?:[2-9]|[1-9]\\d))?';
export const MAIN_REF = 'origin/main';
export const SCRATCH_SUBFOLDER = 'scratch';

export function scratchRootOf(mainClone: string, worktreesFolder: string, run: string): string {
  return `${worktreesRootOf(mainClone, worktreesFolder)}/${SCRATCH_SUBFOLDER}/${run.replaceAll('/', '-')}`;
}
export const NO_WORKTREE_STATES: readonly WorkState[] = Object.freeze([
  'plan',
  'plan-review',
  'decide',
  'merge',
]);
export const DETACHED_STATES: readonly WorkState[] = Object.freeze(['red-review', 'code-review']);

function baseNameOf(state: RunRecord['state'], issue: number): string {
  return `${state}-${String(issue)}`;
}

export function reviewTreePathOf(
  root: string,
  run: Pick<RunRecord, 'state' | 'issue'>,
): string | undefined {
  return DETACHED_STATES.some((state) => state === run.state)
    ? `${root}/${baseNameOf(run.state, run.issue)}`
    : undefined;
}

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
    ...(commitish === MAIN_REF ? {} : { catchUp: MAIN_REF }),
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
  catchUp?: string,
): WorktreePlan {
  return {
    kind: 'add',
    row,
    name,
    add: { kind: 'branch', path: `${facts.root}/${name}`, branch: facts.branch },
    fastForward,
    ...(catchUp === undefined ? {} : { catchUp }),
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
  return remote ? branchAdd(facts, name, 8, origin, MAIN_REF) : branchAdd(facts, name, 9, MAIN_REF);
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

function freshPlan(facts: WorktreeFacts): WorktreePlan {
  const name = nameOf(baseNameOf(facts.state, facts.issue), facts.taken);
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
    return branchAdd(facts, name, 4, undefined, MAIN_REF);
  }
  return ownedPlan(facts, name, facts.local);
}

function ownPlan(facts: WorktreeFacts, own: Continued): WorktreePlan | undefined {
  const { ownHead } = own;
  if (ownHead === undefined) return undefined;
  const base = { kind: 'reuse', name: own.name, path: own.path } as const;
  if (DETACHED_STATES.includes(facts.state)) {
    return ownHead === facts.pull?.headSha ? { ...base, branch: null } : undefined;
  }
  if (own.branch !== facts.branch) return undefined;
  return {
    ...base,
    branch: own.branch,
    catchUp: MAIN_REF,
    ...(facts.remoteSha === undefined ? {} : { fastForward: `origin/${facts.branch}` }),
  };
}

function reusedPlan(facts: WorktreeFacts): WorktreePlan | undefined {
  const own = facts.own === undefined ? undefined : ownPlan(facts, facts.own);
  if (own !== undefined) return own;
  if (facts.continued !== undefined) {
    return {
      kind: 'reuse',
      name: facts.continued.name,
      path: facts.continued.path,
      branch: facts.continued.branch ?? null,
    };
  }
  if (facts.resumed !== undefined) {
    return {
      kind: 'reuse',
      name: facts.resumed.name,
      path: facts.resumed.path,
      branch: facts.resumed.branch ?? null,
      resume: facts.resumed,
      catchUp: MAIN_REF,
      ...(facts.remoteSha === undefined ? {} : { fallback: freshPlan(facts) }),
    };
  }
  return undefined;
}

export function worktreePlan(facts: WorktreeFacts): WorktreePlan {
  if (NO_WORKTREE_STATES.includes(facts.state)) return { kind: 'none' };
  return reusedPlan(facts) ?? freshPlan(facts);
}

export function scratchPlan(input: ScratchInput): WorktreePlan {
  const name = nameOf(`${input.state}-${String(input.issue)}-scratch`, input.taken);
  if (name === undefined) return { kind: 'no-name' };
  const sha = shaOfBase(input.base);
  const commitish =
    sha ?? input.commitish ?? (input.base === 'origin/main' ? MAIN_REF : `origin/${input.branch}`);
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
