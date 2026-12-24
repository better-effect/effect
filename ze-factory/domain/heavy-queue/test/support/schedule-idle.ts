import type { HeavyGroup } from '../../src/queue-state.ts';
import {
  GROUPS,
  note,
  busyIn,
  slotIsBusy,
  openLanes,
  isRerun,
  liveWindows,
  hostRefuses,
} from './schedule-world.ts';
import type { Job, World } from './schedule-world.ts';

const IDLE_LIMIT = 2500;

function guardIsOpen(w: World, job: Job): boolean {
  if (job.group === 'short' || job.follows) return true;
  if (hostRefuses(w, job.group, job.follows)) return false;
  const { loadLimit, staggerMs } = w.rules;
  if (busyIn(w, 'long').length === 0) return true;
  if (w.clock.now() - w.sides.long.lastFreshStart < staggerMs) return false;
  return loadLimit === 0 || w.host.load < loadLimit;
}

function lanesKeptFrom(w: World, job: Job, owed: readonly string[] = []): number {
  if (job.passed >= w.rules.maxPassed) return 0;
  const busy = new Set([...owed, ...busyIn(w, job.group).map((other) => other.slot)]);
  return liveWindows(w, job.group).filter(
    (window) => window.slot !== job.slot && !busy.has(window.slot),
  ).length;
}

function couldStart(w: World, job: Job): boolean {
  return (
    (job.phase === 'waiting' || job.phase === 'asking') &&
    !job.cancelled &&
    !slotIsBusy(w, job) &&
    guardIsOpen(w, job) &&
    openLanes(w, job.group) > lanesKeptFrom(w, job)
  );
}

function waitsForOverdue(w: World, job: Job): boolean {
  if (isRerun(job)) return false;
  const { maxPassed } = w.rules;
  return w.jobs.some(
    (other) =>
      other !== job &&
      other.group === job.group &&
      other.passed >= maxPassed &&
      (other.at < job.at || job.passed < maxPassed) &&
      couldStart(w, other),
  );
}

function rankOf(w: World, job: Job): number {
  if (isRerun(job)) return 0;
  if (job.passed >= w.rules.maxPassed) return 1;
  return job.follows ? 2 : 3;
}

function owedALane(w: World, group: HeavyGroup): ReadonlySet<Job> {
  const inOrder = w.jobs
    .filter((job) => job.group === group && couldStart(w, job) && !waitsForOverdue(w, job))
    .toSorted((a, b) => {
      const byRank = rankOf(w, a) - rankOf(w, b);
      return byRank === 0 ? a.at - b.at : byRank;
    });
  const owed = new Map<string, Job>();
  for (const job of inOrder) {
    const left = openLanes(w, group) - owed.size;
    if (!owed.has(job.slot) && left > lanesKeptFrom(w, job, [...owed.keys()]))
      owed.set(job.slot, job);
  }
  return new Set(owed.values());
}

export function checkIdle(w: World): void {
  const now = w.clock.now();
  const owed = new Set(GROUPS.flatMap((group) => [...owedALane(w, group)]));
  for (const job of w.jobs) {
    if (!owed.has(job)) job.owedSince = now;
    if (now - job.owedSince > IDLE_LIMIT) note(w, 'a lane stays idle', job);
  }
}
