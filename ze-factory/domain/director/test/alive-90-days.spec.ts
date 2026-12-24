import { describe, expect, it } from '@rstest/core';
import { holdsOf } from '@better-effect/zf-state';
import { DAY_MS, HOUR_MS, NINETY_DAYS, windowOf } from './support/alive-faults.ts';
import { aliveWorld, STEP_MS } from './support/alive-world.ts';
import type { World } from './support/alive-world.ts';

const DAYS = 90;
const STATE_LIMIT_BYTES = 64 * 1024;
const ENDS_LIMIT = 500;
const WORKERS = 4;
const AFTER_WINDOW_DAYS = [4, 11, 26, 32, 36, 41, 51, 61, 71, 81];
const MIN_RUNS_PER_DAY = 100;

async function play(days: number, schedule = NINETY_DAYS): Promise<World> {
  const world = aliveWorld(schedule);
  const steps = Math.round((days * DAY_MS) / STEP_MS);
  for (let count = 0; count < steps; count += 1) {
    if (!(await world.step())) break;
  }
  return world;
}

function runsOnDay(world: World, day: number): number {
  return world.doneByDay.filter((each) => each === day).length;
}

function longestOf(world: World, key: string): number {
  return world.longest.get(key) ?? -1;
}

describe('90 days over the real loop: unit tests generated from this BDD description: Given the real director loop with fake steps and a fake clock, four worker slots of two vendors, and 90 days with a tracker outage of 2 hours, a provider limit of 5 hours, a sleep of 8 hours, a core restart, a broken main for a day, a new start screen, a full disk, a burst of model failures on one slot and two self-updates, When the 90 days are played, Then the loop never ends by itself, every hold lifts by itself within its bound, the claims go on after each fault, and the state stays below 64 KB', () => {
  const played = play(DAYS);

  it('[ADAL-90] the loop never ends by itself: only the two planned restarts of a self-update end it, and the last quiet days leave no hold (valid)', async () => {
    const world = await played;
    expect(world.problems).toStrictEqual([]);
    expect(world.ends.map((end) => `${end.reason}:${String(end.exit)}`)).toStrictEqual([
      'self-update:75',
      'self-update:75',
    ]);
    expect(world.elapsed()).toBeGreaterThanOrEqual(DAYS * DAY_MS);
    expect(holdsOf(world.parts.cell.get())).toStrictEqual([]);
    await world.stop();
  }, 600_000);

  it('[ADAL-91] every fault of the plan started its hold, and each hold lifted by itself soon after its fault ended; no rule stops a claim at a start screen, and the finish of the simulator parks the slot where the session start of the next run does it in production (valid)', async () => {
    const world = await played;
    const bound = (key: string, hours: number): void => {
      expect(longestOf(world, key)).toBeGreaterThan(0);
      expect(longestOf(world, key)).toBeLessThanOrEqual(hours * 60 + 45);
    };
    bound('runner tracker-down', 2);
    bound('vendor:openai provider-limited', 5);
    bound('runner gate-tools', 24);
    bound('runner base-move', 24);
    bound('runner environment', 3);
    expect(longestOf(world, 'runner core-down')).toBeGreaterThanOrEqual(0);
    expect(longestOf(world, 'runner self-update')).toBeGreaterThanOrEqual(0);
    expect(longestOf(world, 'slot:w1 start-screen')).toBeGreaterThanOrEqual(0);
    expect(longestOf(world, 'slot:w2 start-screen')).toBeGreaterThanOrEqual(0);
    expect(longestOf(world, 'slot:w2 model-failures')).toBeGreaterThan(0);
    expect(longestOf(world, 'slot:w2 model-failures')).toBeLessThanOrEqual(3 * 60 + 5 * 60);
    expect(world.problems).toStrictEqual([]);
    const events = world.parts.log.events.map((event) => event.event);
    expect(events).toContain('core-changed');
    expect(events.filter((event) => event === 'clock-jump')).toHaveLength(1);
    expect(events).toContain('hold-escalated');
    expect(world.escalations()).toBeGreaterThanOrEqual(1);
    expect(world.escalations()).toBeLessThanOrEqual(8);
  }, 600_000);

  it('[ADAL-92] the claims go on after each fault: every day after a window finishes at least 100 runs, and no day finishes none (valid)', async () => {
    const world = await played;
    for (const day of AFTER_WINDOW_DAYS) {
      expect(runsOnDay(world, day)).toBeGreaterThanOrEqual(MIN_RUNS_PER_DAY);
    }
    for (let day = 0; day < DAYS; day += 1) {
      expect(runsOnDay(world, day)).toBeGreaterThan(0);
    }
  }, 600_000);

  it('[ADAL-93] the state stays below 64 KB, the failure window holds at most four times the slots and the environment ends at most 500 on every step (valid)', async () => {
    const world = await played;
    expect(world.peak.bytes).toBeLessThan(STATE_LIMIT_BYTES);
    expect(world.peak.failedAt).toBeLessThanOrEqual(WORKERS * 4);
    expect(world.peak.environmentEnds).toBeLessThanOrEqual(ENDS_LIMIT);
    expect(world.peak.holds).toBeLessThanOrEqual(WORKERS + 3);
  }, 600_000);
});

describe('a fault that does not end: unit tests generated from this BDD description: Given the real director loop and a tracker outage that lasts 20 days, When the 20 days are played, Then the loop does not end, the holds are probed again and again with the waits at their maximum, the escalation is posted a few times only, the state stays below 64 KB, and the stop by a person at the end gives the exit code 0', () => {
  const schedule = {
    windows: [windowOf('tracker', 1, 0, 24 * 20)],
    sleeps: [],
  };

  it('[ADAL-94] 20 days of an outage keep the loop alive and the state small, and a stop by a person ends it with 0 (exceptional)', async () => {
    const world = await play(21, schedule);
    expect(world.ends).toStrictEqual([]);
    expect(world.problems).toStrictEqual([]);
    expect(world.peak.bytes).toBeLessThan(STATE_LIMIT_BYTES);
    expect(world.escalations()).toBeGreaterThanOrEqual(1);
    expect(world.escalations()).toBeLessThanOrEqual(25);
    expect(longestOf(world, 'runner tracker-down')).toBeGreaterThan(19 * 24 * (HOUR_MS / 60_000));
    expect(
      world.parts.log.events.filter((event) => event.event === 'hold-probe').length,
    ).toBeLessThan(4000);
    await world.stop();
    expect(world.ends.map((end) => `${end.reason}:${String(end.exit)}`)).toStrictEqual(['drain:0']);
  }, 600_000);
});
