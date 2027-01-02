import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { BEAT_EVERY_MS, KILL_GRACE_MS } from '@better-effect/zf-model';
import type { SlotRecord } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { SETTLE_LIMIT_MS } from '../src/loop-run.ts';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const ordered = (): SlotRecord => sampleSlot({ phase: 'ordered', run: sampleRun() });
function never(): void {
  return undefined;
}

const END_WAIT_MS = KILL_GRACE_MS + 600;

describe('loop bounds: unit tests generated from this BDD description: Given tasks of slots that never end, When the runner ends, Then it waits for them at most 30 seconds, aborts the rest, waits the kill grace and logs the keys that are left, and it stops the start beat before the end line', () => {
  it('[ADLP-24] the end waits for the live tasks at most 30 seconds, then aborts them, waits for the grace and logs tasks-left with their keys (exceptional)', async () => {
    const endedAt: number[] = [];
    let stoppedAt = 0;
    const parts = build(
      {
        sendOrder: () => op('stuck-send')(async () => new Promise<never>(never)),
        stopNow: () => {
          stoppedAt = parts.clock.now();
          return done({ exit: undefined, live: [] });
        },
        endAll: () => {
          endedAt.push(parts.clock.now());
          return done({ exit: 0, endPosted: true, lines: ['ended'] });
        },
      },
      sampleState({ slots: [ordered()] }),
    );
    const driven = drive(parts);
    await driven.until(() => parts.steps.calls.includes('sendOrder'), 3);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => stoppedAt > 0, 3);
    const flush = async (): Promise<void> => {
      for (let count = 0; count < 6; count += 1) await parts.clock.advance(0);
    };
    await parts.clock.advance(SETTLE_LIMIT_MS - 1000 - (parts.clock.now() - stoppedAt));
    await flush();
    expect(endedAt).toStrictEqual([]);
    await parts.clock.advance(1000 + END_WAIT_MS);
    await flush();
    expect(endedAt).toStrictEqual([stoppedAt + SETTLE_LIMIT_MS + END_WAIT_MS]);
    expect(parts.log.events.find((event) => event.event === 'tasks-left')).toMatchObject({
      event: 'tasks-left',
      detail: { keys: ['mbp-worker-1'] },
    });
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
  });

  it('[ADLP-25] the end stops the start beat before the end line, so no beat edit lands after the END (exceptional)', async () => {
    const order: string[] = [];
    const parts = build({
      beatStartLine: () =>
        op('beat-in-flight')(async (task) => {
          order.push('beat-start');
          await new Promise<void>((resolve) => {
            task.signal.addEventListener('abort', () => {
              resolve();
            });
          });
          order.push('beat-aborted');
          return { kind: 'skipped' as const, why: 'no-start-comment' };
        }),
      endAll: () => {
        order.push('end');
        return done({ exit: 0, endPosted: true, lines: ['ended'] });
      },
    });
    const driven = drive(parts);
    await driven.tick();
    await parts.clock.advance(BEAT_EVERY_MS);
    for (let flush = 0; flush < 6; flush += 1) await parts.clock.advance(0);
    expect(order).toStrictEqual(['beat-start']);
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(order).toStrictEqual(['beat-start', 'beat-aborted', 'end']);
  });
});
