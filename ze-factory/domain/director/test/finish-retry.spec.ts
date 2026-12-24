import { describe, expect, it } from '@rstest/core';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { BeatHandle } from '@better-effect/zf-claims';
import {
  clearFinishWait,
  finishWaitOver,
  finishWokenBy,
  noteFinishWait,
} from '../src/finish-retry.ts';
import { newMemory } from '../src/loop-context.ts';
import type { LoopMemory } from '../src/loop-context.ts';
import type { FinishResult } from '../src/steps.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { drive, TEXTS } from './support/drive.ts';
import { testDeps } from './support/context.ts';

const SLOT = 'mbp-worker-1';
const SECOND = 1000;
const WAITING: FinishResult = { kind: 'wait', why: 'the owner is unknown' };

type BeatStatus = ReturnType<BeatHandle['ownership']>;

function beatOf(memory: LoopMemory, status: BeatStatus): { status: BeatStatus } {
  const beat = { status };
  memory.beats.set(SLOT, {
    beatNow: () => done({ kind: 'unknown', failures: 1 } as const),
    ownership: () => beat.status,
    stop: () => undefined,
  });
  return beat;
}

describe('finish retry: unit tests generated from this BDD description: Given a finishing slot whose finish answers wait, When the loop ticks again and again, Then the slot waits 30 seconds, then 60, then doubling up to five minutes before the finish runs again, a finish that answers anything else clears the wait, and a slot with no note is always due (ADFW-04)', () => {
  it('[ADFW-01] the waits double from 30 seconds to five minutes and stay there (valid)', () => {
    const memory = newMemory();
    const gaps: number[] = [];
    for (let each = 0; each < 7; each += 1) {
      noteFinishWait(memory, SLOT, 0);
      gaps.push((memory.finishRetry.get(SLOT)?.at ?? 0) / SECOND);
    }
    expect(gaps).toStrictEqual([30, 60, 120, 240, 300, 300, 300]);
  });

  it('[ADFW-02] a slot is due when it has no note, when the time is over, and not before (valid, invalid)', () => {
    const memory = newMemory();
    expect(finishWaitOver(memory, SLOT, 5)).toBe(true);
    noteFinishWait(memory, SLOT, 1000);
    expect(finishWaitOver(memory, SLOT, 1000 + 29 * SECOND)).toBe(false);
    expect(finishWaitOver(memory, SLOT, 1000 + 30 * SECOND)).toBe(true);
    expect(finishWaitOver(memory, 'another-slot', 1000)).toBe(true);
  });

  it('[ADFW-03] clearing a note makes the slot due at once, and clearing a slot with no note changes nothing (valid, exceptional)', () => {
    const memory = newMemory();
    noteFinishWait(memory, SLOT, 0);
    clearFinishWait(memory, SLOT);
    expect(finishWaitOver(memory, SLOT, 0)).toBe(true);
    clearFinishWait(memory, SLOT);
    expect(memory.finishRetry.size).toBe(0);
  });

  it('[ADFW-04] a finishing slot whose finish answers wait runs the finish a few times in ten minutes, not at every tick (valid)', async () => {
    const parts = testDeps({
      steps: { ...quietSteps(), finishRun: () => done(WAITING) },
      texts: TEXTS,
      state: sampleState({ slots: [sampleSlot({ phase: 'finishing', run: sampleRun() })] }),
    });
    const driven = drive(parts);
    await driven.until(() => false, 40);
    const calls = parts.steps.calls.filter((call) => call === 'finishRun').length;
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(calls).toBeLessThanOrEqual(6);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADFW-05] a wait ends early when the beat reads the owner again after it was unknown, once and not before 30 seconds of the wait, and a beat that saw the owner all the time ends no wait (valid, invalid, boundary)', () => {
    const memory = newMemory();
    const beat = beatOf(memory, 'unknown');
    noteFinishWait(memory, SLOT, 0);
    noteFinishWait(memory, SLOT, 30 * SECOND);
    expect(finishWaitOver(memory, SLOT, 31 * SECOND)).toBe(false);
    beat.status = 'verified';
    expect(finishWokenBy(memory, SLOT, 60 * SECOND - 1)).toBeUndefined();
    expect(finishWokenBy(memory, SLOT, 60 * SECOND)).toBe('own');
    expect(finishWaitOver(memory, SLOT, 60 * SECOND)).toBe(true);
    const steady = newMemory();
    beatOf(steady, 'verified');
    noteFinishWait(steady, SLOT, 0);
    noteFinishWait(steady, SLOT, 30 * SECOND);
    expect(finishWokenBy(steady, SLOT, 70 * SECOND)).toBeUndefined();
    expect(finishWaitOver(steady, SLOT, 70 * SECOND)).toBe(false);
  });

  it('[ADFW-08] [regression] a beat that flaps between unknown and verified wakes one wait chain at most once: after the wake the waits run their full time, and a finish that answers anything else starts a new chain (invalid, valid)', () => {
    const memory = newMemory();
    const beat = beatOf(memory, 'unknown');
    noteFinishWait(memory, SLOT, 0);
    noteFinishWait(memory, SLOT, 30 * SECOND);
    beat.status = 'verified';
    expect(finishWokenBy(memory, SLOT, 61 * SECOND)).toBe('own');
    beat.status = 'unknown';
    noteFinishWait(memory, SLOT, 61 * SECOND);
    expect(memory.finishRetry.get(SLOT)?.woken).toBe(true);
    beat.status = 'verified';
    expect(finishWokenBy(memory, SLOT, 100 * SECOND)).toBeUndefined();
    expect(finishWaitOver(memory, SLOT, 61 * SECOND + 120 * SECOND - 1)).toBe(false);
    expect(finishWaitOver(memory, SLOT, 61 * SECOND + 120 * SECOND)).toBe(true);
    noteFinishWait(memory, SLOT, 181 * SECOND);
    expect(memory.finishRetry.get(SLOT)?.woken).toBe(true);
    clearFinishWait(memory, SLOT);
    noteFinishWait(memory, SLOT, 200 * SECOND);
    expect(memory.finishRetry.get(SLOT)?.woken).toBe(false);
  });

  it('[ADFW-06] a wait with a reset time of the tracker does not end before that time, also when the beat reads the owner again (invalid, boundary)', () => {
    const memory = newMemory();
    const beat = beatOf(memory, 'unknown');
    noteFinishWait(memory, SLOT, 0, 50 * SECOND);
    beat.status = 'verified';
    expect(finishWaitOver(memory, SLOT, 50 * SECOND - 1)).toBe(false);
    expect(finishWaitOver(memory, SLOT, 50 * SECOND)).toBe(true);
  });

  it('[ADFW-07] a wait ends early when the beat finds the claim lost, and a slot with no beat waits its full time (exceptional, invalid)', () => {
    const memory = newMemory();
    noteFinishWait(memory, 'no-beat', 0);
    expect(finishWaitOver(memory, 'no-beat', 29 * SECOND)).toBe(false);
    const beat = beatOf(memory, 'verified');
    noteFinishWait(memory, SLOT, 0);
    noteFinishWait(memory, SLOT, 30 * SECOND);
    beat.status = 'lost';
    expect(finishWokenBy(memory, SLOT, 59 * SECOND)).toBeUndefined();
    expect(finishWokenBy(memory, SLOT, 60 * SECOND)).toBe('lost');
    expect(finishWokenBy(memory, SLOT, 90 * SECOND)).toBeUndefined();
    expect(finishWaitOver(memory, SLOT, 90 * SECOND)).toBe(true);
  });
});
