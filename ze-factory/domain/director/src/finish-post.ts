import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, isUnsent, withBudget } from '@better-effect/zf-model';
import type { StateError, Usage } from '@better-effect/zf-model';
import { freshComments } from '@better-effect/zf-ports';
import { parseMarker } from '@better-effect/zf-process-rules';
import { patchRun } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { runOutcomeOf, traceRecordOf } from './finish-record.ts';
import { traceBody } from './finish-trace.ts';
import type { CloseInput, FinishDeps } from './finish-types.ts';
import { afterPosted, usageOfEnding } from './finish-usage.ts';
import type { LateTrace, PostedTrace } from './finish-usage.ts';
import { endCommit, traceComment } from './wip-end.ts';
import type { WorktreeEnd } from './finish-worktree.ts';

export const TRACE_UNPOSTED_FILE = 'trace-unposted.md';

export function traceTextOf(
  c: CloseInput,
  held: Held,
  input: {
    readonly check: string;
    readonly ends: readonly WorktreeEnd[];
    readonly endedAt: number;
  },
): (usage: Usage) => string {
  const { d, ending } = c;
  const lines = traceRecordOf(held, ending, input.endedAt);
  const kept = input.ends.flatMap((end) =>
    end.kind === 'kept' ? [`worktree kept: ${end.path} (${end.why})`] : [],
  );
  return (usage) =>
    traceBody({
      agentId: held.slot.agentId,
      model: held.slot.model,
      runId: held.run.runId,
      outcome: runOutcomeOf(ending.outcome),
      offPath: ending.offPath,
      usage,
      record: lines.record,
      steps: lines.steps,
      read: ending.read,
      selfCheck: input.check,
      cause: ending.cause,
      summary: ending.summary,
      kept: [...kept, ...ending.extra],
      route: ending.routeLine,
      retry: ending.retry,
      stop: ending.stop,
      processFolder: d.processFolder,
    });
}

export type PostDeps = Pick<
  FinishDeps,
  | 'tracker'
  | 'budgets'
  | 'wait'
  | 'files'
  | 'log'
  | 'clock'
  | 'later'
  | 'usageUnknown'
  | 'unmarkedEnds'
  | 'stopping'
  | 'usageOf'
  | 'pricesChecked'
  | 'git'
  | 'mainClone'
  | 'env'
  | 'wip'
  | 'stopped'
>;

export type Presence = 'present' | 'absent' | 'unsent' | 'unreadable';

export interface TraceOf {
  readonly issue: number;
  readonly runId: string;
}

export function presenceOf(d: PostDeps, of: TraceOf, budgeted: boolean): Op<Presence> {
  return op('finish-has-trace')(async (ctx) => {
    const read = () => freshComments(d.tracker, of.issue);
    const comments = await ctx.use(
      attempt(budgeted ? withBudget(read, { budgets: d.budgets, wait: d.wait }) : read()),
    );
    if (comments.kind === 'failed') return isUnsent(comments.error) ? 'unsent' : 'unreadable';
    const found = comments.value.some((comment) => {
      const marker = parseMarker(comment);
      return marker?.kind === 'trace' && marker.run === of.runId;
    });
    return found ? 'present' : 'absent';
  });
}

export function keepUnposted(
  d: PostDeps,
  at: { readonly slot: string; readonly runId: string; readonly runDir: string },
  why: string,
  text: string,
): Op<void> {
  return op('finish-trace-unposted')(async (ctx) => {
    await ctx.use(attempt(d.files.write(at.runDir, TRACE_UNPOSTED_FILE, text)));
    d.log.event({
      slot: at.slot,
      runId: at.runId,
      event: 'trace-unposted',
      detail: { runId: at.runId, why },
    });
  });
}

export function tracePostedEvent(d: PostDeps, slot: string, runID: string): void {
  d.log.event({ slot, runId: runID, event: 'trace-posted', detail: { runId: runID } });
}

export interface PostInput {
  readonly slot: string;
  readonly held: Held;
  readonly made: boolean;
  readonly noWrite: boolean;
  readonly endedAt: number;
  readonly body: LateTrace['rebuild'];
  readonly usage: Usage;
}

export type Posted = 'posted' | 'present' | 'kept' | 'owed';

function postedOf(d: PostDeps, p: PostInput, commentID: number): PostedTrace {
  return {
    slot: p.slot,
    runId: p.held.run.runId,
    commentId: commentID,
    endedAt: p.endedAt,
    usage: p.usage,
    read: () => usageOfEnding(d, p.held, { made: p.made, endedAt: p.endedAt }),
    rebuild: p.body,
  };
}

export function postBody(d: PostDeps, p: PostInput): Op<Posted> {
  return op('finish-post-body')(async (ctx) => {
    const { held } = p;
    const of = { issue: held.run.issue, runId: held.run.runId };
    const presence = await ctx.use(presenceOf(d, of, !p.noWrite));
    if (presence === 'present') return 'present';
    const at = { slot: p.slot, runId: held.run.runId, runDir: held.run.runDir };
    const ask = {
      ...at,
      issue: of.issue,
      state: held.run.state,
      outcome: held.run.outcome ?? '',
      text: p.body(p.usage),
    };
    const end = await ctx.use(endCommit(d, ask));
    const body = (usage: Usage): string => traceComment(ask, end, p.body(usage));
    if (presence === 'unreadable' || presence === 'unsent') {
      await ctx.use(keepUnposted(d, at, 'presence-unreadable', p.body(p.usage)));
      return presence === 'unsent' ? 'owed' : 'kept';
    }
    const posted = await ctx.use(attempt(d.tracker.postComment(held.run.issue, body(p.usage))));
    if (posted.kind === 'failed') {
      await ctx.use(keepUnposted(d, at, posted.error.class, p.body(p.usage)));
      return isUnsent(posted.error) ? 'owed' : 'kept';
    }
    d.wip?.faults.delete(of.runId);
    await ctx.use(afterPosted(d, postedOf(d, { ...p, body }, posted.value.id)));
    return 'posted';
  });
}

export interface TracePost {
  readonly usage: Usage;
  readonly owedSince?: number;
}

export function postTrace(
  c: CloseInput,
  held: Held,
  input: { readonly check: string; readonly ends: readonly WorktreeEnd[] },
): Op<TracePost, StateError> {
  return op<{ errors: StateError }>('finish-post-trace')(async (ctx) => {
    const { d } = c;
    const endedAt = d.clock.now();
    const usage = await ctx.use(usageOfEnding(d, held, { made: c.ending.made, endedAt }));
    if (held.run.finish.tracePosted) return { usage };
    const body = traceTextOf(c, held, { ...input, endedAt });
    const posted = await ctx.use(
      postBody(d, {
        slot: c.slot,
        held,
        made: c.ending.made,
        noWrite: c.ending.noWrite,
        endedAt,
        body,
        usage,
      }),
    );
    if (posted === 'owed') return { usage, owedSince: endedAt };
    if (posted === 'kept') return { usage };
    await ctx.use(
      patchRun(d, c.slot, (run) => ({ ...run, finish: { ...run.finish, tracePosted: true } })),
    );
    tracePostedEvent(d, c.slot, held.run.runId);
    return { usage };
  });
}
