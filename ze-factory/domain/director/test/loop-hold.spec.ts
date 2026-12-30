import { describe, expect, it } from '@rstest/core';
import { err, op, run } from '@better-effect/kernel';
import { CheckFailed, HOME_FILES, LEASE_MS, TICK_MS } from '@better-effect/zf-model';
import { sampleSlot, sampleState, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { RESUME_HOUSEKEEPING_MS } from '../src/loop-hold.ts';
import { RECOVERED_EVERY_MS, parseRecovered } from '../src/recovered-file.ts';
import type { LoopMemory } from '../src/loop-context.ts';
import type { Steps } from '../src/steps.ts';
import type { TestDeps } from './support/context.ts';
import { build, drive } from './support/drive.ts';
import { QUIET_REPORT, done, quietSteps } from './support/quiet-steps.ts';

const HOME = '/home/octo/.better-effect/agent-director';
const HELD: ReadonlySet<string> = new Set(['w-1']);

interface Seen {
  readonly order: string[];
  readonly housekeeping: number[];
  held: ReadonlySet<string> | undefined;
}

function stepsFor(seen: Seen): Partial<Steps> {
  return {
    holdAll: () => {
      seen.order.push('hold');
      return done(HELD);
    },
    recoverAll: (input) => {
      seen.order.push('recover');
      seen.held = input.held;
      return done([]);
    },
    housekeeping: ({ now }) => {
      seen.housekeeping.push(now);
      return done(QUIET_REPORT);
    },
  };
}

function recoveredIn(parts: TestDeps): number {
  const text = parts.files.runFiles()[`${HOME}/${HOME_FILES.recovered}`];
  return parseRecovered(text, Number.MAX_SAFE_INTEGER) ?? 0;
}

function resumeText(startID: string, pausedUntil: number): string {
  return JSON.stringify({
    startId: startID,
    at: SAMPLE_TIME - 4_000,
    pausedUntil: { core: pausedUntil },
    queue: [],
  });
}

describe('loop hold at start: unit tests generated from this BDD description: Given the state file of an earlier start, When the runner starts, Then it holds the claims before every other step and gives the held slots to the recovery (RSM-31); When the resume file belongs to the last start, Then the tracker pause goes on and the first housekeeping waits 5 minutes (RSM-32); When there is no resume file or it belongs to another start, Then the start is a normal start (RSM-33); When the slots cannot be started for one lease, Then the beats of the held claims stop and the recovery gets no held slot (RSM-70); When the last completed recovery is older than one lease, Then the start holds nothing (RSM-71), and a file that is missing, broken or of a later time starts the time now (RSM-72)', () => {
  it('[RSM-31] the hold is the first step, and the recovery gets the held slots (valid)', async () => {
    const seen: Seen = { order: [], housekeeping: [], held: undefined };
    const parts = build(stepsFor(seen), sampleState({ slots: [sampleSlot()] }));
    await drive(parts).tick();
    expect(parts.steps.calls[0]).toBe('holdAll');
    expect(seen.order).toStrictEqual(['hold', 'recover']);
    expect(seen.held).toBe(HELD);
  });

  it('[RSM-70] a start whose ensureSlots fails while the beats run lets the claims go after one lease, and not before (exceptional)', async () => {
    const seen: Seen = { order: [], housekeeping: [], held: undefined };
    const stopped: number[] = [];
    const memories: LoopMemory[] = [];
    let down = true;
    const parts = build(
      {
        ...stepsFor(seen),
        holdAll: () => {
          memories[0]?.beats.set('w-1', {
            beatNow: () => done({ kind: 'beaten', leaseUntil: '' }),
            hold: (work) => work,
            ownership: () => 'verified',
            stop: () => void stopped.push(parts.clock.now() - SAMPLE_TIME),
          });
          return done(HELD);
        },
        ensureSlots: (input) =>
          down
            ? async () =>
                Promise.resolve(
                  err(new CheckFailed({ check: 'core', message: 'down', fix: 'start it' })),
                )
            : quietSteps().ensureSlots(input),
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const steps: typeof parts.deps.steps = (wiring) => {
      memories.push(wiring.memory);
      return parts.steps;
    };
    const driven = drive({ ...parts, deps: { ...parts.deps, steps } });
    const lease = LEASE_MS;
    await driven.until(() => parts.clock.now() - SAMPLE_TIME >= lease - 2 * TICK_MS, 200);
    expect(stopped).toStrictEqual([]);
    expect(await driven.until(() => stopped.length > 0, 4)).toBe(true);
    expect(stopped[0]).toBeGreaterThanOrEqual(lease);
    expect(memories[0]?.beats.size).toBe(0);
    down = false;
    expect(await driven.until(() => seen.held !== undefined, 40)).toBe(true);
    expect(seen.held?.size).toBe(0);
    expect(parts.log.events.filter((event) => event.event === 'start-claims-let-go')).toHaveLength(
      1,
    );
  });

  it('[RSM-71] a start holds nothing when the last completed recovery is older than one lease, and a running loop keeps that time fresh (valid, invalid)', async () => {
    const cases = [
      { at: SAMPLE_TIME - LEASE_MS - 1, held: false },
      { at: SAMPLE_TIME - LEASE_MS, held: true },
    ];
    for (const { at, held } of cases) {
      const seen: Seen = { order: [], housekeeping: [], held: undefined };
      const parts = build(stepsFor(seen), sampleState({ slots: [sampleSlot()] }));
      await run(parts.files.runs.write(HOME, HOME_FILES.recovered, JSON.stringify({ at })));
      const driven = drive(parts);
      await driven.tick();
      expect(seen.order).toStrictEqual(held ? ['hold', 'recover'] : ['recover']);
      expect(seen.held?.size).toBe(held ? 1 : 0);
      expect(recoveredIn(parts)).toBeGreaterThanOrEqual(SAMPLE_TIME);
      const first = recoveredIn(parts);
      await driven.until(() => recoveredIn(parts) !== first, 30);
      expect(recoveredIn(parts) - first).toBeGreaterThanOrEqual(RECOVERED_EVERY_MS);
    }
  });

  it('[RSM-72] starts that crash after the hold do not hold for ever: a missing, broken or later time is set to now one time (exceptional)', async () => {
    for (const text of [undefined, 'broken', JSON.stringify({ at: SAMPLE_TIME + 1 })]) {
      const seen: Seen = { order: [], housekeeping: [], held: undefined };
      const parts = build(
        { ...stepsFor(seen), ensureSlots: () => op('crash')(async () => Promise.race<never>([])) },
        sampleState({ slots: [sampleSlot()] }),
      );
      if (text !== undefined) await run(parts.files.runs.write(HOME, HOME_FILES.recovered, text));
      await drive(parts).tick();
      expect(recoveredIn(parts)).toBe(SAMPLE_TIME);
      await parts.clock.advance(LEASE_MS);
      await drive(parts).tick();
      expect(seen.order).toStrictEqual(['hold']);
      expect(recoveredIn(parts)).toBe(SAMPLE_TIME);
    }
  });

  it('[RSM-32] the resume file of the last start delays the housekeeping by 5 minutes and brings the pause back (valid)', async () => {
    const seen: Seen = { order: [], housekeeping: [], held: undefined };
    const state = sampleState({ slots: [sampleSlot()] });
    const parts = build(stepsFor(seen), state);
    const paused: unknown[] = [];
    const until = SAMPLE_TIME + 90_000;
    await run(parts.files.runs.write(HOME, HOME_FILES.resume, resumeText(state.startId, until)));
    const tracker = { ...parts.tracker, pauseUntil: (ends: unknown) => void paused.push(ends) };
    const driven = drive({ ...parts, deps: { ...parts.deps, tracker: () => tracker } });
    await driven.tick();
    expect(paused).toStrictEqual([{ core: until }]);
    expect(seen.housekeeping).toStrictEqual([]);
    expect(
      parts.log.events.find((event) => event.event === 'resume-started')?.detail,
    ).toMatchObject({ downMs: 4_000, pausedMs: 90_000 });
    await driven.until(() => seen.housekeeping.length > 0, 30);
    const [first = 0] = seen.housekeeping;
    expect(first - SAMPLE_TIME).toBeGreaterThanOrEqual(RESUME_HOUSEKEEPING_MS);
    expect(first - SAMPLE_TIME).toBeLessThanOrEqual(RESUME_HOUSEKEEPING_MS + 2 * TICK_MS);
  });

  it('[RSM-33] a resume file of another start, a broken one and no file change nothing (invalid)', async () => {
    for (const text of [resumeText('another start', SAMPLE_TIME + 1), 'broken', undefined]) {
      const seen: Seen = { order: [], housekeeping: [], held: undefined };
      const parts = build(stepsFor(seen), sampleState({ slots: [sampleSlot()] }));
      if (text !== undefined) await run(parts.files.runs.write(HOME, HOME_FILES.resume, text));
      await drive(parts).tick();
      expect(seen.housekeeping).toHaveLength(1);
      expect(parts.log.events.map((event) => event.event)).not.toContain('resume-started');
    }
  });
});
