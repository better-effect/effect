import { op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError } from '@better-effect/zf-model';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import type { Steps } from '../src/steps.ts';
import { build, claimOnce, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

type WarmInput = Parameters<Steps['warmStart']>[0];

function stop(parts: ReturnType<typeof build>): void {
  parts.signals.send('SIGINT');
  parts.signals.send('SIGINT');
}

describe('warm start in the prepare: unit tests generated from this BDD description: Given a claimed slot, When the order of the new run is prepared, Then the early clear ends first and the warm start of the harness runs after it while the prepare is still running, a warm start that skips changes nothing in the flow of the order, a warm start that fails with a state error does not stop the prepare, a prepare that fails after a warm start ends the run through the finish step (ADHW-01 to ADHW-04)', () => {
  it('[ADHW-01] the clear runs first and the warm start runs after it while the prepare is still running (valid)', async () => {
    const claim = sampleClaimed();
    const calls: string[] = [];
    const seen: WarmInput[] = [];
    const parts = build({
      claimForFreeSlots: claimOnce(claim),
      clearIfUsed: () => {
        calls.push('clear');
        return done('kept' as const);
      },
      warmStart: (input) => {
        calls.push('warm');
        seen.push(input);
        return done('started' as const);
      },
      prepareOrder: () =>
        op('slow-prepare')(async (task) => {
          calls.push('prepare');
          await parts.deps.clock.sleep(30_000, { signal: task.signal });
          return { kind: 'stopped' as const, worktree: undefined };
        }),
    });
    const driven = drive(parts);
    expect(await driven.until(() => calls.includes('warm'))).toBe(true);
    expect(calls.indexOf('clear')).toBeLessThan(calls.indexOf('warm'));
    expect(calls).toContain('prepare');
    expect(seen.map((input) => input.slot)).toStrictEqual([claim.slot]);
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADHW-02] a warm start that skips leaves the prepare and the loop as they were (valid)', async () => {
    let warmed = 0;
    let prepared = 0;
    const parts = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      warmStart: () => {
        warmed += 1;
        return done('skipped' as const);
      },
      prepareOrder: () => {
        prepared += 1;
        return done({ kind: 'stopped' as const, worktree: undefined });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => prepared > 0)).toBe(true);
    await driven.tick();
    expect(driven.failure()).toBeUndefined();
    expect(warmed).toBe(1);
    expect(prepared).toBe(1);
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADHW-03] a warm start that fails with a state error does not stop the prepare (exceptional)', async () => {
    let prepared = false;
    const parts = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      warmStart: () =>
        op<{ errors: StateError }>('broken-warm')(async (task) =>
          Promise.resolve(
            task.fail(new StateError({ message: 'warm broke', file: 'x', problems: ['x'] })),
          ),
        ),
      prepareOrder: () => {
        prepared = true;
        return done({ kind: 'stopped' as const, worktree: undefined });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => prepared)).toBe(true);
    await driven.tick();
    expect(driven.failure()).toBeUndefined();
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADHW-04] a prepare that fails after a warm start ends the run through the finish step (invalid)', async () => {
    const order: string[] = [];
    const parts = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      warmStart: () => {
        order.push('warm');
        return done('started' as const);
      },
      prepareOrder: () =>
        op('failing-prepare')(async (task) => {
          await parts.deps.clock.sleep(5_000, { signal: task.signal });
          order.push('prepare-failed');
          return {
            kind: 'failed' as const,
            cause: 'run-folder-unwritable',
            detail: 'disk',
            worktree: undefined,
          };
        }),
      finishRun: () => {
        order.push('finish');
        return done({ kind: 'no-run' as const });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => order.includes('finish'))).toBe(true);
    expect(order.indexOf('warm')).toBeLessThan(order.indexOf('prepare-failed'));
    expect(order.indexOf('prepare-failed')).toBeLessThan(order.indexOf('finish'));
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });
});
