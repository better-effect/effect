import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import { inspectedCandidate, remoteHas, removeEmpty } from './leftover.ts';
import { idleOf, ownedEnded } from './leftover-owner.ts';
import type { Candidate, LeftoverScope, PruneInput } from './leftover.ts';
import { operationReason } from './operation.ts';
import { saveThenRemoveScratch } from './scratch-save.ts';
import type { PatchSink } from './scratch-save.ts';
import { boundedTidy } from './tidy-bound.ts';
import { noteTidy } from './tidy-note.ts';
import type { TidyOutcome } from './tidy-note.ts';
import { SCRATCH_SUBFOLDER } from './worktree-plan.ts';

export const LEGACY_SCRATCH_FOLDER = 'scratch-worktrees';

export interface ScratchPruneInput extends PruneInput {
  readonly legacyRoot: string;
  readonly sinkOf: (runID: string) => PatchSink;
  readonly keepChanges?: ReadonlySet<string> | undefined;
}
export type ScratchPruneEnd =
  | {
      readonly kind: 'removed';
      readonly path: string;
      readonly name: string;
      readonly why: string;
      readonly patch: string | undefined;
      readonly base: string | undefined;
      readonly merged?: boolean;
    }
  | {
      readonly kind: 'kept';
      readonly path: string;
      readonly name: string;
      readonly reason: string;
      readonly outcome: TidyOutcome;
    };

const YOUNG_CHANGES = 'it holds changes: they are saved as a patch and it goes when it is older';

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function issueOfScratch(name: string): string | undefined {
  return /^[a-z]+(?:-[a-z]+)*-(\d+)-scratch(?:-\d+)?$/u.exec(name)?.[1];
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

export function inScratchPlace(
  input: { readonly root: string; readonly legacyRoot: string },
  path: string,
): boolean {
  const parent = parentOf(path);
  if (parent === input.root) return true;
  const run = parent.slice(`${input.root}/${SCRATCH_SUBFOLDER}/`.length);
  if (parent.startsWith(`${input.root}/${SCRATCH_SUBFOLDER}/`)) {
    return run !== '' && !run.includes('/');
  }
  return parent.startsWith(`${input.legacyRoot}/`) && nameOf(parent) === LEGACY_SCRATCH_FOLDER;
}

function kept(
  entry: WorktreeEntry,
  reason: string,
  outcome: TidyOutcome = 'kept-dirty',
): ScratchPruneEnd {
  return { kind: 'kept', path: entry.path, name: nameOf(entry.path), reason, outcome };
}

function dirtyEnd(
  git: GitPort,
  scope: LeftoverScope,
  input: ScratchPruneInput,
  found: Candidate,
): Op<ScratchPruneEnd> {
  const { entry, mark } = found;
  const name = nameOf(entry.path);
  return op('prune-dirty-scratch')(async (ctx) => {
    const saved = await ctx.use(
      saveThenRemoveScratch(git, {
        path: entry.path,
        lock: scope.lock,
        name,
        sink: input.sinkOf(mark),
      }),
    );
    return saved.kind === 'removed'
      ? {
          kind: 'removed',
          path: entry.path,
          name,
          why: `its changes are saved in ${saved.patch}`,
          patch: saved.patch,
          base: saved.base,
        }
      : kept(entry, saved.reason);
  });
}

function endOf(
  git: GitPort,
  scope: LeftoverScope,
  input: ScratchPruneInput,
  found: Candidate,
): Op<ScratchPruneEnd | undefined> {
  const { entry, work } = found;
  return op('prune-scratch-end')(async (ctx) => {
    if (work.ignored.length > 0) return kept(entry, `${String(work.ignored.length)} ignored files`);
    if (work.own > 0) return kept(entry, 'commits are not pushed', 'kept-unpushed');
    const dirty = work.dirty.length > 0;
    if (dirty && input.keepChanges?.has(entry.path) === true) {
      return kept(entry, YOUNG_CHANGES, 'kept-changes');
    }
    const worked = dirty ? undefined : input.worked;
    if ((await ctx.use(idleOf(git, scope, entry, found.mark, worked))) === undefined) {
      return undefined;
    }
    if (dirty) return ctx.use(dirtyEnd(git, scope, input, found));
    const gone = await ctx.use(removeEmpty(git, scope, found));
    return gone === undefined
      ? undefined
      : {
          ...gone,
          kind: 'removed',
          patch: undefined,
          base: undefined,
        };
  });
}

function pruneScratch(
  git: GitPort,
  scope: LeftoverScope,
  input: ScratchPruneInput,
  entry: WorktreeEntry,
): Op<ScratchPruneEnd | undefined> {
  return op('prune-one-scratch')(async (ctx) => {
    const mark = await ctx.use(ownedEnded(git, scope, entry));
    if (mark === undefined) return undefined;
    const busy = await ctx.use(operationReason(git, entry.path));
    if (busy !== undefined) return kept(entry, busy);
    const branch = `issue-${issueOfScratch(nameOf(entry.path)) ?? ''}`;
    const remote = await ctx.use(remoteHas(git, scope, branch));
    if (remote === undefined)
      return kept(entry, 'the remote branch could not be read', 'kept-unread');
    const found = await ctx.use(
      inspectedCandidate(git, {
        entry,
        branch,
        remote,
        mark,
        quick: 'commits',
        merged: scope.merged,
      }),
    );
    if (found === undefined) return kept(entry, 'it could not be inspected', 'kept-unread');
    return ctx.use(endOf(git, scope, input, found));
  });
}

export function pruneScratches(
  git: GitPort,
  scope: LeftoverScope,
  input: ScratchPruneInput,
): Op<readonly ScratchPruneEnd[]> {
  return op('prune-scratches')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    const ends: ScratchPruneEnd[] = [];
    for (const entry of trees.ok ? trees.value : []) {
      if (entry.branch !== undefined || input.keep.has(entry.path)) continue;
      if (issueOfScratch(nameOf(entry.path)) === undefined || !inScratchPlace(input, entry.path))
        continue;
      const one = pruneScratch(git, scope, input, entry);
      const end = await ctx.use(boundedTidy(scope, entry.path, input.bound, one));
      if (end?.kind === 'kept') {
        noteTidy(scope, { path: end.path, outcome: end.outcome, why: end.reason });
      }
      if (end !== undefined) ends.push(end);
    }
    return ends;
  });
}
