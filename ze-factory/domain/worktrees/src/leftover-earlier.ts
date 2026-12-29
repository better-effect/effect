import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, isRunID } from '@better-effect/zf-model';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import { inspectedCandidate } from './leftover-candidate.ts';
import { removeEmpty } from './leftover-remove.ts';
import type { RemoveScope } from './leftover-remove.ts';
import { holdsWork } from './leftover-work.ts';
import { issueOfName, noteWork, ownerOf, remoteHas } from './leftover.ts';
import { issueOfScratch } from './scratch-prune.ts';
import { boundedTidy } from './tidy-bound.ts';
import type { TidyBound } from './tidy-bound.ts';
import { nameOfPath, noteTidy } from './tidy-note.ts';
import type { TidyNote } from './tidy-note.ts';
import { isTidyCandidate } from './tidy-slice.ts';
import type { TidyShape } from './tidy-slice.ts';
import type { Pruned } from './worktree-plan.ts';

export interface EarlierRule {
  readonly isQuiet: (owner: string) => Op<boolean>;
}
export interface EarlierPrune extends TidyShape {
  readonly rule: EarlierRule;
  readonly keep: ReadonlySet<string>;
  readonly bound?: TidyBound | undefined;
}
export interface EarlierEnd {
  readonly judged: readonly string[];
  readonly pruned: readonly Pruned[];
}
interface EarlierOwner {
  readonly mark: string;
  readonly scope: RemoveScope;
}
type Kept = Pick<TidyNote, 'outcome' | 'why'>;

const NOT_REMOVED = 'it was not removed';

export function earlierOwnerOf(owner: string, mark: string | undefined): string | undefined {
  if (owner === '' || mark === undefined || !isRunID(mark)) return undefined;
  const found = ownerOf(mark);
  return found === owner ? undefined : found;
}

function unmergedScopeOf(scope: RemoveScope, owner: string, instance: string): RemoveScope {
  const { standing, lock, note, remoteBranches, lockLight } = scope;
  return {
    owner,
    instance,
    standing,
    lock,
    ...(note === undefined ? {} : { note }),
    ...(remoteBranches === undefined ? {} : { remoteBranches }),
    ...(lockLight === undefined ? {} : { lockLight }),
  };
}

function earlierScopeOf(
  git: GitPort,
  scope: RemoveScope,
  rule: EarlierRule,
  path: string,
): Op<EarlierOwner | undefined> {
  return op('earlier-scope')(async (ctx) => {
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(path)));
    if (!mark.ok || mark.value === undefined) return undefined;
    const owner = earlierOwnerOf(scope.owner, mark.value);
    if (owner === undefined || !(await ctx.use(rule.isQuiet(owner)))) return undefined;
    if ((await ctx.use(scope.standing(mark.value))) !== 'ended') return undefined;
    const instance = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    if (!instance.ok || instance.value === undefined) return undefined;
    return { mark: mark.value, scope: unmergedScopeOf(scope, owner, instance.value) };
  });
}

function unread(why: string): Kept {
  return { outcome: 'kept-unread', why };
}

function endOf(
  git: GitPort,
  { mark, scope }: EarlierOwner,
  entry: WorktreeEntry,
): Op<Pruned | Kept> {
  return op('earlier-end')(async (ctx) => {
    const name = nameOfPath(entry.path);
    const branch = `issue-${issueOfName(name) ?? issueOfScratch(name) ?? ''}`;
    const remote = await ctx.use(remoteHas(git, scope, branch));
    if (remote === undefined) return unread('the remote branch could not be read');
    const found = await ctx.use(
      inspectedCandidate(git, { entry, branch, remote, mark, quick: 'work' }),
    );
    if (found === undefined) return unread('it could not be inspected');
    if (holdsWork(found.work)) noteWork(scope, found);
    const kept: Pruned[] = [];
    const gone = holdsWork(found.work)
      ? undefined
      : await ctx.use(removeEmpty(git, scope, found, kept));
    const why = kept[0]?.why;
    return gone ?? (why === undefined ? unread(NOT_REMOVED) : { outcome: 'kept-dirty', why });
  });
}

function pruneOne(
  git: GitPort,
  earlier: EarlierOwner,
  entry: WorktreeEntry,
): Op<Pruned | undefined> {
  return op('prune-one-earlier')(async (ctx) => {
    const notes: TidyNote[] = [];
    const own: RemoveScope = {
      ...earlier.scope,
      note: (note) => {
        notes.push(note);
      },
    };
    const end = await ctx.use(endOf(git, { ...earlier, scope: own }, entry));
    if (!('outcome' in end)) return end;
    const { outcome, why } = notes[0] ?? end;
    noteTidy(earlier.scope, { path: entry.path, outcome, why });
    return undefined;
  });
}

export function pruneEarlier(
  git: GitPort,
  scope: RemoveScope,
  input: EarlierPrune,
): Op<EarlierEnd> {
  return op('prune-earlier-names')(async (ctx) => {
    const judged: string[] = [];
    const pruned: Pruned[] = [];
    const trees = await ctx.use(attemptGit(git.worktrees()));
    for (const entry of trees.ok ? trees.value : []) {
      if (input.keep.has(entry.path) || !isTidyCandidate(input, entry)) continue;
      const earlier = await ctx.use(earlierScopeOf(git, scope, input.rule, entry.path));
      if (earlier === undefined) continue;
      judged.push(entry.path);
      const gone = await ctx.use(
        boundedTidy(scope, entry.path, input.bound, pruneOne(git, earlier, entry)),
      );
      if (gone !== undefined) pruned.push(gone);
    }
    return { judged, pruned };
  });
}
