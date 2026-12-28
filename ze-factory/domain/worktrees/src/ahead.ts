import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, valueOp } from '@better-effect/zf-model';
import type { SerialLock, StateError, WorkState } from '@better-effect/zf-model';
import type { Exec, GitPort } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { AHEAD_FILE, AHEAD_ROWS, MANIFEST_PATHS, aheadNoteText } from './ahead-text.ts';
import { dropAhead } from './ahead-take.ts';
import { prepareWorktree } from './prepare.ts';
import type { PrepareTimes, StopSignal } from './prepare.ts';
import { factsReadOf } from './facts-read.ts';
import type { FactsRead } from './facts-read.ts';
import { roomStepsReady } from './room-pool.ts';
import type { TakeRoom } from './room-pool-take.ts';
import { GRAPH_FILE, poolInputsOf } from './room-pool-text.ts';
import type { PoolNote } from './room-pool-text.ts';
import { makeWorktree, readWorktreeFacts } from './worktree.ts';
import { MAIN_REF, NAME_SUFFIX_PATTERN, worktreePlan } from './worktree-plan.ts';
import type { PullHead, WorktreeFacts, WorktreePlan } from './worktree-plan.ts';

export interface AheadDeps {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly files: RunFiles;
  readonly exec: Exec;
}
export interface AheadMakeInput {
  readonly mainClone: string;
  readonly root: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly pull: PullHead | undefined;
  readonly mark: string;
  readonly instance: string;
  readonly nxCacheFolder: string;
  readonly runDir: string;
  readonly signal: StopSignal;
  readonly times: PrepareTimes | undefined;
  readonly takeRoom?: TakeRoom | undefined;
}
export type AheadMade =
  | {
      readonly kind: 'ready';
      readonly path: string;
      readonly name: string;
      readonly sha: string;
      readonly room: PoolNote;
    }
  | { readonly kind: 'skipped'; readonly why: string }
  | { readonly kind: 'failed'; readonly why: string; readonly removed: boolean }
  | { readonly kind: 'stopped'; readonly path: string };

type AddPlan = Extract<WorktreePlan, { readonly kind: 'add' }>;
type Planned =
  | { readonly kind: 'plan'; readonly plan: AddPlan }
  | { readonly kind: 'skipped'; readonly why: string };

function skipped(why: string): Planned {
  return { kind: 'skipped', why };
}

function nameFits(input: AheadMakeInput, name: string): boolean {
  return new RegExp(`^${input.state}-${String(input.issue)}${NAME_SUFFIX_PATTERN}$`, 'u').test(
    name,
  );
}

function factsOf(deps: AheadDeps, input: AheadMakeInput): Op<FactsRead> {
  return factsReadOf(
    readWorktreeFacts(deps.git, deps.files, {
      mainClone: input.mainClone,
      root: input.root,
      state: input.state,
      issue: input.issue,
      branch: input.branch,
      pull: input.pull,
      continues: undefined,
    }),
  );
}

function manifestProblem(
  git: GitPort,
  input: AheadMakeInput,
  facts: WorktreeFacts,
): Op<string | undefined> {
  return op('ahead-manifest-problem')(async (ctx) => {
    if (facts.remoteSha === undefined) return undefined;
    const changed = await ctx.use(
      attemptGit(git.changedFiles(MAIN_REF, `origin/${input.branch}`, MANIFEST_PATHS)),
    );
    if (!changed.ok) return `the manifest files cannot be compared: ${changed.detail}`;
    return changed.value.length === 0
      ? undefined
      : `the branch changes manifest files: ${changed.value.join(', ')}`;
  });
}

function planOf(deps: AheadDeps, input: AheadMakeInput): Op<Planned> {
  return op('ahead-plan')(async (ctx) => {
    const facts = await ctx.use(factsOf(deps, input));
    if (!facts.ok) return skipped(facts.detail);
    if ([...facts.value.taken].some((name) => nameFits(input, name))) {
      return skipped('a worktree of the item exists');
    }
    const plan = worktreePlan(facts.value);
    if (plan.kind !== 'add' || !AHEAD_ROWS.includes(plan.row)) {
      return skipped(`the plan is ${plan.kind === 'add' ? `row ${String(plan.row)}` : plan.kind}`);
    }
    const problem = await ctx.use(manifestProblem(deps.git, input, facts.value));
    return problem === undefined ? { kind: 'plan', plan } : skipped(problem);
  });
}

function dropFailed(
  deps: AheadDeps,
  input: AheadMakeInput,
  path: string,
  why: string,
): Op<AheadMade, StateError> {
  return op<{ errors: StateError }>('ahead-drop-failed')(async (ctx) => {
    const dropped = await ctx.use(
      dropAhead(deps.git, deps.lock, { path, mark: input.mark, instance: input.instance }),
    );
    return { kind: 'failed', why, removed: dropped.kind === 'removed' };
  });
}

function noteOf(
  deps: AheadDeps,
  input: AheadMakeInput,
  path: string,
): Op<{ readonly sha: string } | { readonly why: string }> {
  return op('ahead-write-note')(async (ctx) => {
    const head = await ctx.use(attemptGit(deps.git.head(path)));
    if (!head.ok) return { why: head.detail };
    const text = aheadNoteText({
      sha: head.value,
      state: input.state,
      issue: input.issue,
      branch: input.branch,
      at: new Date().toISOString(),
    });
    const written = await ctx.use(attemptGit(deps.git.writeGitFile(path, AHEAD_FILE, text)));
    return written.ok ? { sha: head.value } : { why: written.detail };
  });
}

const AHEAD_MODULES = 'ahead';

function roomNoteOf(
  deps: AheadDeps,
  path: string,
  sha: string,
  from: PoolNote | undefined,
): Op<PoolNote> {
  return op('ahead-room-note')(async (ctx) => {
    if (from !== undefined) return { ...from, sha };
    const graph = await ctx.use(
      recover(deps.files.readText(`${path}/${GRAPH_FILE}`), {
        StateError: (): undefined => undefined,
      }),
    );
    const at = new Date().toISOString();
    return { sha, at, modules: AHEAD_MODULES, ...poolInputsOf(graph) };
  });
}

function prepared(
  deps: AheadDeps,
  input: AheadMakeInput,
  tree: { readonly path: string; readonly name: string; readonly room: PoolNote | undefined },
): Op<AheadMade, StateError> {
  const { path, name } = tree;
  return op<{ errors: StateError }>('ahead-prepare')(async (ctx) => {
    const head = await ctx.use(attemptGit(deps.git.head(path)));
    const skip =
      tree.room === undefined || !head.ok
        ? []
        : await ctx.use(roomStepsReady(deps.git, tree.room, head.value));
    const done = await ctx.use(
      prepareWorktree(deps.exec, deps.files, {
        git: deps.git,
        worktree: path,
        mainClone: input.mainClone,
        nxCacheFolder: input.nxCacheFolder,
        runDir: input.runDir,
        signal: input.signal,
        times: input.times,
        skip,
      }),
    );
    if (done.kind === 'stopped') return { kind: 'stopped', path };
    if (done.kind === 'failed') return ctx.use(dropFailed(deps, input, path, done.cause));
    const note = await ctx.use(noteOf(deps, input, path));
    if ('why' in note) return ctx.use(dropFailed(deps, input, path, note.why));
    const room = await ctx.use(roomNoteOf(deps, path, note.sha, tree.room));
    return { kind: 'ready', path, name, sha: note.sha, room };
  });
}

export function makeAhead(deps: AheadDeps, input: AheadMakeInput): Op<AheadMade, StateError> {
  return op<{ errors: StateError }>('make-ahead')(async (ctx): Promise<AheadMade> => {
    const planned = await ctx.use(planOf(deps, input));
    if (planned.kind === 'skipped') return planned;
    const made = await ctx.use(
      makeWorktree(deps.git, deps.lock, {
        plan: planned.plan,
        runId: input.mark,
        instance: input.instance,
        scratch: false,
        holdHead: true,
        takeRoom: input.takeRoom,
        record: () => valueOp(undefined),
      }),
    );
    if (made.kind === 'none') return { kind: 'skipped', why: 'no worktree is needed' };
    if (made.kind === 'failed') {
      if (made.record === undefined) return { kind: 'failed', why: made.detail, removed: true };
      return ctx.use(dropFailed(deps, input, made.record.path, made.detail));
    }
    return ctx.use(prepared(deps, input, { ...made.record, room: made.room }));
  });
}
