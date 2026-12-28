import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isUnsent, traceClassOf, tried } from '@better-effect/zf-model';
import type { Usage } from '@better-effect/zf-model';
import { runRecordLines, traceText } from '@better-effect/zf-process-rules';
import type { PassesTotals } from '@better-effect/zf-process-rules';
import { passStartOf } from './job-kit.ts';
import type { JobMemory, JobPorts, JobTraceFacts, JobTraceState, PostedTrace } from './job-kit.ts';
import { countPass, fillPass, passesOf, traceStateOf } from './job-trace-totals.ts';

export const NO_WORKTREE_LINE = 'self-check: no worktree';

export type { JobTraceFacts } from './job-kit.ts';

export interface JobTraceInput extends JobTraceFacts {
  readonly usage: Usage;
  readonly memory: JobMemory;
}

export function jobTraceBody(facts: JobTraceFacts, usage: Usage, passes?: PassesTotals): string {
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
    passes,
    read: [],
    extra: [NO_WORKTREE_LINE, ...(input.cause === undefined ? [] : [`cause: ${input.cause}`])],
  });
}

function postTrace(
  ports: JobPorts,
  facts: JobTraceFacts,
  body: string,
  owing?: { readonly usage: Usage; readonly owed: JobMemory['owed'] },
): Op<number | undefined> {
  return op('job-post-trace-comment')(async (ctx) => {
    const { record, run } = facts;
    const posted = await ctx.use(tried(ports.tracker.postComment(run.issue, body)));
    if (posted.ok) return posted.value.id;
    if (isUnsent(posted.error)) owing?.owed.set(run.runId, { facts, usage: owing.usage });
    ports.log.event({
      slot: record.slot,
      runId: run.runId,
      event: 'job-trace-not-posted',
      detail: { runId: run.runId, why: posted.error.message },
    });
    return undefined;
  });
}

function editTrace(
  ports: JobPorts,
  facts: JobTraceFacts,
  commentID: number,
  body: string,
): Op<number | undefined> {
  return op('job-edit-trace-comment')(async (ctx) => {
    const { record, run } = facts;
    const edited = await ctx.use(tried(ports.tracker.editComment(commentID, body)));
    if (edited.ok) return commentID;
    ports.log.event({
      slot: record.slot,
      runId: run.runId,
      event: 'job-trace-edit-failed',
      detail: { runId: run.runId, commentID, why: edited.error.message },
    });
    return undefined;
  });
}

function lateOf(
  ports: JobPorts,
  input: { readonly facts: JobTraceFacts; readonly usage: Usage; readonly commentID: number },
  rebuild: (usage: Usage) => string,
): PostedTrace {
  const { record, run, now } = input.facts;
  return {
    slot: record.slot,
    runId: run.runId,
    commentId: input.commentID,
    endedAt: now,
    usage: input.usage,
    read: () => ports.usageOf({ slot: record.slot, run, endedAt: now }),
    rebuild,
  };
}

function ownTrace(
  ports: JobPorts,
  facts: JobTraceFacts,
  input: { readonly usage: Usage; readonly owed: JobMemory['owed'] },
): Op<void> {
  return op('job-own-trace')(async (ctx) => {
    const { usage, owed } = input;
    const body = jobTraceBody(facts, usage);
    const commentID = await ctx.use(postTrace(ports, facts, body, { usage, owed }));
    if (commentID !== undefined) await ctx.use(lateFill(ports, { facts, usage, commentID }));
  });
}

function lateFill(
  ports: JobPorts,
  input: { readonly facts: JobTraceFacts; readonly usage: Usage; readonly commentID: number },
): Op<void> {
  const late = lateOf(ports, input, (filled) => jobTraceBody(input.facts, filled));
  return ports.tracePosted(late);
}

function keptBody(state: JobTraceState, fallback: JobTraceFacts, usage: Usage): string {
  const newest = state.newest ?? { facts: fallback, usage };
  return jobTraceBody(newest.facts, newest.usage, passesOf(state));
}

function keptTrace(
  ports: JobPorts,
  state: JobTraceState,
  input: { readonly facts: JobTraceFacts; readonly usage: Usage },
): Op<void> {
  return op('job-kept-trace')(async (ctx) => {
    const { facts, usage } = input;
    countPass(state, facts, usage);
    const body = keptBody(state, facts, usage);
    const edited =
      state.commentId === undefined
        ? undefined
        : await ctx.use(editTrace(ports, facts, state.commentId, body));
    const commentID = edited ?? (await ctx.use(postTrace(ports, facts, body)));
    state.commentId = commentID;
    if (commentID === undefined) return;
    const late = lateOf(ports, { facts, usage, commentID }, (filled) => {
      fillPass(state, facts.run.runId, filled);
      return keptBody(state, facts, filled);
    });
    await ctx.use(ports.tracePosted(late));
  });
}

function sendOwed(ports: JobPorts, owed: JobMemory['owed']): Op<void> {
  return op('job-owed-traces')(async (ctx) => {
    for (const [runID, entry] of Array.from(owed)) {
      if (!owed.delete(runID)) continue;
      const { facts, usage } = entry;
      const body = jobTraceBody(facts, usage);
      const sent = await ctx.use(tried(ports.tracker.postComment(facts.run.issue, body)));
      if (sent.ok) {
        await ctx.use(lateFill(ports, { facts, usage, commentID: sent.value.id }));
      } else if (isUnsent(sent.error)) owed.set(runID, entry);
    }
  });
}

export function postJobTrace(ports: JobPorts, input: JobTraceInput): Op<void> {
  return op('job-post-trace')(async (ctx) => {
    const { memory, usage, ...facts } = input;
    await ctx.use(sendOwed(ports, memory.owed));
    if (facts.run.issue <= 0 || passStartOf(facts.run.runId) === undefined) return;
    if (facts.input.outcome !== 'completed') {
      await ctx.use(ownTrace(ports, facts, { usage, owed: memory.owed }));
      return;
    }
    const state = traceStateOf(memory, facts.record.slot);
    await ctx.use(keptTrace(ports, state, { facts, usage }));
  });
}
