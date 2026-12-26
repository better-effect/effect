import { gateOfLabel, programOfLabel, wordOr } from '@better-effect/zf-model';
import type { RawAttributes } from '@better-effect/zf-model';
import type { HeavyJobFacts } from './heavy-jobs.ts';
import type { SpanInput, TraceDraft } from './otlp-trace.ts';

const LANE: Readonly<RegExp> = Object.freeze(/(\d+)$/u);

export function heavyKeyOf(job: HeavyJobFacts): string {
  return job.job ?? `${String(job.wait.from)}:${job.slot ?? ''}:${job.label ?? ''}`;
}

export function heavySpanOf(job: HeavyJobFacts): SpanInput {
  const lane = LANE.exec(job.lane ?? '')?.[1];
  const attributes: RawAttributes = {
    slot: job.slot,
    kind: job.kind,
    group: job.group,
    ahead: job.ahead,
    gate: gateOfLabel(job.label),
    program: programOfLabel(job.label),
    lane: lane === undefined ? undefined : Number(lane),
    status: job.run === undefined ? 'dropped' : job.result,
  };
  return {
    from: job.wait.from,
    to: job.run?.to ?? job.wait.to,
    name: `heavy ${wordOr(job.kind, 'job')}`,
    attributes,
    failed: job.result === 'failed',
  };
}

export function addHeavyParts(draft: TraceDraft, job: HeavyJobFacts, parentID: string): void {
  const { attributes = {}, failed = false } = heavySpanOf(job);
  const key = heavyKeyOf(job);
  draft.child({
    ...job.wait,
    key: `heavy-wait:${key}`,
    parentID,
    name: 'heavy-wait-turn',
    attributes,
  });
  if (job.run === undefined) return;
  draft.child({
    ...job.run,
    key: `heavy-exec:${key}`,
    parentID,
    name: `exec ${programOfLabel(job.label)}`,
    attributes,
    failed,
  });
}
