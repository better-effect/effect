import { timeout } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, messageOf, wipBranchOf } from '@better-effect/zf-model';
import type { GitError, RunRecord } from '@better-effect/zf-model';
import type { FinishDeps } from './finish-types.ts';
import { keptText } from './public-text.ts';

export const WIP_LIMIT_MS = 120_000;
export const WIP_HURRY_MS = 10_000;
const MOVED_TRIES = 4;
const MOVED_WORD = 'remote-moved';
const LANDED_WORD = 'push-tracking-failed';
const WHY_MAX = 300;
const WHY_READ_MAX = 200_000;
const UNMASKED_WHY = 'the reason could not be masked';
const SPENT_WHY = 'the time limit of the wip pushes is used up';
const BASE_REF = 'origin/main';

export type WipDeps = Pick<
  FinishDeps,
  'git' | 'mainClone' | 'env' | 'clock' | 'log' | 'wip' | 'stopped'
>;

export interface WipRun {
  readonly slot: string;
  readonly runId: string;
}

export type WipDone<A> =
  | { readonly kind: 'done'; readonly value: A }
  | { readonly kind: 'failed'; readonly why: string };

function failedOf(d: WipDeps, run: WipRun, text: string): Op<WipDone<never>> {
  return op('wip-failed-of')(async (ctx) => {
    const known = (await ctx.use(keptText(d, text, WHY_READ_MAX))) ?? UNMASKED_WHY;
    const why = known.replaceAll(/\s+/gu, ' ').slice(0, WHY_MAX);
    const { slot, runId } = run;
    d.log.event({ slot, runId, event: 'wip-push-failed', detail: { runId, why } });
    return { kind: 'failed', why };
  });
}

export function bounded<A>(d: WipDeps, run: WipRun, work: Op<A, GitError>): Op<WipDone<A>> {
  return op('wip-bounded')(async (ctx) => {
    const spent = d.wip?.spent.get(run.runId) ?? 0;
    const left = (d.stopped(run.slot) ? WIP_HURRY_MS : WIP_LIMIT_MS) - spent;
    if (left <= 0) return ctx.use(failedOf(d, run, SPENT_WHY));
    const startedAt = d.clock.now();
    const done = await ctx.use(settle(timeout(work, left)));
    d.wip?.spent.set(run.runId, spent + d.clock.now() - startedAt);
    if (done.kind === 'ok') return { kind: 'done', value: done.value };
    if (done.kind === 'aborted') return panic(causeOf(done));
    return ctx.use(failedOf(d, run, messageOf(done)));
  });
}

function tipOf(d: WipDeps, branch: string): Op<string | undefined, GitError> {
  return op<{ errors: GitError }>('wip-tip')(async (ctx) => {
    const tip = await ctx.use(d.git.remoteHead(branch));
    if (tip !== undefined) await ctx.use(d.git.fetch(branch));
    return tip;
  });
}

export function appended(
  d: WipDeps,
  issue: number,
  next: (tip: string | undefined) => Op<string, GitError>,
): Op<string, GitError> {
  const branch = wipBranchOf(issue);
  return op<{ errors: GitError }>('wip-append')(async (ctx) => {
    for (let tries = 1; ; tries += 1) {
      const tip = await ctx.use(tipOf(d, branch));
      const sha = await ctx.use(next(tip));
      if (sha === tip) return sha;
      const pushed = await ctx.use(attempt(d.git.pushSha({ sha, branch })));
      if (pushed.kind === 'ok' || pushed.error.message === LANDED_WORD) return sha;
      if (pushed.error.message !== MOVED_WORD || tries >= MOVED_TRIES) {
        return ctx.fail(pushed.error);
      }
    }
  });
}

function within(d: WipDeps, inner: string, outer: string): Op<boolean, GitError> {
  return op<{ errors: GitError }>('wip-within')(async (ctx) => {
    const range = { include: inner, exclude: [outer], noMerges: false };
    return (await ctx.use(d.git.listCommits(d.mainClone, range))).length === 0;
  });
}

function joined(
  d: WipDeps,
  run: RunRecord,
  head: string,
): (tip: string | undefined) => Op<string, GitError> {
  return (tip) =>
    op<{ errors: GitError }>('wip-join')(async (ctx) => {
      if (tip === undefined || (await ctx.use(within(d, tip, head)))) return head;
      if (await ctx.use(within(d, head, tip))) return tip;
      return ctx.use(
        d.git.keptCommit({
          tree: head,
          parents: [tip, head],
          files: [],
          message: `chore(wip): join the work of run ${run.runId}`,
        }),
      );
    });
}

function isNew(d: WipDeps, run: RunRecord, head: string): Op<boolean, GitError> {
  return op<{ errors: GitError }>('wip-is-new')(async (ctx) => {
    const target = run.targetBranch ?? run.worktree?.branch ?? `issue-${String(run.issue)}`;
    const known: string[] = [];
    for (const ref of [BASE_REF, `origin/${target}`, `origin/${wipBranchOf(run.issue)}`]) {
      const sha = await ctx.use(d.git.revParse(ref));
      if (sha !== undefined) known.push(sha);
    }
    const range = { include: head, exclude: known, noMerges: false };
    return (await ctx.use(d.git.listCommits(d.mainClone, range))).length > 0;
  });
}

function pushedHead(d: WipDeps, run: RunRecord, cwd: string): Op<string | undefined, GitError> {
  return op<{ errors: GitError }>('wip-pushed-head')(async (ctx) => {
    const head = await ctx.use(d.git.head(cwd));
    if (!(await ctx.use(isNew(d, run, head)))) return undefined;
    return ctx.use(appended(d, run.issue, joined(d, run, head)));
  });
}

export function pushWork(d: WipDeps, slot: string, run: RunRecord): Op<void> {
  return op('wip-push-work')(async (ctx) => {
    const { wip } = d;
    const cwd = run.worktree?.path;
    if (wip === undefined || run.state === 'job') return;
    if (cwd === undefined || run.finish.worktreeRemoved) return;
    const at = { slot, runId: run.runId };
    const done = await ctx.use(bounded(d, at, pushedHead(d, run, cwd)));
    if (done.kind === 'failed') {
      wip.faults.set(run.runId, done.why);
      return;
    }
    wip.faults.delete(run.runId);
    if (done.value === undefined) return;
    d.log.event({
      ...at,
      event: 'wip-pushed',
      detail: { runId: run.runId, branch: wipBranchOf(run.issue), sha: done.value },
    });
  });
}
