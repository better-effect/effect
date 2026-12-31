import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import type { Claimed } from '@better-effect/zf-claims';
import type { Steps } from '../src/steps.ts';
import { build, drive } from './support/drive.ts';
import { done, QUIET_REPORT } from './support/quiet-steps.ts';

type ClaimInput = Parameters<Steps['claimForFreeSlots']>[0];

const NEVER = op('cleanup-never-ends')(async () => Promise.withResolvers<never>().promise);
const EMPTY = { claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined };

function timingOf(parts: ReturnType<typeof build>, step: string): number | undefined {
  const found = parts.log.events.find(
    (event) => event.event === 'start-timing' && event.detail?.['step'] === step,
  );
  const ms = found?.detail?.['ms'];
  return typeof ms === 'number' ? ms : undefined;
}

function brokenCleanup(): ReturnType<Steps['housekeeping']> {
  return op<{ errors: StateError }>('cleanup-broken')(async (task) =>
    Promise.resolve(
      task.fail(new StateError({ message: 'git broke', file: 'x', problems: ['x'] })),
    ),
  );
}

describe('start in parallel: unit tests generated from this BDD description: Given a director that starts with worktrees to clean up, When the loop starts, Then the cleanup pass runs beside the loop and the first claim and the prepare of the claimed slot never wait for it, a slot that is claimed is prepared at once and does not wait for the slots after it, a cleanup that fails or stops is logged once and the loop goes on, and the events start-timing show the time from the start to the first claim and to the end of the first cleanup pass (ADPA-01 to ADPA-05)', () => {
  it('[ADPA-01] the first claim and its prepare happen while the first cleanup pass still runs, and the first pass starts at the first tick (valid)', async () => {
    let cleanups = 0;
    const prepared: Claimed[] = [];
    const claim = sampleClaimed();
    const parts = build({
      housekeeping: () => {
        cleanups += 1;
        return NEVER;
      },
      claimForFreeSlots: (() => {
        let given = false;
        return () => {
          const claimed = given ? [] : [claim];
          given = true;
          return done({ ...EMPTY, claimed });
        };
      })(),
      prepareOrder: (input) => {
        prepared.push(input.claimed);
        return done({ kind: 'stopped' as const, worktree: undefined });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => prepared.length > 0, 6)).toBe(true);
    expect(cleanups).toBe(1);
    expect(parts.log.events.some((event) => event.event === 'housekeeping')).toBe(false);
    expect(timingOf(parts, 'first-claim')).toBeDefined();
    expect(timingOf(parts, 'first-cleanup')).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined, 40);
  });

  it('[ADPA-02] a slot that is claimed is prepared before the claim step goes on to the next slot, and only once (valid)', async () => {
    const prepared: Claimed[] = [];
    const order: string[] = [];
    const claim = sampleClaimed();
    const { promise: gate, resolve: release } = Promise.withResolvers<undefined>();
    const parts = build({
      claimForFreeSlots: (() => {
        let given = false;
        return (input: ClaimInput) => {
          if (given) return done(EMPTY);
          given = true;
          return op('claim-two-slots')(async () => {
            input.onClaimed?.(claim);
            order.push('first-slot-claimed');
            await gate;
            order.push('claim-step-ends');
            return { ...EMPTY, claimed: [claim] };
          });
        };
      })(),
      prepareOrder: (input) => {
        order.push('prepare');
        prepared.push(input.claimed);
        return done({ kind: 'stopped' as const, worktree: undefined });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => prepared.length > 0, 6)).toBe(true);
    expect(order).toStrictEqual(['first-slot-claimed', 'prepare']);
    release(undefined);
    await driven.until(() => order.includes('claim-step-ends'), 6);
    await driven.tick();
    expect(prepared).toStrictEqual([claim]);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined, 40);
  });

  it('[ADPA-03] the cleanup pass reports its own end with the time since the start and whether it worked, once (valid)', async () => {
    const parts = build({ housekeeping: () => done(QUIET_REPORT) });
    const driven = drive(parts);
    expect(await driven.until(() => timingOf(parts, 'first-cleanup') !== undefined, 6)).toBe(true);
    const first = parts.log.events.find(
      (event) => event.event === 'start-timing' && event.detail?.['step'] === 'first-cleanup',
    );
    expect(first?.detail?.['ok']).toBe(true);
    await parts.clock.advance(11 * 60_000);
    await driven.tick();
    expect(
      parts.log.events
        .filter((event) => event.event === 'start-timing')
        .map((e) => e.detail?.['step']),
    ).toStrictEqual(['adoption-checked', 'director-ready', 'walk-started', 'first-cleanup']);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined, 40);
  });

  it('[ADPA-04] a cleanup pass that fails is logged once however many passes fail, and the claims go on (exceptional)', async () => {
    let claims = 0;
    const parts = build({
      housekeeping: () => brokenCleanup(),
      claimForFreeSlots: () => {
        claims += 1;
        return done(EMPTY);
      },
    });
    const driven = drive(parts);
    await driven.until(() => claims > 1, 6);
    for (let pass = 0; pass < 3; pass += 1) {
      await parts.clock.advance(11 * 60_000);
      await driven.tick();
    }
    expect(parts.log.events.filter((event) => event.event === 'housekeeping-failed')).toHaveLength(
      1,
    );
    expect(timingOf(parts, 'first-cleanup')).toBeDefined();
    const timing = parts.log.events.find(
      (event) => event.event === 'start-timing' && event.detail?.['step'] === 'first-cleanup',
    );
    expect(timing?.detail?.['ok']).toBe(false);
    expect(claims).toBeGreaterThan(1);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined, 40);
  });

  it('[ADPA-05] a stop at the start ends the loop although the cleanup pass never ends (exceptional)', async () => {
    const parts = build({ housekeeping: () => NEVER });
    const driven = drive(parts);
    await driven.tick();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined, 60)).toBe(true);
  });
});
