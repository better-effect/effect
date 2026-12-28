import { isNumber, isRecord } from '@better-effect/kernel/guards';
import { stepRowsOf } from './call-rows.ts';
import type { StepRow } from './call-rows.ts';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';
import { heavyJobs } from './heavy-jobs.ts';
import type { HeavyJobFacts } from './heavy-jobs.ts';
import type { JoinedRun } from './run-join.ts';
import { shareOut } from './spans.ts';
import type { Span } from './spans.ts';
import { sumOf } from './stats.ts';

export const PARTS = Object.freeze([
  'prepare',
  'model',
  'requests',
  'queue',
  'checks',
  'effects',
  'other',
] as const);
export type Part = (typeof PARTS)[number];
export type Split = Readonly<Record<Part, number>>;

export interface SplitRun {
  readonly split: Split;
  readonly modelSpans: readonly Span[];
  readonly jobs: readonly HeavyJobFacts[];
  readonly rounds: number;
  readonly gateRounds: number;
}

export interface Operation extends Span {
  readonly steps: ReadonlyMap<string, number>;
  readonly placed: readonly StepRow[];
}

export function stepsOf(event: ReportEvent): ReadonlyMap<string, number> {
  const { steps } = event.detail;
  const entries = isRecord(steps) ? Object.entries(steps) : [];
  return new Map(entries.flatMap(([name, ms]) => (isNumber(ms) ? [[name, ms]] : [])));
}

export function operationsOf(events: readonly ReportEvent[]): readonly Operation[] {
  return events
    .filter((event) => event.event === 'op-times')
    .map((event): Operation => ({
      from: detailNumber(event, 'from') ?? event.at - (detailNumber(event, 'totalMs') ?? 0),
      to: event.at,
      steps: stepsOf(event),
      placed: stepRowsOf(event),
    }))
    .toSorted((a, b) => a.to - b.to);
}

function preparedAt(operations: readonly Operation[]): number | undefined {
  return operations.find(({ steps }) => steps.has('order') || steps.has('send'))?.to;
}

function modelSpansOf(run: JoinedRun, operations: readonly Operation[]): readonly Span[] {
  const ready = preparedAt(operations);
  if (ready === undefined) return [];
  const later = operations.filter((each) => each.to > ready);
  const gaps = later.map((each, index) => ({
    from: index === 0 ? ready : (later[index - 1]?.to ?? ready),
    to: each.from,
  }));
  const last = later.at(-1)?.to ?? ready;
  const next = run.events.find((event) => event.event === 'heavy-queued' && event.at > last);
  const tail = { from: last, to: Math.min(next?.at ?? run.to, run.to) };
  return [...gaps, tail].filter((span) => span.to > span.from);
}

function requestSpanOf({ steps, to }: Operation): readonly Span[] {
  const answer = steps.get('answer');
  if (answer === undefined) return [];
  const sent = to - (steps.get('send') ?? 0);
  return [{ from: sent - answer, to: sent }];
}

function effectSpanOf({ steps, to }: Operation): readonly Span[] {
  const effects = steps.get('finish:effects');
  const closes = [...steps.entries()]
    .filter(([name]) => name.startsWith('close:'))
    .filter(([name]) => effects === undefined || name !== 'close:session')
    .map(([, ms]) => ms);
  const length = (effects ?? 0) + sumOf(closes);
  return length > 0 ? [{ from: to - length, to }] : [];
}

function preparedSpan(
  run: JoinedRun,
  operations: readonly Operation[],
  jobs: readonly HeavyJobFacts[],
): Span {
  const ready = preparedAt(operations);
  if (ready !== undefined) return { from: run.from, to: ready };
  const last = jobs.filter((job) => job.kind === 'prepare').at(-1);
  return { from: run.from, to: run.live ? run.to : (last?.run?.to ?? run.from) };
}

export function splitRun(run: JoinedRun, stops: readonly number[] = []): SplitRun {
  const operations = operationsOf(run.events);
  const jobs = heavyJobs(run.events, run.to, stops);
  const modelSpans = modelSpansOf(run, operations);
  const shares = shareOut<Part>(
    run,
    [
      ['checks', jobs.flatMap((job) => (job.run === undefined ? [] : [job.run]))],
      ['queue', jobs.map((job) => job.wait)],
      ['effects', operations.flatMap(effectSpanOf)],
      ['requests', operations.flatMap(requestSpanOf)],
      ['model', modelSpans],
      ['prepare', [preparedSpan(run, operations, jobs)]],
    ],
    'other',
  );
  const part = (name: Part): number => shares.get(name) ?? 0;
  return {
    split: {
      prepare: part('prepare'),
      model: part('model'),
      requests: part('requests'),
      queue: part('queue'),
      checks: part('checks'),
      effects: part('effects'),
      other: part('other'),
    },
    modelSpans,
    jobs,
    rounds: operations.filter(({ steps }) => steps.has('send')).length,
    gateRounds: operations.filter(({ steps }) => steps.has('finish:gates')).length,
  };
}
