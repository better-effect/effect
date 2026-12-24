import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import type { EndReport } from '../src/steps.ts';
import { HURRY_END_MS } from '../src/loop-run.ts';
import { liveClaimLine } from '../src/stop-policy.ts';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const CLAIM = { issue: 7, ref: 'claim/red-7', leaseUntil: '2026-12-18T11:00:00Z' };

describe('loop hurry: unit tests generated from this BDD description: Given a stop now that a third signal cut short, When the end of the runner hangs, Then the runner ends within 20 seconds with 130 and names each unreleased claim, and the end step is told to hurry', () => {
  it('[ADLP-39] a third signal during a stop now ends the runner within 20 seconds with 130 and names each unreleased claim, with no new release try (exceptional)', async () => {
    const hurried: (boolean | undefined)[] = [];
    let stoppedAt = 0;
    const parts = build(
      {
        stopNow: () => {
          stoppedAt = parts.clock.now();
          return done({ exit: 130, live: [CLAIM] });
        },
        endAll: (input) => {
          hurried.push(input.hurry);
          return op('stuck-end')(async (task) => {
            await new Promise<void>((resolve) => {
              task.signal.addEventListener('abort', () => {
                resolve();
              });
            });
            return { exit: 0, endPosted: false, lines: [] } satisfies EndReport;
          });
        },
      },
      sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun() })] }),
    );
    const driven = drive(parts);
    await driven.tick();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => stoppedAt > 0, 3);
    const flush = async (): Promise<void> => {
      for (let count = 0; count < 6; count += 1) await parts.clock.advance(0);
    };
    await flush();
    await parts.clock.advance(HURRY_END_MS - 1000 - (parts.clock.now() - stoppedAt));
    await flush();
    expect(driven.end()).toBeUndefined();
    await parts.clock.advance(1000);
    await flush();
    expect(driven.end()).toMatchObject({ exit: 130, reason: 'now' });
    expect(driven.end()?.lines).toContain(liveClaimLine(CLAIM));
    expect(parts.clock.now() - stoppedAt).toBeLessThanOrEqual(HURRY_END_MS);
    expect(hurried).toStrictEqual([true]);
  });
});
