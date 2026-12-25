import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import type { BudgetLevel } from '@better-effect/zf-ports';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { Steps } from '../src/steps.ts';
import { TICK_MS } from '@better-effect/zf-model';
import { build, claimOnce, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

type ClaimInput = Parameters<Steps['claimForFreeSlots']>[0];
const EMPTY = { claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined };

describe('loop claim: unit tests generated from this BDD description: Given a claim step that is slow or fails, When the loop ticks, Then the claim runs as a task beside the tick, so a signal and the other slots never wait for it, a claimed slot is prepared once, and the step gets a keep-going check that turns false at a signal or after five minutes', () => {
  it('[ADLP-35] a claim step that takes ten minutes does not delay a signal: the drain starts at the next tick (exceptional)', async () => {
    const applied: number[] = [];
    const parts = build({
      claimForFreeSlots: () =>
        op('slow-claim')(async (task) => {
          await parts.deps.clock.sleep(10 * 60_000, { signal: task.signal });
          return EMPTY;
        }),
      applyStop: () => {
        applied.push(parts.clock.now());
        return done(undefined);
      },
    });
    const driven = drive(parts);
    await driven.tick();
    const sentAt = parts.clock.now();
    parts.signals.send('SIGINT');
    expect(await driven.until(() => applied.length > 0, 3)).toBe(true);
    expect((applied[0] ?? 0) - sentAt).toBeLessThanOrEqual(TICK_MS);
    expect(driven.end() !== undefined || applied.length > 0).toBe(true);
    await driven.until(() => driven.end() !== undefined, 40);
  });

  it('[ADLP-36] a claimed slot gets one prepare with the claim of the claim task, not a second one from the slot task (valid)', async () => {
    const prepared: Claimed[] = [];
    const claim = sampleClaimed();
    const parts = build({
      claimForFreeSlots: claimOnce(claim),
      prepareOrder: (input) => {
        prepared.push(input.claimed);
        return done({ kind: 'stopped' as const, worktree: undefined });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => prepared.length > 0)).toBe(true);
    await driven.tick();
    await driven.tick();
    expect(prepared).toStrictEqual([claim]);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-37] the claim step gets keepGoing, which turns false at a signal or after five minutes (valid, invalid)', async () => {
    const seen: ClaimInput['keepGoing'][] = [];
    const parts = build({
      claimForFreeSlots: (input) => {
        seen.push(input.keepGoing);
        return done(EMPTY);
      },
    });
    const driven = drive(parts);
    await driven.until(() => seen.length > 0, 3);
    const first = seen[0];
    expect(first?.()).toBe(true);
    await parts.clock.advance(300_000);
    expect(first?.()).toBe(false);
    await driven.until(() => seen.length > 1, 3);
    const second = seen.at(-1);
    expect(second?.()).toBe(true);
    parts.signals.send('SIGINT');
    expect(second?.()).toBe(false);
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-38] a failed claim task with a healthy state warns once and the next tick claims again (exceptional)', async () => {
    let calls = 0;
    const parts = build({
      claimForFreeSlots: () => {
        calls += 1;
        return calls === 1
          ? op<{ errors: StateError }>('claim-broken')(async (task) =>
              Promise.resolve(
                task.fail(new StateError({ message: 'board is odd', file: 'x', problems: ['x'] })),
              ),
            )
          : done(EMPTY);
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => calls >= 2)).toBe(true);
    expect(
      parts.log.warnings.filter((line) => line.includes('the claim step failed')),
    ).toStrictEqual(['contribute: the claim step failed: board is odd']);
    expect(parts.log.events.some((event) => event.event === 'claim-tick-failed')).toBe(true);
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-44] a slot that the claim step resumed gets one beat from the claim task, and the slot task adds no second one (valid)', async () => {
    let starts = 0;
    const parts = build(
      {
        claimForFreeSlots: () => done({ ...EMPTY, resumed: ['mbp-worker-1'] }),
        startBeat: () => {
          starts += 1;
          return {
            beatNow: () => done({ kind: 'stopped' as const }),
            hold: (work) => work,
            ownership: () => 'verified' as const,
            stop: () => undefined,
          };
        },
      },
      sampleState({ slots: [sampleSlot({ phase: 'claimed', run: sampleRun() })] }),
    );
    const driven = drive(parts);
    await driven.tick();
    await driven.tick();
    expect(starts).toBe(1);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});

describe('new claims and the gh budget: unit tests generated from this BDD description: Given the budget level that the tracker reports, When the loop starts its claim step, Then a level of no-claims or first-only asks the step to resume only, a level of ok or slow and a tracker with no budget let it claim', () => {
  const askedAt = async (level: BudgetLevel | undefined): Promise<boolean | undefined> => {
    const seen: ClaimInput[] = [];
    const parts = build({
      claimForFreeSlots: (input) => {
        seen.push(input);
        return done(EMPTY);
      },
    });
    const budget = { limit: 5000, remaining: 9, resetAt: 9_999_999_999_999, low: true };
    const deps =
      level === undefined
        ? parts.deps
        : {
            ...parts.deps,
            tracker: (repository: string, trusted: readonly string[]) => ({
              ...parts.deps.tracker(repository, trusted),
              budget: () => ({ ...budget, level }),
            }),
          };
    const driven = drive({ ...parts, deps });
    await driven.until(() => seen.length > 0, 3);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
    return seen[0]?.resumeOnly;
  };

  it('[ADLP-60] a budget kept for the running work holds the new claims (valid)', async () => {
    expect(await askedAt('no-claims')).toBe(true);
    expect(await askedAt('first-only')).toBe(true);
  });

  it('[ADLP-61] a healthy or slow budget lets the step claim (invalid)', async () => {
    expect(await askedAt('ok')).toBe(false);
    expect(await askedAt('slow')).toBe(false);
  });

  it('[ADLP-62] a tracker that knows no budget lets the step claim (exceptional)', async () => {
    expect(await askedAt(undefined)).toBe(false);
  });
});
