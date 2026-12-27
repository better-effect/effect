import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { Span } from './spans.ts';

export interface HeavyJobFacts {
  readonly job: string | undefined;
  readonly group: string | undefined;
  readonly ahead: number | undefined;
  readonly ended: boolean;
  readonly slot: string | undefined;
  readonly label: string | undefined;
  readonly kind: string | undefined;
  readonly lane: string | undefined;
  readonly result: string | undefined;
  readonly wait: Span;
  readonly run: Span | undefined;
}

interface OpenJob {
  readonly key: string | undefined;
  readonly slot: string | undefined;
  readonly queuedAt: number;
  readonly ahead: number | undefined;
  label: string | undefined;
  kind: string | undefined;
  group: string | undefined;
  lane?: string;
  startedAt?: number;
  endedAt?: number;
  result?: string;
}

function laneOf(event: ReportEvent): string | undefined {
  const lane = detailNumber(event, 'lane');
  if (lane === undefined) return undefined;
  const group = detailText(event, 'group');
  return group === undefined ? `lane ${String(lane)}` : `${group} ${String(lane)}`;
}

function opened(event: ReportEvent, queuedAt: number): OpenJob {
  return {
    key: detailText(event, 'job'),
    slot: event.slot,
    queuedAt,
    ahead: detailNumber(event, 'ahead'),
    label: detailText(event, 'label'),
    kind: detailText(event, 'kind'),
    group: detailText(event, 'group'),
  };
}

function matched(
  jobs: readonly OpenJob[],
  event: ReportEvent,
  queuedAt: number,
): OpenJob | undefined {
  const key = detailText(event, 'job');
  if (key !== undefined) return jobs.find((job) => job.key === key);
  const [nearest] = jobs
    .filter((job) => job.key === undefined && job.slot === event.slot)
    .toSorted((a, b) => Math.abs(a.queuedAt - queuedAt) - Math.abs(b.queuedAt - queuedAt));
  return nearest;
}

function queuedAtOf(event: ReportEvent): number {
  return event.at - (detailNumber(event, 'runMs') ?? 0) - (detailNumber(event, 'waitMs') ?? 0);
}

function closing(job: OpenJob, event: ReportEvent): void {
  job.label ??= detailText(event, 'label');
  job.kind ??= detailText(event, 'kind');
  job.group ??= detailText(event, 'group');
  if (event.event === 'heavy-started') {
    const lane = laneOf(event);
    if (lane !== undefined) job.lane = lane;
    job.startedAt = event.at;
    return;
  }
  job.endedAt = event.at;
  if (event.event === 'heavy-dropped') return;
  job.startedAt = event.at - (detailNumber(event, 'runMs') ?? 0);
  job.result = detailText(event, 'result') ?? 'unknown';
}

const CLOSING: readonly ReportEvent['event'][] = Object.freeze([
  'heavy-started',
  'heavy-ended',
  'heavy-dropped',
]);

function factsOf(job: OpenJob, until: number, stops: readonly number[]): HeavyJobFacts {
  const endedAt = job.endedAt ?? stops.find((at) => at >= job.queuedAt) ?? until;
  const startedAt = job.startedAt ?? endedAt;
  return {
    job: job.key,
    group: job.group,
    ahead: job.ahead,
    ended: job.endedAt !== undefined,
    slot: job.slot,
    label: job.label,
    kind: job.kind,
    lane: job.lane,
    result: job.result,
    wait: { from: job.queuedAt, to: Math.max(job.queuedAt, startedAt) },
    run: job.startedAt === undefined ? undefined : { from: startedAt, to: endedAt },
  };
}

export function heavyJobs(
  events: readonly ReportEvent[],
  until: number,
  stops: readonly number[] = [],
): readonly HeavyJobFacts[] {
  const jobs: OpenJob[] = [];
  for (const event of events) {
    if (event.event === 'heavy-queued') jobs.push(opened(event, event.at));
    if (!CLOSING.includes(event.event)) continue;
    const queuedAt = queuedAtOf(event);
    const started = event.event === 'heavy-started';
    const open = jobs.filter(
      (job) => job.endedAt === undefined && !(started && job.startedAt !== undefined),
    );
    let job = matched(open, event, queuedAt);
    if (job === undefined) {
      job = opened(event, queuedAt);
      jobs.push(job);
    }
    closing(job, event);
  }
  return jobs.map((job) => factsOf(job, until, stops));
}
