import { parseEvents } from '../../src/events.ts';
import { buildActivity } from '../../src/activity.ts';
import type { Activity } from '../../src/activity-types.ts';
import { lineOf } from './events.ts';
import type { EventSeed } from './events.ts';

export const DAY = '2026-12-24T';
export const RUN = 'o/m/w1@20261224T100000Z';

export function at(clock: string): string {
  return `${DAY}${clock}.000Z`;
}

export function timeOf(clock: string): number {
  return Date.parse(at(clock));
}

export function opTimes(
  clock: string,
  totalMs: number,
  steps: Readonly<Record<string, number>>,
): EventSeed {
  return { at: at(clock), event: 'op-times', slot: 'w1', runId: RUN, detail: { totalMs, steps } };
}

export function activityOf(
  seeds: readonly EventSeed[],
  from = '10:00:00',
  to = '11:00:00',
  extra: readonly string[] = [],
): Activity {
  const parsed = parseEvents([...seeds.map(lineOf), ...extra].join('\n'));
  return buildActivity({ ...parsed, from: timeOf(from), to: timeOf(to) });
}

export function ended(
  clock: string,
  extra: Readonly<Record<string, unknown>> = {},
  runID = RUN,
): EventSeed {
  return {
    at: at(clock),
    event: 'run-ended',
    slot: runID.split('/')[2]?.split('@')[0] ?? '',
    runId: runID,
    detail: {
      outcome: 'handed-off',
      cause: null,
      reason: null,
      at: at(clock),
      state: 'green',
      issue: 7,
      model: 'm-1',
      ...extra,
    },
  };
}

export function oldJob(input: {
  readonly queued: string;
  readonly end: string;
  readonly waitMs: number;
  readonly runMs: number;
  readonly label: string;
  readonly result?: string;
}): readonly EventSeed[] {
  const { queued, end, waitMs, runMs, label, result = 'ok' } = input;
  return [
    {
      at: at(queued),
      event: 'heavy-queued',
      slot: 'w1',
      detail: { kind: 'gate', label, issue: 7, ahead: 1 },
    },
    {
      at: new Date(timeOf(queued) + waitMs).toISOString(),
      event: 'heavy-started',
      slot: 'w1',
      detail: { waitMs, lane: 0 },
    },
    {
      at: at(end),
      event: 'heavy-ended',
      slot: 'w1',
      detail: { waitMs, runMs, result, kind: 'gate' },
    },
  ];
}
