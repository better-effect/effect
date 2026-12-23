import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { ITEM_FAILURE_WINDOW_MS, TrackerError } from '@better-effect/zf-model';
import {
  sampleFlags,
  samplePlan,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { startStateOf } from '../src/loop-start.ts';
import { capsReached, stopKind } from '../src/stop.ts';
import { build, claimOnce, drive, TEXTS } from './support/drive.ts';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { testDeps } from './support/context.ts';
import { done, quietSteps } from './support/quiet-steps.ts';

const NOW = Date.UTC(2026, 11, 18, 12);

function previousState(): ReturnType<typeof sampleState> {
  return sampleState({
    slots: [
      sampleSlot({ slot: 'mbp-worker-1', runsDone: 5, run: null, phase: 'free' }),
      sampleSlot({ slot: 'mbp-worker-2', runsDone: 4, run: sampleRun(), phase: 'running' }),
    ],
  });
}

function startFrom(
  previous: ReturnType<typeof sampleState>,
  flags = sampleFlags(),
): ReturnType<typeof startStateOf> {
  return startStateOf({
    plan: samplePlan({ flags }),
    now: NOW,
    startSha: 'a',
    failureWindowMs: ITEM_FAILURE_WINDOW_MS,
    machine: 'mbp',
    prefix: 'mbp',
    previous,
  });
}

describe('loop runs: unit tests generated from this BDD description: Given the state file of an earlier start of the same clone, When a new start begins, Then each slot counts its runs from zero and a slot that keeps a run counts one, so --once and --max-items-per-slot count the runs of this start only', () => {
  it('[ADLP-14J] a new start counts the runs of each slot from zero, and a slot with a kept run counts it as one (valid)', () => {
    const kept = startFrom(previousState());
    expect(kept.slots.map((slot) => [slot.slot, slot.runsDone])).toStrictEqual([
      ['mbp-worker-1', 0],
      ['mbp-worker-2', 1],
    ]);
  });

  it('[ADST-46] --max-items-per-slot of a new start counts the runs of this start only, so the first tick reaches no cap (valid)', () => {
    const kept = startFrom(previousState(), sampleFlags({ maxItemsPerSlot: 1 }));
    expect(capsReached({ state: kept, now: NOW, fatal: undefined })).toBeUndefined();
  });

  it('[ADLP-40] --once on a second start of the same clone claims and prepares one item for the free slot before the end (valid)', async () => {
    const prepared: string[] = [];
    const parts = testDeps({
      steps: {
        ...quietSteps(),
        stopKind,
        capsReached,
        claimForFreeSlots: claimOnce(sampleClaimed()),
        prepareOrder: (input) => {
          prepared.push(input.claimed.slot);
          return done({ kind: 'stopped' as const, worktree: undefined });
        },
      },
      texts: TEXTS,
      state: previousState(),
      plan: { flags: sampleFlags({ once: true }) },
    });
    const driven = drive(parts);
    expect(await driven.until(() => prepared.length > 0, 6)).toBe(true);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
  });

  it('[ADLP-46] a start that replaces the state file of another main clone logs state-replaced with that clone (valid)', async () => {
    const other = sampleState({ mainClone: '/work/other', slots: [sampleSlot({ run: null })] });
    const parts = build({}, other);
    const driven = drive(parts);
    await driven.tick();
    expect(parts.log.events.find((event) => event.event === 'state-replaced')).toMatchObject({
      event: 'state-replaced',
      detail: { repository: other.repository, mainClone: '/work/other' },
    });
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-14K] a new start clears the comment ids of the sweep log and keeps its issue, so a crash before the START line closes no wrong start (exceptional)', () => {
    const previous = sampleState({
      sweepLog: { issue: 4242, startCommentId: 11, endCommentId: 12 },
    });
    const kept = startFrom(previous);
    expect(kept.sweepLog).toStrictEqual({ issue: 4242, startCommentId: null, endCommentId: null });
    const other = startStateOf({
      plan: samplePlan({ repository: 'other/repo' }),
      now: NOW,
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(other.sweepLog).toStrictEqual({ issue: 0, startCommentId: null, endCommentId: null });
  });

  it('[ADLP-43] a START line that fails for a tracker reason does not end the run: recovery runs, the event start-line-later is logged, and the line is posted at a later tick (exceptional)', async () => {
    let recovered = 0;
    let posts = 0;
    const parts = build({
      postStartLine: () => async () => {
        posts += 1;
        return Promise.resolve(
          posts === 1
            ? err(
                new TrackerError({
                  message: 'no GitHub token: nothing',
                  class: 'credentials-lost',
                  status: undefined,
                  write: true,
                }),
              )
            : ok(1),
        );
      },
      recoverAll: () => {
        recovered += 1;
        return done([]);
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => posts > 0, 4)).toBe(true);
    expect(driven.end()).toBeUndefined();
    expect(recovered).toBe(1);
    expect(parts.log.events.map((event) => event.event)).toContain('start-line-later');
    expect(await driven.until(() => posts > 1, 25)).toBe(true);
    expect(parts.log.events.map((event) => event.event)).toContain('start-line-posted-later');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
  });
});
