import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import { candidateOf, inspectedCandidate, nameOf } from './leftover-candidate.ts';
import type { Candidate } from './leftover-candidate.ts';
import { asideAt } from './leftover-aside.ts';
import { pruneAside } from './leftover-aside-prune.ts';
import type { AsidePrune } from './leftover-aside-prune.ts';
import { chosenLeftover } from './leftover-diverged.ts';
import { removeEmpty } from './leftover-remove.ts';
import type { RemoveScope } from './leftover-remove.ts';
import { idleOf, ownedEnded } from './leftover-owner.ts';
import type { WorkedFolders } from './leftover-owner.ts';
import { operationReason } from './operation.ts';
import { holdsWork, inspectWork } from './leftover-work.ts';
import { boundedTidy } from './tidy-bound.ts';
import type { TidyBound } from './tidy-bound.ts';
import { noteTidy } from './tidy-note.ts';
import { resumeNote, resumeText } from './leftover-text.ts';
import type { ResumeFacts } from './leftover-text.ts';
import { DETACHED_STATES, NAME_SUFFIX_PATTERN, NO_WORKTREE_STATES } from './worktree-plan.ts';
import type { Pruned, Resumed } from './worktree-plan.ts';

export { RESUMED_FILE, RESUMED_WHAT } from './leftover-text.ts';
export { holdsWork, inspectWork } from './leftover-work.ts';
export { foreignReason, isOwnedMark, ownedIdle } from './leftover-owner.ts';
export { WORKTREE_CONFIG_WORD, inspectedCandidate } from './leftover-candidate.ts';
export { removeEmpty } from './leftover-remove.ts';
export type { Candidate } from './leftover-candidate.ts';
export type { WorkRead } from './leftover-work.ts';

export type LeftoverScope = RemoveScope;
export interface LeftoverTarget {
  readonly root: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly remoteSha: string | undefined;
  readonly holdHead?: boolean;
}
export interface PruneInput {
  readonly root: string;
  readonly keep: ReadonlySet<string>;
  readonly kept?: Pruned[];
  readonly aside?: AsidePrune;
  readonly worked?: WorkedFolders | undefined;
  readonly bound?: TidyBound | undefined;
}
export interface LeftoverRead {
  readonly resumed: Resumed | undefined;
  readonly pruned: readonly Pruned[];
  readonly kept?: readonly Pruned[];
}
export function ownerOf(runID: string): string {
  const agent = runID.split('@')[0] ?? '';
  return agent.slice(0, agent.lastIndexOf('/') + 1);
}

export function issueOfName(name: string): string | undefined {
  const states = WORK_STATE_NAMES.filter((state) => !NO_WORKTREE_STATES.includes(state));
  return new RegExp(`^(?:${states.join('|')})-(\\d+)${NAME_SUFFIX_PATTERN}$`, 'u').exec(name)?.[1];
}

function nameFits(state: WorkState, issue: number, name: string): boolean {
  return new RegExp(`^${state}-${String(issue)}${NAME_SUFFIX_PATTERN}$`, 'u').test(name);
}

function resumedOf(target: LeftoverTarget, found: Candidate): Resumed {
  const remote = target.remoteSha !== undefined;
  const facts = {
    path: found.entry.path,
    mark: found.mark,
    branch: found.entry.branch,
    target: target.branch,
    head: found.work.head,
    dirty: found.work.dirty,
    ignored: found.work.ignored,
    log: found.work.log,
    own: found.work.own,
    remote,
    behind: found.work.behind,
  };
  return {
    path: found.entry.path,
    name: found.name,
    branch: found.entry.branch,
    text: resumeText(facts),
    note: resumeNote(found.name, found.mark, facts),
    facts,
    fastForward: remote && found.work.own === 0 ? `origin/${target.branch}` : undefined,
  };
}

function foundOf(
  git: GitPort,
  scope: LeftoverScope,
  target: LeftoverTarget,
  kept: Pruned[],
): Op<readonly Candidate[]> {
  return op('found-leftovers')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    const found: Candidate[] = [];
    for (const entry of trees.ok ? trees.value : []) {
      const name = nameOf(entry.path);
      if (entry.path !== `${target.root}/${name}`) continue;
      if (!nameFits(target.state, target.issue, name)) continue;
      if ((await ctx.use(asideAt(git, entry.path))) !== undefined) continue;
      const candidate = await ctx.use(
        candidateOf(git, scope, {
          entry,
          branch: target.branch,
          remote: target.remoteSha !== undefined,
          kept,
        }),
      );
      if (candidate !== undefined) found.push(candidate);
    }
    return found;
  });
}

export function readLeftovers(
  git: GitPort,
  scope: LeftoverScope,
  target: LeftoverTarget,
): Op<LeftoverRead> {
  return op('read-leftovers')(async (ctx) => {
    if (NO_WORKTREE_STATES.includes(target.state)) return { resumed: undefined, pruned: [] };
    const kept: Pruned[] = [];
    const found = await ctx.use(foundOf(git, scope, target, kept));
    const pruned: Pruned[] = [];
    for (const empty of found.filter((each) => !holdsWork(each.work))) {
      const gone = await ctx.use(removeEmpty(git, scope, empty, kept));
      if (gone !== undefined) pruned.push(gone);
    }
    const holding = DETACHED_STATES.includes(target.state)
      ? undefined
      : await ctx.use(
          chosenLeftover(git, {
            holding: found.filter((each) => holdsWork(each.work)),
            branch: target.branch,
            kept,
            ...(target.holdHead === undefined ? {} : { holdHead: target.holdHead }),
          }),
        );
    return {
      resumed: holding === undefined ? undefined : resumedOf(target, holding),
      pruned,
      kept,
    };
  });
}

export function remoteHas(
  git: GitPort,
  scope: LeftoverScope,
  branch: string,
): Op<boolean | undefined> {
  return op('leftover-remote-has')(async (ctx) => {
    if (scope.remoteBranches !== undefined) return scope.remoteBranches.has(branch);
    const remote = await ctx.use(attemptGit(git.remoteHead(branch)));
    return remote.ok ? remote.value !== undefined : undefined;
  });
}

export function remoteIssueBranches(git: GitPort): Op<ReadonlySet<string> | undefined> {
  return op('leftover-remote-branches')(async (ctx) => {
    const refs = await ctx.use(attemptGit(git.remoteRefs('refs/heads/issue-*')));
    if (!refs.ok) return undefined;
    return new Set(refs.value.map((ref) => ref.replace(/^refs\/heads\//u, '')));
  });
}

export function noteWork(scope: LeftoverScope, candidate: Candidate): void {
  const { work } = candidate;
  const path = candidate.entry.path;
  if (work.own > 0) {
    noteTidy(scope, {
      path,
      outcome: 'kept-unpushed',
      why: `${String(work.own)} commits are on no remote branch`,
    });
    return;
  }
  noteTidy(scope, {
    path,
    outcome: 'kept-dirty',
    why:
      work.dirty.length > 0
        ? `${String(work.dirty.length)} changed paths`
        : `${String(work.ignored.length)} ignored work files`,
  });
}

function readLeftover(
  git: GitPort,
  scope: LeftoverScope,
  entry: WorktreeEntry,
  kept?: Pruned[],
): Op<Candidate | undefined> {
  return op('read-one-leftover')(async (ctx) => {
    const mark = await ctx.use(ownedEnded(git, scope, entry));
    if (mark === undefined) return undefined;
    const busy = await ctx.use(operationReason(git, entry.path));
    if (busy !== undefined) {
      kept?.push({ path: entry.path, name: nameOf(entry.path), why: busy });
      noteTidy(scope, { path: entry.path, outcome: 'kept-dirty', why: busy });
      return undefined;
    }
    const branch = `issue-${issueOfName(nameOf(entry.path)) ?? ''}`;
    const remote = await ctx.use(remoteHas(git, scope, branch));
    const why =
      remote === undefined ? 'the remote branch could not be read' : 'it could not be inspected';
    const candidate =
      remote === undefined
        ? undefined
        : await ctx.use(
            inspectedCandidate(git, {
              entry,
              branch,
              remote,
              mark,
              quick: 'work',
              merged: scope.merged,
              ...(kept === undefined ? {} : { kept }),
            }),
          );
    if (candidate === undefined) {
      noteTidy(scope, { path: entry.path, outcome: 'kept-unread', why });
    }
    return candidate;
  });
}

function pruneWork(
  git: GitPort,
  scope: LeftoverScope,
  found: Candidate,
  aside: AsidePrune | undefined,
): Op<Pruned | undefined> {
  return op('prune-leftover-with-work')(async (ctx) => {
    const { path } = found.entry;
    const end =
      aside === undefined ? undefined : await ctx.use(pruneAside(git, scope, aside, found));
    if (end?.kind === 'removed') return { path, name: found.name, why: end.why };
    if (end?.kind === 'kept') noteTidy(scope, { path, outcome: 'kept-dirty', why: end.why });
    else noteWork(scope, found);
    return undefined;
  });
}

function pruneOne(
  git: GitPort,
  scope: LeftoverScope,
  entry: WorktreeEntry,
  input: Pick<PruneInput, 'kept' | 'aside' | 'worked'>,
): Op<Pruned | undefined> {
  const { kept, aside, worked } = input;
  return op('prune-one-leftover')(async (ctx) => {
    const candidate = await ctx.use(readLeftover(git, scope, entry, kept));
    if (candidate === undefined) return undefined;
    if (holdsWork(candidate.work)) return ctx.use(pruneWork(git, scope, candidate, aside));
    const idle = await ctx.use(idleOf(git, scope, entry, candidate.mark, worked));
    if (idle === undefined) return undefined;
    const gone = await ctx.use(removeEmpty(git, scope, candidate, kept));
    if (gone === undefined) {
      noteTidy(scope, { path: entry.path, outcome: 'kept-unread', why: 'it was not removed' });
    }
    return gone;
  });
}

export function pruneLeftovers(
  git: GitPort,
  scope: LeftoverScope,
  input: PruneInput,
): Op<readonly Pruned[]> {
  return op('prune-leftovers')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    const pruned: Pruned[] = [];
    for (const entry of trees.ok ? trees.value : []) {
      const name = nameOf(entry.path);
      if (issueOfName(name) === undefined || entry.path !== `${input.root}/${name}`) continue;
      if (input.keep.has(entry.path)) continue;
      const one = pruneOne(git, scope, entry, input);
      const gone = await ctx.use(boundedTidy(scope, entry.path, input.bound, one));
      if (gone !== undefined) pruned.push(gone);
    }
    return pruned;
  });
}

export function resumedAfterMerges(git: GitPort, resume: Resumed): Op<Resumed> {
  return op('resumed-after-merges')(async (ctx) => {
    const { facts } = resume;
    const work = await ctx.use(
      inspectWork(git, { path: facts.path, branch: facts.target, remote: facts.remote }),
    );
    if (work.kind === 'unknown') return resume;
    const fresh: ResumeFacts = {
      ...facts,
      head: work.head,
      dirty: work.dirty,
      ignored: work.ignored,
      log: work.log,
      own: work.own,
      behind: work.behind,
    };
    return {
      ...resume,
      facts: fresh,
      text: resumeText(fresh),
      note: resumeNote(resume.name, facts.mark, fresh),
    };
  });
}
