import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { HOME_FILES, TICK_MS } from '@better-effect/zf-model';
import { sampleSlot, sampleState, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { RESUME_HOUSEKEEPING_MS } from '../src/loop-hold.ts';
import type { Steps } from '../src/steps.ts';
import { build, drive } from './support/drive.ts';
import { QUIET_REPORT, done } from './support/quiet-steps.ts';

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

function resumeText(startID: string, pausedUntil: number): string {
  return JSON.stringify({ startId: startID, at: SAMPLE_TIME - 4_000, pausedUntil, queue: [] });
}

describe('loop hold at start: unit tests generated from this BDD description: Given the state file of an earlier start, When the runner starts, Then it holds the claims before every other step and gives the held slots to the recovery (RSM-31); When the resume file belongs to the last start, Then the tracker pause goes on and the first housekeeping waits 5 minutes (RSM-32); When there is no resume file or it belongs to another start, Then the start is a normal start (RSM-33)', () => {
  it('[RSM-31] the hold is the first step, and the recovery gets the held slots (valid)', async () => {
    const seen: Seen = { order: [], housekeeping: [], held: undefined };
    const parts = build(stepsFor(seen), sampleState({ slots: [sampleSlot()] }));
    await drive(parts).tick();
    expect(parts.steps.calls[0]).toBe('holdAll');
    expect(seen.order).toStrictEqual(['hold', 'recover']);
    expect(seen.held).toBe(HELD);
  });

  it('[RSM-32] the resume file of the last start delays the housekeeping by 5 minutes and brings the pause back (valid)', async () => {
    const seen: Seen = { order: [], housekeeping: [], held: undefined };
    const state = sampleState({ slots: [sampleSlot()] });
    const parts = build(stepsFor(seen), state);
    const paused: number[] = [];
    const until = SAMPLE_TIME + 90_000;
    await run(parts.files.runs.write(HOME, HOME_FILES.resume, resumeText(state.startId, until)));
    const tracker = { ...parts.tracker, pauseUntil: (at: number) => void paused.push(at) };
    const driven = drive({ ...parts, deps: { ...parts.deps, tracker: () => tracker } });
    await driven.tick();
    expect(paused).toStrictEqual([until]);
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
