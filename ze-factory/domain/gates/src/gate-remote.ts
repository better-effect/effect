import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import { afterMain } from './gate-after-main.ts';
import { toolFault } from './gate-fault.ts';
import { retriedRemote, unreachable } from './gate-remote-retry.ts';
import type { Remote } from './gate-remote-retry.ts';
import { failed, followUp } from './gate-run.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';
import { pathMatcherOf } from './path-patterns.ts';

const SHORT = 7;
const NAMES_LIMIT = 30;
const MAIN_BRANCH = 'main';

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

const SCRATCH_TEXT =
  'ask for a `scratch-worktree` with the base `origin/main` and read the file there.';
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
    const how =
      merge.value.kind === 'clean'
        ? `The merge has no conflict, and the agent-director makes it before the next run of this item.`
        : `The merge conflicts in: ${namesOf(merge.value.files)}. The next run of this item starts at the remote branch, and your commits stay in ${g.i.worktree}.`;
    return followUp('remote-moved', `${moved} ${how}`);
  });
}

export function remoteMoved(g: Gate): Op<Step> {
  return op('gate-remote-moved')(async (ctx) => {
    const { git } = g.d;
    const branch = branchOf(g);
    const remote = await ctx.use(retriedRemote(g.d, () => git.remoteHead(branch)));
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

function mainText(g: Gate, files: readonly string[]): Op<string> {
  return op('gate-main-text')(async (ctx) => {
    const { mainSides } = g.d;
    const main = await ctx.use(attempt(g.d.git.revParse('origin/main')));
    const at = main.kind === 'ok' && main.value !== undefined ? ` at \`${main.value}\`` : '';
    const wrote = mainSides === undefined ? undefined : await ctx.use(attempt(mainSides(files)));
    return wrote?.kind === 'ok'
      ? `Read \`inputs/main-conflicts.md\` of your run again. The agent-director wrote it and the copies in \`inputs/main-side\` new now, with the text of main${at}. Do not use text of main that you read before. For a file with no copy there, ${SCRATCH_TEXT}`
      : `The copies of main in your run can be old: do not use them. For the text of main${at}, ${SCRATCH_TEXT}`;
  });
}

interface ConflictText {
  readonly files: string;
  readonly last: string;
}

const RED_LAST =
  'Add your cases again on the text of main, and measure each pinned value again. GREEN may not edit these files after the review, so the review cannot pass them.';
const DISPUTE_NOW =
  'Send the dispute without the effect `push`: the comment `dispute` and the swap `green-dispute`. The runner then skips this gate, and RED takes the text of main. Do not end with `blocked`, and ask no question.';

function greenLast(frozen: readonly string[]): string {
  return frozen.length === 0
    ? 'A frozen test: change nothing in it and dispute it.'
    : `These files are frozen: ${namesOf(frozen)}. Change nothing in them and dispute them. ${DISPUTE_NOW}`;
}

function conflictOf(g: Gate, files: readonly string[]): ConflictText | undefined {
  const own = files.filter(pathMatcherOf(g.i.commands.frozenPaths));
  if (g.i.state === 'green') return { files: namesOf(files), last: greenLast(own) };
  if (own.length === 0) return undefined;
  const rest = files.filter((file) => !own.includes(file));
  const also = rest.length === 0 ? '' : `, and also in: ${namesOf(rest)}`;
  return { files: `${namesOf(own)}${also}`, last: RED_LAST };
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
    const merge = await ctx.use(attempt(g.d.git.mergeCheck(head.value, 'origin/main')));
    if (merge.kind === 'failed') return toolFault('main-merge', merge.error.message);
    if (merge.value.kind === 'clean') return ctx.use(afterMain(g));
    const found = conflictOf(g, merge.value.files);
    if (found === undefined) {
      const left = `${namesOf(merge.value.files)}; GREEN clears it`;
      return { kind: 'ok', notes: [`main-merge: the branch conflicts with main in ${left}`] };
    }
    const text = await ctx.use(mainText(g, merge.value.files));
    return followUp(
      'main-merge',
      `Your branch conflicts with main in: ${found.files}. You may not merge. Clear the conflict with your file tools: write the text of main into each file, then add your change again, but not on a line that main changed and not next to one. ${text} ${found.last} Then send the files as \`change\`.`,
    );
  });
}
