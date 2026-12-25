import type { HeavyGroup, HeavyJob, HeavyRequest, QueueState } from './queue-state.ts';

const NEWEST_PART = 0.3;
const LEFT_PART = 0.1;
export const UNKNOWN_RUN_MS = 30_000;

type Named = Pick<HeavyRequest, 'gate' | 'kind'>;

export interface RunTimes {
  readonly note: (job: Named, runMs: number) => void;
  readonly of: (job: Named) => number;
}

function classOf(job: Named): string {
  return job.gate === undefined ? job.kind : `gate ${job.gate}`;
}

export function runTimes(): RunTimes {
  const known = new Map<string, number>();
  return {
    note: (job, runMs) => {
      const before = known.get(classOf(job));
      const next = before === undefined ? runMs : before + (runMs - before) * NEWEST_PART;
      known.set(classOf(job), next);
    },
    of: (job) => known.get(classOf(job)) ?? UNKNOWN_RUN_MS,
  };
}

export interface WaitView {
  readonly state: QueueState;
  readonly group: HeavyGroup;
  readonly width: number;
  readonly startedAt: ReadonlyMap<number, number>;
  readonly now: number;
}

function leftOf(times: RunTimes, job: HeavyJob, view: WaitView): number {
  const expected = times.of(job);
  const ran = view.now - (view.startedAt.get(job.id) ?? view.now);
  return Math.max(expected * LEFT_PART, expected - ran);
}

export function expectedWaitOf(times: RunTimes, view: WaitView): number {
  const { state, group } = view;
  const running = state.running.filter((job) => job.group === group);
  const waiting = state.waiting.filter((job) => job.group === group && job.background !== true);
  const lanes = Math.max(1, view.width);
  const left = running.map((job) => leftOf(times, job, view));
  const idle = Array.from({ length: Math.max(0, lanes - left.length) }, () => 0);
  let open = [...idle, ...left].toSorted((a, b) => a - b).slice(-lanes);
  for (const job of waiting) {
    const [first = 0, ...others] = open;
    open = [...others, first + times.of(job)].toSorted((a, b) => a - b);
  }
  return open[0] ?? 0;
}
