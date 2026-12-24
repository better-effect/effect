import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import { toolFault } from './gate-fault.ts';
import { retriedRemote, unreachable } from './gate-remote-retry.ts';
import type { Remote } from './gate-remote-retry.ts';
import { failed, followUp } from './gate-run.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';

const SHORT = 7;
const NAMES_LIMIT = 30;
const MAIN_BRANCH = 'main';
const MAIN_REF = 'origin/main';
const WHY_LIMIT = 200;
const NO_GIT = 'You run no git command.';

function fetchMain(g: Gate): Op<Remote<void>> {
  return op('gate-fetch-main')(async (ctx) => {
    if (g.facts?.mainFetched === true) return { kind: 'ok', value: undefined };
    const fetched = await ctx.use(retriedRemote(g.d, () => g.d.git.fetch(MAIN_BRANCH)));
    if (fetched.kind === 'ok' && g.facts !== undefined) g.facts.mainFetched = true;
    return fetched;
  });
}

export function branchOf(g: Gate): string {
  return g.i.branch ?? g.i.pull?.branch ?? `issue-${String(g.i.issue)}`;
}

export function namesOf(names: readonly string[]): string {
  return names.length <= NAMES_LIMIT
    ? names.join(', ')
    : `${names.slice(0, NAMES_LIMIT).join(', ')} and ${String(names.length - NAMES_LIMIT)} more`;
}

function short(sha: string): string {
  return sha.slice(0, SHORT);
}

const COMMITS_UNREAD = 'git: the commits of the branch cannot be read';

export function hasCommits(g: Gate): Op<Step> {
  return op('gate-has-commits')(async (ctx) => {
    const { git } = g.d;
    const head = await ctx.use(attempt(git.head(g.i.worktree)));
    const remote = await ctx.use(retriedRemote(g.d, () => git.remoteHead(branchOf(g))));
    if (remote.kind === 'failed' && remote.transient) {
      return unreachable('has-commits', `git ls-remote: ${remote.error.message}`);
    }
    if (head.kind === 'failed') return failed(`${COMMITS_UNREAD}: ${head.error.message}`);
    if (remote.kind === 'failed') return failed(`${COMMITS_UNREAD}: ${remote.error.message}`);
    const count = await ctx.use(
      attempt(git.countCommits(g.i.mainClone, `origin/main..${head.value}`)),
    );
    if (count.kind === 'failed') return failed(`${COMMITS_UNREAD}: ${count.error.message}`);
    const behind = remote.value !== undefined && remote.value !== head.value;
    return count.value > 0 || behind ? { kind: 'ok' } : { kind: 'nothing-to-push' };
  });
}

function movedText(input: {
  readonly branch: string;
  readonly ahead: number;
  readonly head: string;
  readonly foreign: readonly string[];
}): string {
  const { branch, ahead, head, foreign } = input;
  const own = `The branch ${branch} moved on the remote by ${String(ahead)} ${ahead === 1 ? 'commit' : 'commits'} since your head ${short(head)}.`;
  return foreign.length === 0
    ? own
    : `${own} ${String(foreign.length)} of them are commits of other people: ${namesOf(foreign.map(short))}. Keep their work.`;
}

interface MergeAsk {
  readonly theirs: string;
  readonly head: string;
  readonly files: readonly string[] | undefined;
}

const MERGE_ROUNDS = 2;

type MergeHow =
  | { readonly kind: 'said'; readonly text: string }
  | { readonly kind: 'fault'; readonly why: string };

function roundsFor(g: Gate): boolean {
  return g.i.roundsLeft === undefined || g.i.roundsLeft >= MERGE_ROUNDS;
}

function mergeHow(g: Gate, ask: MergeAsk): Op<MergeHow> {
  return op('gate-director-merge')(async (ctx): Promise<MergeHow> => {
    const { theirs, head, files } = ask;
    const named = files === undefined ? '' : `The merge conflicts in: ${namesOf(files)}. `;
    if (!roundsFor(g)) {
      return {
        kind: 'said',
        text: `${named}The agent-director did not start the merge of ${theirs}, because this run has no round left for it. ${NO_GIT} The agent-director merges ${theirs} at the start of the next run of this item.`,
      };
    }
    const started = await ctx.use(attempt(g.d.git.merge(g.i.worktree, theirs, 'no-commit-no-ff')));
    if (started.kind === 'failed') {
      const why = started.error.message.slice(0, WHY_LIMIT);
      return { kind: 'fault', why: `git merge of ${theirs} could not start: ${why}` };
    }
    const again = `Write the result again with \`change\`, the base ${head} and no \`patch\`: the agent-director then concludes the merge commit.`;
    return {
      kind: 'said',
      text:
        files === undefined
          ? `The agent-director merged ${theirs} into your worktree and did not commit it. ${NO_GIT} ${again}`
          : `${named}The agent-director started the merge of ${theirs} in your worktree and left each conflict as markers in these files. ${NO_GIT} Resolve each file by editing it, and remove every marker line. ${again}`,
    };
  });
}

function trackingFault(g: Gate, branch: string, remote: string): Op<Step | undefined> {
  return op('gate-remote-tracking')(async (ctx) => {
    const theirs = `origin/${branch}`;
    const tracked = await ctx.use(attempt(g.d.git.revParse(theirs)));
    if (tracked.kind === 'failed') return toolFault('remote-moved', tracked.error.message);
    if (tracked.value === remote) return undefined;
    const latest = await ctx.use(attempt(g.d.git.remoteHead(branch)));
    if (latest.kind === 'ok' && latest.value === tracked.value) return undefined;
    const seen = tracked.value === undefined ? 'missing' : short(tracked.value);
    const why = `the tracking ref ${theirs} is ${seen} after the fetch, the remote head is ${short(remote)}; the fetch refspec of the main clone may be narrow`;
    return toolFault('remote-moved', why);
  });
}

function movedFollowUp(g: Gate, branch: string, head: string, ahead: number): Op<Step> {
  return op('gate-remote-moved-follow-up')(async (ctx) => {
    const theirs = `origin/${branch}`;
    await ctx.use(fetchMain(g));
    const foreign = await ctx.use(
      attempt(
        g.d.git.listCommits(g.i.mainClone, {
          include: theirs,
          exclude: [head, 'origin/main'],
          noMerges: true,
        }),
      ),
    );
    const merge = await ctx.use(attempt(g.d.git.mergeCheck(head, theirs)));
    if (foreign.kind === 'failed') return toolFault('remote-moved', foreign.error.message);
    if (merge.kind === 'failed') return toolFault('remote-moved', merge.error.message);
    const moved = movedText({ branch, ahead, head, foreign: foreign.value });
    const files = merge.value.kind === 'clean' ? undefined : merge.value.files;
    const how = await ctx.use(mergeHow(g, { theirs, head, files }));
    if (how.kind === 'fault') return toolFault('remote-moved', how.why);
    return followUp('remote-moved', `${moved} ${how.text}`);
  });
}

export function remoteMoved(g: Gate): Op<Step> {
  return op('gate-remote-moved')(async (ctx) => {
    const { git } = g.d;
    const branch = branchOf(g);
    const remote = await ctx.use(retriedRemote(g.d, () => git.remoteHead(branch, 'fresh')));
    if (remote.kind === 'failed') {
      return remote.transient
        ? unreachable('remote-moved', `git ls-remote: ${remote.error.message}`)
        : failed(`git: ${remote.error.message}`);
    }
    if (remote.value === undefined) return { kind: 'ok' };
    const fetched = await ctx.use(retriedRemote(g.d, () => git.fetch(branch)));
    if (fetched.kind === 'failed') {
      return fetched.transient
        ? unreachable('remote-moved', `git fetch: ${fetched.error.message}`)
        : failed(`git fetch: ${fetched.error.message}`);
    }
    const fault = await ctx.use(trackingFault(g, branch, remote.value));
    if (fault !== undefined) return fault;
    const head = await ctx.use(attempt(git.head(g.i.worktree)));
    if (head.kind === 'failed') return failed(`git: ${head.error.message}`);
    const ahead = await ctx.use(
      attempt(git.countCommits(g.i.mainClone, `${head.value}..origin/${branch}`)),
    );
    if (ahead.kind === 'failed') return toolFault('remote-moved', ahead.error.message);
    if (ahead.value === 0) return { kind: 'ok' };
    return ctx.use(movedFollowUp(g, branch, head.value, ahead.value));
  });
}

export function mainMerge(g: Gate): Op<Step> {
  return op('gate-main-merge')(async (ctx) => {
    const fetched = await ctx.use(fetchMain(g));
    if (fetched.kind === 'failed') {
      const why = `git fetch: ${fetched.error.message}`;
      return fetched.transient ? unreachable('main-merge', why) : toolFault('main-merge', why);
    }
    const head = await ctx.use(attempt(g.d.git.head(g.i.worktree)));
    if (head.kind === 'failed') return failed(`git: ${head.error.message}`);
    const merge = await ctx.use(attempt(g.d.git.mergeCheck(head.value, MAIN_REF)));
    if (merge.kind === 'failed') return toolFault('main-merge', merge.error.message);
    if (merge.value.kind === 'clean') return { kind: 'ok' };
    const how = await ctx.use(
      mergeHow(g, { theirs: MAIN_REF, head: head.value, files: merge.value.files }),
    );
    if (how.kind === 'fault') return toolFault('main-merge', how.why);
    return followUp('main-merge', `Your branch conflicts with main. ${how.text}`);
  });
}
