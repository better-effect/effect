import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { traceClassOf, tried } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord, Usage } from '@better-effect/zf-model';
import { runRecordLines, traceText } from '@better-effect/zf-process-rules';
import { passStartOf } from './job-kit.ts';
import type { EndInput, JobPorts, PostedTrace } from './job-kit.ts';

export const NO_WORKTREE_LINE = 'self-check: no worktree';

export interface JobTraceFacts {
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly input: Pick<EndInput, 'outcome' | 'cause'>;
  readonly now: number;
}

export function jobTraceBody(facts: JobTraceFacts, usage: Usage): string {
  const { record, run, input, now } = facts;
  const lines = runRecordLines({
    run,
    stage: record.role,
    harness: record.harness,
    failureClass: traceClassOf(input.outcome, input.cause),
    now,
  });
  return traceText({
    worker: record.agentId,
    model: record.model,
    run: run.runId,
    outcome: input.outcome,
    offPath: 0,
    usage,
    record: lines.record,
    steps: lines.steps,
    read: [],
    extra: [NO_WORKTREE_LINE, ...(input.cause === undefined ? [] : [`cause: ${input.cause}`])],
  });
}

export function postJobTrace(
  ports: JobPorts,
  facts: JobTraceFacts & { readonly usage: Usage },
): Op<void> {
  return op('job-post-trace')(async (ctx) => {
    const { record, run, now, usage } = facts;
    if (run.issue <= 0 || passStartOf(run.runId) === undefined) return;
    const posted = await ctx.use(
      tried(ports.tracker.postComment(run.issue, jobTraceBody(facts, usage))),
    );
    if (!posted.ok) {
      ports.log.event({
        slot: record.slot,
        runId: run.runId,
        event: 'job-trace-not-posted',
        detail: { runId: run.runId, why: posted.error.message },
      });
      return;
    }
    const late: PostedTrace = {
      slot: record.slot,
      runId: run.runId,
      commentId: posted.value.id,
      endedAt: now,
      usage,
      read: () => ports.usageOf({ slot: record.slot, run, endedAt: now }),
      rebuild: (filled) => jobTraceBody(facts, filled),
    };
    await ctx.use(ports.tracePosted(late));
  });
}
