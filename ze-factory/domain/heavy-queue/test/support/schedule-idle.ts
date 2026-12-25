import type { HeavyGroup } from '../../src/queue-state.ts';
import {
  GROUPS,
  note,
  busyIn,
  slotIsBusy,
  openLanes,
  openLocal,
  isOverdue,
  broken,
  isRerun,
  lanesKeptFrom,
  hostRefuses,
} from './schedule-world.ts';
import type { Job, World } from './schedule-world.ts';

const IDLE_LIMIT = 2500;

interface View {
  readonly lanes: (w: World, group: HeavyGroup) => number;
  readonly phases: readonly Job['phase'][];
  readonly knowsHost: boolean;
}
const FREE_LANES: View = { lanes: openLanes, phases: ['waiting', 'asking'], knowsHost: true };
const NEXT_ASK: View = { lanes: openLocal, phases: ['waiting'], knowsHost: false };

function guardIsOpen(w: World, job: Job, view: View): boolean {
  if (job.group === 'short' || job.follows) return true;
  if (view.knowsHost && hostRefuses(w, job.group, job.follows)) return false;
  const { loadLimit, staggerMs } = w.rules;
  if (busyIn(w, 'long').length === 0) return true;
  if (w.clock.now() - w.sides.long.lastFreshStart < staggerMs) return false;
  return loadLimit === 0 || w.host.load < loadLimit;
}

function couldStart(w: World, job: Job, view: View): boolean {
  return (
    view.phases.includes(job.phase) &&
    !job.cancelled &&
    !slotIsBusy(w, job) &&
    guardIsOpen(w, job, view) &&
    view.lanes(w, job.group) > lanesKeptFrom(w, job)
  );
}

function waitsForOverdue(w: World, job: Job, view: View): boolean {
  if (isRerun(job)) return false;
  return w.jobs.some(
    (other) =>
      other !== job &&
      other.group === job.group &&
      isOverdue(w, other) &&
      (other.at < job.at || !isOverdue(w, job)) &&
      couldStart(w, other, view),
  );
}

function rankOf(w: World, job: Job): number {
  if (isRerun(job)) return 0;
  if (isOverdue(w, job)) return 1;
  return job.follows ? 2 : 3;
}

function owedALane(w: World, group: HeavyGroup, view: View): ReadonlySet<Job> {
  const inOrder = w.jobs
    .filter(
      (job) => job.group === group && couldStart(w, job, view) && !waitsForOverdue(w, job, view),
    )
    .toSorted((a, b) => {
      const byRank = rankOf(w, a) - rankOf(w, b);
      return byRank === 0 ? a.at - b.at : byRank;
    });
  const owed = new Map<string, Job>();
  for (const job of inOrder) {
    const left = view.lanes(w, group) - owed.size;
    const reruns = [...owed.values()].filter((other) => other.follows);
    const used = reruns.map((other) => other.slot);
    if (!owed.has(job.slot) && left > lanesKeptFrom(w, job, used)) owed.set(job.slot, job);
  }
  return new Set(owed.values());
}

export function checkTurn(w: World, job: Job): void {
  if (!owedALane(w, job.group, NEXT_ASK).has(job)) broken(w, 'a job asks before its turn', job);
}

export function checkIdle(w: World): void {
  const now = w.clock.now();
  const owed = new Set(GROUPS.flatMap((group) => [...owedALane(w, group, FREE_LANES)]));
  for (const job of w.jobs) {
    if (!owed.has(job)) job.owedSince = now;
    if (now - job.owedSince > IDLE_LIMIT) note(w, 'a lane stays idle', job);
  }
}
