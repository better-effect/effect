import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import { toolFault } from './gate-fault.ts';
import { failed, followUp } from './gate-run.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';

const SHORT = 7;
const NAMES_LIMIT = 30;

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

export function hasCommits(g: Gate): Op<Step> {
  return op('gate-has-commits')(async (ctx) => {
    const { git } = g.d;
    const head = await ctx.use(attempt(git.head(g.i.worktree)));
    const remote = await ctx.use(attempt(git.remoteHead(branchOf(g))));
    if (head.kind === 'failed' || remote.kind === 'failed') {
      return failed('git: the commits of the branch cannot be read');
    }
    const count = await ctx.use(
      attempt(git.countCommits(g.i.mainClone, `origin/main..${head.value}`)),
    );
    if (count.kind === 'failed') return failed('git: the commits of the branch cannot be read');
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

export function remoteMoved(g: Gate): Op<Step> {
  return op('gate-remote-moved')(async (ctx) => {
    const { git } = g.d;
    const branch = branchOf(g);
    const remote = await ctx.use(attempt(git.remoteHead(branch)));
    if (remote.kind === 'failed') return failed(`git: ${remote.error.message}`);
    if (remote.value === undefined) return { kind: 'ok' };
    const fetched = await ctx.use(attempt(git.fetch()));
    if (fetched.kind === 'failed') return failed(`git fetch: ${fetched.error.message}`);
    const head = await ctx.use(attempt(git.head(g.i.worktree)));
    if (head.kind === 'failed') return failed(`git: ${head.error.message}`);
    const theirs = `origin/${branch}`;
    const ahead = await ctx.use(
      attempt(git.countCommits(g.i.mainClone, `${head.value}..${theirs}`)),
    );
    if (ahead.kind === 'failed') return toolFault('remote-moved', ahead.error.message);
    if (ahead.value === 0) return { kind: 'ok' };
    const foreign = await ctx.use(
      attempt(
        git.listCommits(g.i.mainClone, {
          include: theirs,
          exclude: [head.value, 'origin/main'],
          noMerges: true,
        }),
      ),
    );
    const merge = await ctx.use(attempt(git.mergeCheck(head.value, theirs)));
    if (foreign.kind === 'failed') return toolFault('remote-moved', foreign.error.message);
    if (merge.kind === 'failed') return toolFault('remote-moved', merge.error.message);
    const moved = movedText({
      branch,
      ahead: ahead.value,
      head: head.value,
      foreign: foreign.value,
    });
    const how =
      merge.value.kind === 'clean'
        ? `Run git -C ${g.i.worktree} merge --no-edit ${theirs}, then write the result again.`
        : `The merge conflicts in: ${namesOf(merge.value.files)}. Merge it in your worktree and resolve each file.`;
    return followUp('remote-moved', `${moved} ${how}`);
  });
}

export function mainMerge(g: Gate): Op<Step> {
  return op('gate-main-merge')(async (ctx) => {
    const fetched = await ctx.use(attempt(g.d.git.fetch()));
    if (fetched.kind === 'failed') {
      return toolFault('main-merge', `git fetch: ${fetched.error.message}`);
    }
    const head = await ctx.use(attempt(g.d.git.head(g.i.worktree)));
    if (head.kind === 'failed') return failed(`git: ${head.error.message}`);
    const merge = await ctx.use(attempt(g.d.git.mergeCheck(head.value, 'origin/main')));
    if (merge.kind === 'failed') return toolFault('main-merge', merge.error.message);
    if (merge.value.kind === 'clean') return { kind: 'ok' };
    return followUp(
      'main-merge',
      `Your branch conflicts with main in: ${namesOf(merge.value.files)}. Merge origin/main into your worktree (git -C ${g.i.worktree} merge --no-edit origin/main), resolve each file, run the tests of the files, then write the result again.`,
    );
  });
}

function compiled(patterns: readonly string[]): readonly RegExp[] | undefined {
  const found: RegExp[] = [];
  for (const source of patterns) {
    const made = settleSync(() => new RegExp(source, 'u'));
    if (made.kind !== 'ok') return undefined;
    found.push(made.value);
  }
  return found;
}

function linesOf(text: string): readonly string[] {
  return text.split(/\r?\n/u).filter((line) => line.trim() !== '');
}

export function frozenPaths(g: Gate): Op<Step> {
  return op('gate-frozen-paths')(async (ctx) => {
    const { frozenSha } = g.i;
    if (frozenSha === undefined) return { kind: 'ok' };
    const patterns = compiled(g.i.commands.frozenPaths);
    if (patterns === undefined)
      return toolFault('frozen-paths', 'a frozen path pattern is no regular expression');
    const head = await ctx.use(attempt(g.d.git.head(g.i.worktree)));
    if (head.kind === 'failed') return failed(`git: ${head.error.message}`);
    const since = await ctx.use(attempt(g.d.git.changedFiles(frozenSha, head.value, [])));
    const branch = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    if (since.kind === 'failed') return toolFault('frozen-paths', since.error.message);
    if (branch.kind === 'failed') return toolFault('frozen-paths', branch.error.message);
    const own = new Set(linesOf(branch.value));
    const touched = since.value.filter(
      (file) => own.has(file) && patterns.some((pattern) => pattern.test(file)),
    );
    if (touched.length === 0) return { kind: 'ok' };
    return followUp(
      'frozen-paths',
      `GREEN changed frozen paths since the RED commit ${short(frozenSha)}: ${namesOf(touched)}. Undo each change. When a test is wrong, dispute it (ai-sdlc/responsibilities/green/dispute-a-frozen-test.md) and do not edit it.`,
    );
  });
}
