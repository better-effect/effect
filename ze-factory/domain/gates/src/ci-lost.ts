import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { CiJob, CiRun, CiRunsPort, GateAnswer, GateAsk, Log } from '@better-effect/zf-ports';

export type Fallback = Extract<GateAnswer, { readonly kind: 'fallback' }>;
export type Loss = Omit<Fallback, 'kind'>;

export interface Watched {
  readonly run: CiRun | undefined;
  readonly jobs: readonly CiJob[] | undefined;
  readonly startBy: number;
  readonly deadline: number;
}

export function lossOf(watched: Watched, startNeedsJob: boolean, now: number): Loss | undefined {
  const { run, jobs, startBy, deadline } = watched;
  if (now >= startBy) {
    if (run === undefined) return { why: 'no workflow run started in time', queued: true };
    if (startNeedsJob && jobs?.some((job) => job.started) === false) {
      return { why: 'no job of the workflow run started in time', queued: true };
    }
  }
  if (now < deadline) return undefined;
  const why = 'the workflow run is late';
  const waits = jobs !== undefined && (jobs.length === 0 || jobs.some((job) => !job.started));
  return waits ? { why, queued: true } : { why };
}

export interface CancelInput {
  readonly cancelRun: CiRunsPort['cancelRun'];
  readonly log: Pick<Log, 'event'>;
}

export function runCancelled(
  input: CancelInput,
  ask: Pick<GateAsk, 'issue' | 'gate'>,
  runId: number,
  why: string,
): Op<void> {
  return op('ci-gate-cancel')(async (ctx) => {
    if (input.cancelRun === undefined) return;
    const done = await ctx.use(attempt(input.cancelRun(runId)));
    const about = { issue: ask.issue, gate: ask.gate, runId, why };
    input.log.event(
      done.kind === 'ok'
        ? { event: 'gate-remote-cancelled', detail: about }
        : { event: 'gate-remote-cancel-failed', detail: { ...about, error: done.error.message } },
    );
  });
}
