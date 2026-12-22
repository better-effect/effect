import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, withBudget } from '@better-effect/zf-model';
import type { StateError, Usage } from '@better-effect/zf-model';
import { parseMarker } from '@better-effect/zf-process-rules';
import { patchRun } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { runOutcomeOf, traceRecordOf } from './finish-record.ts';
import { traceBody } from './finish-trace.ts';
import type { CloseInput, FinishDeps } from './finish-types.ts';
import { afterPosted, usageOfEnding } from './finish-usage.ts';
import type { LateTrace, PostedTrace } from './finish-usage.ts';
import type { WorktreeEnd } from './finish-worktree.ts';

export const TRACE_UNPOSTED_FILE = 'trace-unposted.md';

function traceText(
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

type Presence = 'present' | 'absent' | 'unreadable';

function presenceOf(d: FinishDeps, held: Held, budgeted: boolean): Op<Presence> {
  return op('finish-has-trace')(async (ctx) => {
    const read = () => d.tracker.comments(held.run.issue);
    const comments = await ctx.use(
      attempt(budgeted ? withBudget(read, { budgets: d.budgets, wait: d.wait }) : read()),
    );
    if (comments.kind === 'failed') return 'unreadable';
    const found = comments.value.some((comment) => {
      const marker = parseMarker(comment);
      return marker?.kind === 'trace' && marker.run === held.run.runId;
    });
    return found ? 'present' : 'absent';
  });
}

function keepUnposted(c: CloseInput, held: Held, why: string, text: string): Op<void> {
  return op('finish-trace-unposted')(async (ctx) => {
    await ctx.use(attempt(c.d.files.write(held.run.runDir, TRACE_UNPOSTED_FILE, text)));
    c.d.log.event({
      slot: c.slot,
      runId: held.run.runId,
      event: 'trace-unposted',
      detail: { runId: held.run.runId, why },
    });
  });
}

function postedOf(
  c: CloseInput,
  held: Held,
  input: {
    readonly commentId: number;
    readonly endedAt: number;
    readonly body: LateTrace['rebuild'];
    readonly usage: Usage;
  },
): PostedTrace {
  return {
    slot: c.slot,
    runId: held.run.runId,
    commentId: input.commentId,
    endedAt: input.endedAt,
    usage: input.usage,
    read: () => usageOfEnding(c.d, held, { made: c.ending.made, endedAt: input.endedAt }),
    rebuild: input.body,
  };
}

export function postTrace(
  c: CloseInput,
  held: Held,
  input: { readonly check: string; readonly ends: readonly WorktreeEnd[] },
): Op<Usage, StateError> {
  return op<{ errors: StateError }>('finish-post-trace')(async (ctx) => {
    const { d } = c;
    const endedAt = d.clock.now();
    const usage = await ctx.use(usageOfEnding(d, held, { made: c.ending.made, endedAt }));
    if (held.run.finish.tracePosted) return usage;
    const presence = await ctx.use(presenceOf(d, held, !c.ending.noWrite));
    if (presence !== 'present') {
      const body = traceText(c, held, { ...input, endedAt });
      if (presence === 'unreadable') {
        await ctx.use(keepUnposted(c, held, 'presence-unreadable', body(usage)));
        return usage;
      }
      const posted = await ctx.use(attempt(d.tracker.postComment(held.run.issue, body(usage))));
      if (posted.kind === 'failed') {
        await ctx.use(keepUnposted(c, held, posted.error.class, body(usage)));
        return usage;
      }
      await ctx.use(
        afterPosted(d, postedOf(c, held, { commentId: posted.value.id, endedAt, body, usage })),
      );
    }
    await ctx.use(
      patchRun(d, c.slot, (run) => ({ ...run, finish: { ...run.finish, tracePosted: true } })),
    );
    d.log.event({
      slot: c.slot,
      runId: held.run.runId,
      event: 'trace-posted',
      detail: { runId: held.run.runId },
    });
    return usage;
  });
}
