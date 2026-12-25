import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import type { SendOutcome } from '@better-effect/zf-sessions';
import type { StateError } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { patchSlot } from '@better-effect/zf-state';
import type { TestDeps } from './support/context.ts';
import { build, drive, endsOnce } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const launched = () => sampleSlot({ phase: 'launched', run: sampleRun() });

describe('loop drain: unit tests generated from this BDD description: Given a run that is launched, When a drain starts, Then the loop keeps driving that run to running, so the drain ends when the order of the run was sent, and a stop now starts no task for it', () => {
  it('[ADLP-26] a drain drives a launched run whose first send waited: the next tick sends again, the run reaches running, is finished, and the drain ends (exceptional)', async () => {
    let sends = 0;
    let finished = 0;
    const parts: TestDeps = build(
      {
        sendOrder: () =>
          op<{ errors: StateError }>('send-twice')(async (task) => {
            sends += 1;
            if (sends === 1)
              return { kind: 'waiting' as const, why: 'not ready' } satisfies SendOutcome;
            await task.use(
              patchSlot(parts.cell, 'mbp-worker-1', (slot) => ({ ...slot, phase: 'running' })),
            );
            return { kind: 'started' as const, beat: true as const } satisfies SendOutcome;
          }),
        drain: () =>
          done(parts.cell.get().slots.some((slot) => slot.run !== null) ? 'running' : 'empty'),
        watchSlot: endsOnce(),
        finishRun: () =>
          op<{ errors: StateError }>('finish-and-free')(async (task) => {
            finished += 1;
            await task.use(
              patchSlot(parts.cell, 'mbp-worker-1', (slot) => ({
                ...slot,
                phase: 'free',
                run: null,
              })),
            );
            return {
              kind: 'finished' as const,
              summary: {
                slot: 'mbp-worker-1',
                issue: 3562,
                state: 'plan',
                outcome: 'completed' as const,
                minutes: 3,
                tokens: undefined,
              },
              runDir: '/work/effect/.git/scratch/run-1',
              fatal: undefined,
            };
          }),
      },
      sampleState({ slots: [launched()] }),
    );
    parts.signals.send('SIGINT');
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(sends).toBe(2);
    expect(finished).toBe(1);
    expect(driven.end()?.reason).toBe('drain');
    const { runId, issue, state } = sampleRun();
    const ofSlot = parts.log.events.filter((event) => event.runId === runId);
    expect(ofSlot.map((event) => event.event)).toContain('run-started');
    for (const event of ofSlot) expect(event).toMatchObject({ issue, state });
  });

  it('[ADLP-27] a stop now still starts no task for a launched run (valid)', async () => {
    let sends = 0;
    const parts = build(
      {
        sendOrder: () => {
          sends += 1;
          return done({ kind: 'waiting' as const, why: 'not ready' });
        },
        stopNow: () => done({ exit: 130, live: [] }),
      },
      sampleState({ slots: [launched()] }),
    );
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(sends).toBe(0);
    expect(driven.end()?.reason).toBe('now');
  });
});
