import { describe, expect, it } from '@rstest/core';
import type { RunRecord, SlotPhase } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

interface Counted {
  readonly started: number;
  readonly beaten: number;
  readonly finished: number;
}

async function counted(run: Partial<RunRecord>, beatFails = false): Promise<Counted> {
  const seen = { started: 0, beaten: 0, finished: 0 };
  const phase: SlotPhase = 'finishing';
  const parts = build(
    {
      startBeat: () => {
        seen.started += 1;
        return {
          beatNow: () => {
            seen.beaten += 1;
            return done(
              beatFails
                ? { kind: 'unknown' as const, failures: 1 }
                : { kind: 'beaten' as const, leaseUntil: '2026-12-18T10:30:00Z' },
            );
          },
          hold: (work) => work,
          ownership: () => (beatFails ? 'unknown' : 'verified'),
          stop: () => undefined,
        };
      },
      finishRun: () => {
        seen.finished += 1;
        return done({ kind: 'wait', why: 'gates queued' });
      },
    },
    sampleState({ slots: [sampleSlot({ phase, run: sampleRun(run) })] }),
  );
  const driven = drive(parts);
  await driven.tick();
  await driven.tick();
  return seen;
}

describe('beat of a recovered finishing run: unit tests generated from this BDD description: Given a slot in the phase finishing with no beat, When the slot task starts, Then it starts one beat and beats at once before the finish goes on (RSM-07); When the ending is stored or the claim is released, Then it starts none (RSM-08); When the first beat fails, Then the finish still goes on (RSM-09)', () => {
  it('[RSM-07] a finishing run with an open claim gets one beat, once (valid)', async () => {
    const seen = await counted({ claimCommentId: 100 });
    expect(seen.started).toBe(1);
    expect(seen.beaten).toBe(1);
    expect(seen.finished).toBeGreaterThan(0);
  });

  it('[RSM-08] a stored ending, a done release or a missing claim comment gets no beat (invalid)', async () => {
    const { finish } = sampleRun();
    const stored = await counted({ claimCommentId: 100, outcome: 'failed' });
    const released = await counted({ claimCommentId: 100, finish: { ...finish, released: true } });
    const unclaimed = await counted({ claimCommentId: null });
    expect([stored.started, released.started, unclaimed.started]).toStrictEqual([0, 0, 0]);
    expect(stored.finished).toBeGreaterThan(0);
  });

  it('[RSM-09] a first beat that fails does not stop the finish (exceptional)', async () => {
    const seen = await counted({ claimCommentId: 100 }, true);
    expect(seen.started).toBe(1);
    expect(seen.finished).toBeGreaterThan(0);
  });
});
