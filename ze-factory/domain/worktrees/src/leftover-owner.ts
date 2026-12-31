import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, startedAtOf } from '@better-effect/zf-model';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import { isBuildDaemon } from './daemon.ts';
import type { MergedRule } from './merged-proof.ts';
import type { StandingOf } from './standing.ts';
import { noteTidy } from './tidy-note.ts';
import type { TidyNoter, TidyOutcome } from './tidy-note.ts';

export interface OwnerScope {
  readonly owner: string;
  readonly instance: string;
  readonly standing: StandingOf;
  readonly note?: TidyNoter;
  readonly merged?: MergedRule;
}

export type WorkedFolders = (path: string) => boolean;

type Verdict = { readonly mark: string } | { readonly outcome: TidyOutcome; readonly why: string };

export function isOwnedMark(owner: string, mark: string | undefined): boolean {
  return (
    owner !== '' && mark !== undefined && mark.startsWith(owner) && startedAtOf(mark) !== undefined
  );
}

function notOwned(why: string): Verdict {
  return { outcome: 'kept-not-owned', why };
}

function instanceVerdict(
  scope: Pick<OwnerScope, 'instance'>,
  found: string | undefined,
  mark: string,
): Verdict {
  if (scope.instance !== '' && found === scope.instance) return { mark };
  return notOwned(
    found === undefined
      ? 'its mark is in the old form with no instance id'
      : 'its mark names another runner instance',
  );
}

function markReason(owner: string, mark: string | undefined): string | undefined {
  if (mark === undefined) return 'it has no run mark';
  return isOwnedMark(owner, mark)
    ? undefined
    : 'its mark names another login or machine, or is no run id';
}

export function foreignReason(
  scope: Pick<OwnerScope, 'owner' | 'instance'>,
  text: string | undefined,
): string | undefined {
  const [mark, instance] = (text ?? '').split('\n').map((line) => {
    const word = line.trim();
    return word === '' ? undefined : word;
  });
  const why = markReason(scope.owner, mark);
  if (why !== undefined || mark === undefined) return why;
  const verdict = instanceVerdict(scope, instance, mark);
  return 'why' in verdict ? verdict.why : undefined;
}

function verdictOf(git: GitPort, scope: OwnerScope, entry: WorktreeEntry): Op<Verdict> {
  return op('owned-ended-verdict')(async (ctx) => {
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(entry.path)));
    if (!mark.ok) return { outcome: 'kept-unread', why: mark.detail };
    const why = markReason(scope.owner, mark.value);
    if (why !== undefined || mark.value === undefined) return notOwned(why ?? '');
    const instance = await ctx.use(attemptGit(git.readWorktreeInstance(entry.path)));
    if (!instance.ok) return { outcome: 'kept-unread', why: instance.detail };
    const owned = instanceVerdict(scope, instance.value, mark.value);
    if (!('mark' in owned)) return owned;
    const standing = await ctx.use(scope.standing(mark.value));
    if (standing === 'ended') return owned;
    return standing === 'live'
      ? { outcome: 'kept-in-use', why: 'its run holds a slot' }
      : notOwned('its run is not known to have ended');
  });
}

function idleVerdict(git: GitPort, entry: WorktreeEntry, mark: string): Op<Verdict> {
  return op('owned-idle-verdict')(async (ctx) => {
    const busy = await ctx.use(attemptGit(git.processesIn(entry.path)));
    if (!busy.ok) return { outcome: 'kept-unread', why: busy.detail };
    return busy.value.some((each) => !isBuildDaemon(each.command, entry.path))
      ? { outcome: 'kept-in-use', why: 'a process works in it' }
      : { mark };
  });
}

function marked(scope: OwnerScope, entry: WorktreeEntry, verdict: Verdict): string | undefined {
  if ('mark' in verdict) return verdict.mark;
  noteTidy(scope, { path: entry.path, outcome: verdict.outcome, why: verdict.why });
  return undefined;
}

export function ownedEnded(
  git: GitPort,
  scope: OwnerScope,
  entry: WorktreeEntry,
): Op<string | undefined> {
  return op('owned-ended-worktree')(async (ctx) =>
    marked(scope, entry, await ctx.use(verdictOf(git, scope, entry))),
  );
}

export function idleOf(
  git: GitPort,
  scope: OwnerScope,
  entry: WorktreeEntry,
  mark: string,
  worked?: WorkedFolders,
): Op<string | undefined> {
  return op('idle-worktree')(async (ctx) =>
    worked?.(entry.path) === false
      ? mark
      : marked(scope, entry, await ctx.use(idleVerdict(git, entry, mark))),
  );
}

export function ownedIdle(
  git: GitPort,
  scope: OwnerScope,
  entry: WorktreeEntry,
): Op<string | undefined> {
  return op('owned-idle-worktree')(async (ctx) => {
    const mark = await ctx.use(ownedEnded(git, scope, entry));
    return mark === undefined ? undefined : ctx.use(idleOf(git, scope, entry, mark));
  });
}
