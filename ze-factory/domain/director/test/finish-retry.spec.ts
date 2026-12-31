import { describe, expect, it } from '@rstest/core';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { clearFinishWait, finishWaitOver, noteFinishWait } from '../src/finish-retry.ts';
import { newMemory } from '../src/loop-context.ts';
import type { FinishResult } from '../src/steps.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { drive, TEXTS } from './support/drive.ts';
import { testDeps } from './support/context.ts';

const SLOT = 'mbp-worker-1';
const SECOND = 1000;
const WAITING: FinishResult = { kind: 'wait', why: 'the owner is unknown' };

describe('finish retry: unit tests generated from this BDD description: Given a finishing slot whose finish answers wait, When the loop ticks again and again, Then the slot waits 30 seconds, then 60, then doubling up to five minutes before the finish runs again, a finish that answers anything else clears the wait, a slot with no note is always due (ADFW-04), and a wait whose end the tracker named does not grow the backoff (ADFW-05), and the named end is the time of the next try, whatever the backoff grew to before (ADFW-06, ADFW-07)', () => {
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

  it('[ADFW-05] a wait with a named time does not grow the backoff, so the finish runs again at that time (valid)', () => {
    const memory = newMemory();
    for (let each = 0; each < 6; each += 1) noteFinishWait(memory, SLOT, 0, 90 * SECOND);
    expect(memory.finishRetry.get(SLOT)).toStrictEqual({ at: 90 * SECOND, wait: 30 * SECOND });
    noteFinishWait(memory, SLOT, 0);
    expect(memory.finishRetry.get(SLOT)?.wait).toBe(60 * SECOND);
  });

  it('[ADFW-06] a named end that is nearer than the grown backoff is used as it is, and the backoff stays (valid)', () => {
    const memory = newMemory();
    for (let each = 0; each < 6; each += 1) noteFinishWait(memory, SLOT, 0);
    noteFinishWait(memory, SLOT, 0, 5 * SECOND);
    expect(memory.finishRetry.get(SLOT)).toStrictEqual({ at: 5 * SECOND, wait: 300 * SECOND });
  });

  it('[ADFW-07] a named end that is over already makes the slot due at once (exceptional)', () => {
    const memory = newMemory();
    noteFinishWait(memory, SLOT, 0);
    noteFinishWait(memory, SLOT, 10 * SECOND, 9 * SECOND);
    expect(finishWaitOver(memory, SLOT, 10 * SECOND)).toBe(true);
  });
});
