import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError, Usage } from '@better-effect/zf-model';
import { parseMarker } from '@better-effect/zf-process-rules';
import { patchRun } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { runOutcomeOf, traceRecordOf } from './finish-record.ts';
import { traceBody } from './finish-trace.ts';
import type { CloseInput, FinishDeps } from './finish-types.ts';
import { fillUsageLater, usageOfEnding, waitsForUsage } from './finish-usage.ts';
import type { LateTrace } from './finish-usage.ts';
import type { WorktreeEnd } from './finish-worktree.ts';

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
      kept: [...kept, ...ending.extra],
      route: ending.routeLine,
      retry: ending.retry,
      stop: ending.stop,
      processFolder: d.processFolder,
    });
}

function hasTrace(d: FinishDeps, held: Held): Op<boolean> {
  return op('finish-has-trace')(async (ctx) => {
    const comments = await ctx.use(attempt(d.tracker.comments(held.run.issue)));
    if (comments.kind === 'failed') return false;
    return comments.value.some((comment) => {
      const marker = parseMarker(comment);
      return marker?.kind === 'trace' && marker.run === held.run.runId;
    });
  });
}

function unknownAfter(d: FinishDeps, runID: string, usage: Usage): void {
  if (usage.usage !== 'reported' && usage.usage !== 'no-session') d.usageUnknown.add(runID);
}

function lateOf(
  c: CloseInput,
  held: Held,
  input: {
    readonly commentId: number;
    readonly endedAt: number;
    readonly body: LateTrace['rebuild'];
  },
): LateTrace {
  return {
    slot: c.slot,
    runId: held.run.runId,
    commentId: input.commentId,
    endedAt: input.endedAt,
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
    if (held.run.finish.tracePosted || c.ending.noWrite) return usage;
    if (!(await ctx.use(hasTrace(d, held)))) {
      const body = traceText(c, held, { ...input, endedAt });
      const posted = await ctx.use(attempt(d.tracker.postComment(held.run.issue, body(usage))));
      if (posted.kind === 'failed') return usage;
      unknownAfter(d, held.run.runId, usage);
      if (waitsForUsage(usage)) {
        d.log.event({
          slot: c.slot,
          runId: held.run.runId,
          event: 'trace-usage-pending',
          detail: { runId: held.run.runId, usage: usage.usage },
        });
        d.later(
          `usage:${held.run.runId}`,
          fillUsageLater(d, lateOf(c, held, { commentId: posted.value.id, endedAt, body })),
        );
      }
    }
    await ctx.use(
      patchRun(d, c.slot, (run) => ({ ...run, finish: { ...run.finish, tracePosted: true } })),
    );
    return usage;
  });
}
