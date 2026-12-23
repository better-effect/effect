import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, startedAtOf, WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { GitError, SerialLock, WorkState } from '@better-effect/zf-model';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import { isBuildDaemon } from './daemon.ts';
import { operationReason } from './operation.ts';
import { holdsWork, inspectWork } from './leftover-work.ts';
import type { WorkRead } from './leftover-work.ts';
import { hiddenReason, nestedGitReason } from './scratch-keep.ts';
import type { StandingOf } from './standing.ts';
import { resumeNote, resumeText } from './leftover-text.ts';
import type { ResumeFacts } from './leftover-text.ts';
import { DETACHED_STATES, NO_WORKTREE_STATES } from './worktree-plan.ts';
import type { Pruned, Resumed } from './worktree-plan.ts';

export { RESUMED_FILE, RESUMED_WHAT } from './leftover-text.ts';
export { holdsWork, inspectWork } from './leftover-work.ts';
export type { WorkRead } from './leftover-work.ts';

export interface LeftoverScope {
  readonly owner: string;
  readonly instance: string;
  readonly standing: StandingOf;
  readonly lock: SerialLock;
  readonly remoteBranches?: ReadonlySet<string>;
}
export interface LeftoverTarget {
  readonly root: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly remoteSha: string | undefined;
}
export interface PruneInput {
  readonly root: string;
  readonly keep: ReadonlySet<string>;
  readonly kept?: Pruned[];
}
export interface LeftoverRead {
  readonly resumed: Resumed | undefined;
  readonly pruned: readonly Pruned[];
  readonly kept?: readonly Pruned[];
}
export const WORKTREE_CONFIG_WORD = 'git-config-refused: worktree';
export interface Candidate {
  readonly entry: WorktreeEntry;
  readonly branch: string;
  readonly remote: boolean;
  readonly name: string;
  readonly mark: string;
  readonly work: Extract<WorkRead, { kind: 'read' }>;
}

const NO_WORK = 'it holds no commit and no change of its own';

export function ownerOf(runID: string): string {
  const agent = runID.split('@')[0] ?? '';
  return agent.slice(0, agent.lastIndexOf('/') + 1);
}

export function isOwnedMark(owner: string, mark: string | undefined): boolean {
  return (
    owner !== '' && mark !== undefined && mark.startsWith(owner) && startedAtOf(mark) !== undefined
  );
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function issueOfName(name: string): string | undefined {
  const states = WORK_STATE_NAMES.filter((state) => !NO_WORKTREE_STATES.includes(state));
  return new RegExp(`^(?:${states.join('|')})-(\\d+)(?:-[2-9])?$`, 'u').exec(name)?.[1];
}

function nameFits(state: WorkState, issue: number, name: string): boolean {
  return new RegExp(`^${state}-${String(issue)}(?:-[2-9])?$`, 'u').test(name);
}

function ownedEnded(
  git: GitPort,
  scope: LeftoverScope,
  entry: WorktreeEntry,
): Op<string | undefined> {
  return op('owned-ended-worktree')(async (ctx) => {
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(entry.path)));
    if (!mark.ok || mark.value === undefined || !isOwnedMark(scope.owner, mark.value)) {
      return undefined;
    }
    const instance = await ctx.use(attemptGit(git.readWorktreeInstance(entry.path)));
    if (!instance.ok || scope.instance === '' || instance.value !== scope.instance) {
      return undefined;
    }
    return (await ctx.use(scope.standing(mark.value))) === 'ended' ? mark.value : undefined;
  });
}

export function ownedIdle(
  git: GitPort,
  scope: LeftoverScope,
  entry: WorktreeEntry,
): Op<string | undefined> {
  return op('owned-idle-worktree')(async (ctx) => {
    const mark = await ctx.use(ownedEnded(git, scope, entry));
    if (mark === undefined) return undefined;
    const busy = await ctx.use(attemptGit(git.processesIn(entry.path)));
    if (!busy.ok || busy.value.some((each) => !isBuildDaemon(each.command, entry.path))) {
      return undefined;
    }
    return mark;
  });
}

export function inspectedCandidate(
  git: GitPort,
  input: {
    readonly entry: WorktreeEntry;
    readonly branch: string;
    readonly remote: boolean;
    readonly mark: string;
    readonly kept?: Pruned[];
  },
): Op<Candidate | undefined> {
  return op('leftover-inspected-candidate')(async (ctx) => {
    const { entry, mark } = input;
    const work = await ctx.use(inspectWork(git, { path: entry.path, ...input }));
    if (work.kind === 'unknown') {
      if (work.detail.startsWith(WORKTREE_CONFIG_WORD)) {
        input.kept?.push({ path: entry.path, name: nameOf(entry.path), why: work.detail });
      }
      return undefined;
    }
    return {
      entry,
      branch: input.branch,
      remote: input.remote,
      name: nameOf(entry.path),
      mark,
      work,
    };
  });
}

function candidateOf(
  git: GitPort,
  scope: LeftoverScope,
  input: {
    readonly entry: WorktreeEntry;
    readonly branch: string;
    readonly remote: boolean;
    readonly kept?: Pruned[];
  },
): Op<Candidate | undefined> {
  return op('leftover-candidate')(async (ctx) => {
    const mark = await ctx.use(ownedIdle(git, scope, input.entry));
    if (mark === undefined) return undefined;
    return ctx.use(inspectedCandidate(git, { ...input, mark }));
  });
}

function removeIfStillEmpty(
  git: GitPort,
  scope: LeftoverScope,
  found: Candidate,
): Op<true | string | undefined, GitError> {
  return op<{ errors: GitError }>('remove-if-still-empty')(async (ctx) => {
    const busy = await ctx.use(operationReason(git, found.entry.path));
    if (busy !== undefined) return busy;
    const again = await ctx.use(
      candidateOf(git, scope, {
        entry: found.entry,
        branch: found.branch,
        remote: found.remote,
      }),
    );
    if (again === undefined || holdsWork(again.work)) return undefined;
    const nested = await ctx.use(nestedGitReason(git, found.entry.path));
    if (nested !== undefined) return nested;
    const hidden = await ctx.use(hiddenReason(git, found.entry.path));
    if (hidden !== undefined) return hidden;
    await ctx.use(git.removeWorktree(found.entry.path, false));
    return true;
  });
}

export function removeEmpty(
  git: GitPort,
  scope: LeftoverScope,
  found: Candidate,
  kept?: Pruned[],
): Op<Pruned | undefined> {
  return op('remove-empty-leftover')(async (ctx) => {
    const { path } = found.entry;
    const removed = await ctx.use(
      attemptGit(scope.lock.run(removeIfStillEmpty(git, scope, found))),
    );
    if (!removed.ok || removed.value === undefined) return undefined;
    if (removed.value === true) return { path, name: found.name, why: NO_WORK };
    kept?.push({ path, name: found.name, why: removed.value });
    return undefined;
  });
}

function newestOf(found: readonly Candidate[]): Candidate | undefined {
  let best: Candidate | undefined;
  for (const each of found) {
    if (best === undefined || (startedAtOf(each.mark) ?? 0) > (startedAtOf(best.mark) ?? 0)) {
      best = each;
    }
  }
  return best;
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
      : newestOf(found.filter((each) => holdsWork(each.work)));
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

function pruneOne(
  git: GitPort,
  scope: LeftoverScope,
  entry: WorktreeEntry,
  kept?: Pruned[],
): Op<Pruned | undefined> {
  return op('prune-one-leftover')(async (ctx) => {
    const mark = await ctx.use(ownedIdle(git, scope, entry));
    if (mark === undefined) return undefined;
    const busy = await ctx.use(operationReason(git, entry.path));
    if (busy !== undefined) {
      kept?.push({ path: entry.path, name: nameOf(entry.path), why: busy });
      return undefined;
    }
    const branch = `issue-${issueOfName(nameOf(entry.path)) ?? ''}`;
    const remote = await ctx.use(remoteHas(git, scope, branch));
    if (remote === undefined) return undefined;
    const candidate = await ctx.use(
      inspectedCandidate(git, {
        entry,
        branch,
        remote,
        mark,
        ...(kept === undefined ? {} : { kept }),
      }),
    );
    if (candidate === undefined || holdsWork(candidate.work)) return undefined;
    return ctx.use(removeEmpty(git, scope, candidate, kept));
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
      const gone = await ctx.use(pruneOne(git, scope, entry, input.kept));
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
