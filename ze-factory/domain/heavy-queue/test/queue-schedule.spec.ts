import { describe, expect, it } from '@rstest/core';
import {
  claim,
  emptyQueue,
  end,
  enqueue,
  isOverdue,
  latestOf,
  mayStart,
  start,
  unclaim,
} from '../src/queue-state.ts';
import type { HeavyGroup, QueueState } from '../src/queue-state.ts';
import { searchSchedule } from './support/schedule.ts';

const SEEDS_EACH = 100;
const SHARED_LOOK_SEEDS = [
  54, 389, 747, 1328, 2869, 6475, 8072, 9937, 9937, 13_804, 13_969, 15_367, 15_813, 23_094,
] as const;
const SLOW_MS = 60_000;

function added(state: QueueState, slot: string, group: HeavyGroup, follows = false) {
  const request = { kind: 'gate', slot, issue: 7, label: slot, follows } as const;
  const entered = enqueue(state, request, 0, group);
  return { state: entered.state, job: entered.job };
}

describe('schedules of the heavy queue: unit tests generated from this BDD description: Given seeded random schedules of long, short and prepare jobs, reruns, cancels, load changes, slow lane files and another runner that takes and releases lanes, over 1 to 3 lanes for each group and 2 to 4 slots, When the queue works through them, Then in one group a slot never has two jobs that run or ask for a lane, the jobs that run or ask never exceed the width, no job that is owed a free lane waits more than 5 polls for it, whatever the other lanes do, a job asks for a lane that a window reserves only when it follows a job of that slot or is overdue, also when the slot of the window queues a fresh job, a job asks for a lane only when it is one of the first jobs in the order that the free lanes and the windows allow, every job starts or is cancelled, and later jobs that are no long rerun pass a job at most maxPassed times, and the pure rule holds a claim of a slot whatever the ranking says and ranks only jobs that could start, and a fresh job of the slot of a window gets no more from it than another slot (HVQ-114 to HVQ-117 and HVQ-119), and a fresh job releases the reservation of its slot only when it starts (HVQ-125)', () => {
  it.each([1, 101, 201, 301])(
    '[HVQ-114] 100 random schedules from seed %i keep every rule of the queue (valid, invalid, exceptional)',
    async (first) => {
      const facts = [];
      for (let seed = first; seed < first + SEEDS_EACH; seed += 1) {
        facts.push(await searchSchedule(seed));
      }
      const faults = facts.flatMap((one) => (one.fault === undefined ? [] : [one.fault]));
      expect(faults).toStrictEqual([]);
      expect(facts.some((one) => one.started > 0)).toBe(true);
      expect(facts.some((one) => one.dropped > 0)).toBe(true);
      expect(facts.some((one) => one.refused > 0)).toBe(true);
      expect(facts.some((one) => one.mostPassed > 1)).toBe(true);
      expect(facts.some((one) => one.freshInWindow > 0)).toBe(true);
    },
    SLOW_MS,
  );

  it(
    '[HVQ-199] with sharedLook the same random schedules keep every rule of the queue, and so do the schedules in which a decision and a refusal met (valid, invalid, exceptional)',
    async () => {
      const seeds = [
        ...Array.from({ length: SEEDS_EACH }, (_, at) => at + 1),
        ...SHARED_LOOK_SEEDS,
      ];
      const facts = [];
      for (const seed of seeds) facts.push(await searchSchedule(seed, true));
      expect(facts.flatMap((one) => (one.fault === undefined ? [] : [one.fault]))).toStrictEqual(
        [],
      );
      expect(facts.some((one) => one.dropped > 0)).toBe(true);
      expect(facts.some((one) => one.refused > 0)).toBe(true);
      expect(facts.some((one) => one.mostPassed > 1)).toBe(true);
    },
    SLOW_MS,
  );

  it('[HVQ-115] while a job of a slot asks for a lane, an older job of that slot that becomes overdue does not ask too, and exactly one of the two may ask after the first ask failed (exceptional)', () => {
    const older = added(emptyQueue(1), 'a', 'short');
    const asking = added(older.state, 'a', 'short', true);
    const other = added(asking.state, 'b', 'short', true);
    const asked = claim(other.state, asking.job.id, 0);
    expect(isOverdue(asked, latestOf(asked, older.job))).toBe(true);
    expect(mayStart(asked, older.job.id, 3)).toBe(false);
    expect(mayStart(asked, asking.job.id, 3)).toBe(false);
    const passed = start(claim(asked, other.job.id, 0), other.job.id);
    expect(mayStart(passed, older.job.id, 3)).toBe(false);
    const failed = unclaim(passed, asking.job.id);
    const able = [older, asking].filter(({ job }) => mayStart(failed, job.id, 3));
    expect(able).toStrictEqual([asking]);
    expect(claim(failed, 99, 0)).toBe(failed);
  });

  it('[HVQ-116] a rerun that a reservation keeps from the only free lane does not rank ahead of an overdue job, and the owner of the reservation does (valid, invalid)', () => {
    const overdue = added(emptyQueue(1), 'c', 'long');
    const passing = added(overdue.state, 'a', 'long');
    const after = end(start(passing.state, passing.job.id), passing.job.id);
    const rerun = added(after, 'b', 'long', true);
    expect(mayStart(rerun.state, rerun.job.id, 1, ['a'])).toBe(false);
    expect(mayStart(rerun.state, overdue.job.id, 1, ['a'])).toBe(true);
    const owner = added(rerun.state, 'a', 'long', true);
    expect(mayStart(owner.state, owner.job.id, 1, ['a'])).toBe(true);
    expect(mayStart(owner.state, overdue.job.id, 1, ['a'])).toBe(false);
  });

  it('[HVQ-119] a fresh job of the slot that owns the reservation may not take the reserved lane and does not pass an earlier job of another slot, and a following or an overdue job of that slot may take it (valid, invalid)', () => {
    const earlier = added(emptyQueue(1), 'b', 'long');
    const fresh = added(earlier.state, 'a', 'long');
    expect(mayStart(fresh.state, fresh.job.id, 1, ['a'])).toBe(false);
    expect(mayStart(fresh.state, earlier.job.id, 1, ['a'])).toBe(false);
    expect(mayStart(fresh.state, earlier.job.id, 2, ['a'])).toBe(true);
    expect(mayStart(fresh.state, fresh.job.id, 2, ['a'])).toBe(false);
    const rerun = added(fresh.state, 'a', 'long', true);
    expect(mayStart(rerun.state, rerun.job.id, 1, ['a'])).toBe(true);
    const alone = added(emptyQueue(1), 'a', 'long');
    expect(mayStart(alone.state, alone.job.id, 1, ['a'])).toBe(false);
    expect(mayStart(alone.state, alone.job.id, 2, ['a'])).toBe(true);
    const overdue = added(emptyQueue(0), 'a', 'long');
    expect(mayStart(overdue.state, overdue.job.id, 1, ['a'])).toBe(true);
  });

  it('[HVQ-125] a fresh job that may take the free lane beside its own reservation keeps that reservation until it starts, so a later job of another slot does not take the lane first (invalid, valid)', () => {
    const older = added(emptyQueue(8), 'a', 'long');
    const later = added(older.state, 'b', 'long');
    expect(mayStart(later.state, older.job.id, 2, ['a'])).toBe(true);
    expect(mayStart(later.state, later.job.id, 2, ['a'])).toBe(false);
    expect(mayStart(later.state, later.job.id, 3, ['a'])).toBe(true);
    const asked = claim(later.state, older.job.id, 0);
    expect(mayStart(asked, later.job.id, 2, ['a'])).toBe(false);
    expect(mayStart(start(asked, older.job.id), later.job.id, 2, [])).toBe(true);
    const rerun = added(added(emptyQueue(8), 'b', 'long').state, 'a', 'long', true);
    expect(mayStart(rerun.state, rerun.job.id, 2, ['a'])).toBe(true);
    expect(mayStart(rerun.state, rerun.job.id - 1, 2, ['a'])).toBe(true);
    const asking = claim(rerun.state, rerun.job.id, 0);
    expect(mayStart(asking, rerun.job.id - 1, 2, ['a'])).toBe(true);
  });

  it('[HVQ-117] jobs that ask count for the width and as passes, so two later jobs cannot pass a job beyond the bound at the same time (exceptional)', () => {
    const older = added(emptyQueue(1), 'a', 'short');
    const first = added(older.state, 'b', 'short', true);
    const second = added(first.state, 'c', 'short', true);
    expect(mayStart(second.state, first.job.id, 3)).toBe(true);
    const asked = claim(second.state, first.job.id, 0);
    expect(mayStart(asked, second.job.id, 3)).toBe(false);
    expect(mayStart(asked, older.job.id, 1)).toBe(false);
    expect(mayStart(asked, older.job.id, 2)).toBe(true);
    const begun = start(asked, first.job.id);
    expect(begun.claims).toStrictEqual([]);
    expect(latestOf(begun, older.job).passed).toBe(1);
  });
});
