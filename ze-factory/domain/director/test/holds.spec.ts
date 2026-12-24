import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import {
  DEFAULT_TUNING,
  holdPolicyOf,
  isoOf,
  probeStarted,
  runEndClassOf,
  startedHold,
} from '@better-effect/zf-model';
import type { HoldCause, HoldRecord, HoldScope } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { SAMPLE_TIME, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { provesEnvironment, settleHalfOpen, quietHolds } from '../src/holds.ts';
import type { ProbeResult, Steps } from '../src/steps.ts';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const NOW = SAMPLE_TIME;
const MINUTE = 60_000;
const BREAKERS = DEFAULT_TUNING.breakers;
const EMPTY = { claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined };
const FAILED_PROBE: ProbeResult = Object.freeze({ kind: 'failed', evidence: 'the login fails' });

function record(scope: HoldScope, cause: HoldCause, patch: Partial<HoldRecord> = {}): HoldRecord {
  const [made] = startedHold([], {
    scope,
    cause,
    evidence: 'seed',
    now: NOW,
    policy: holdPolicyOf(BREAKERS, scope, cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, nextProbeAt: isoOf(NOW - MINUTE), ...patch };
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

function claims(into: number[]): Steps['claimForFreeSlots'] {
  return () => {
    into.push(1);
    return done(EMPTY);
  };
}

function probeBy(result: (call: number) => ProbeResult, seen: HoldRecord[]): Steps['probeHold'] {
  return (input) => {
    seen.push(input.record);
    return done(result(seen.length));
  };
}

describe('holds: unit tests generated from this BDD description: Given the holds of the state and a running loop, When a hold is due, Then the loop probes it once and lifts it when the probe passes, a failed probe doubles the wait, a probing half-open hold lets one claim go, a waiting runner hold stops every claim, a hold that is not due is left alone, and a half-open hold lifts or fails by the end of the run it let in', () => {
  it('[ADHD-01] a due tracker-down record calls probeHold once and is lifted when the probe passes (valid)', async () => {
    const seen: HoldRecord[] = [];
    const parts = build(
      { probeHold: probeBy(() => ({ kind: 'passed' }), seen) },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'tracker-down')] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => holdsOf(parts.cell.get()).length === 0, 6)).toBe(true);
    await driven.tick();
    expect(seen.map((each) => each.cause)).toStrictEqual(['tracker-down']);
    const lifted = parts.log.events.filter((event) => event.event === 'hold-lifted');
    expect(lifted).toHaveLength(1);
    await stopped(driven);
  });

  it('[ADHD-02] a failed probe gives attempt 2 with a longer wait and no second probe until it is due (valid)', async () => {
    const seen: HoldRecord[] = [];
    const parts = build(
      { probeHold: probeBy(() => ({ kind: 'failed', evidence: 'still down' }), seen) },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'tracker-down')] }),
    );
    const driven = drive(parts);
    await driven.until(() => seen.length > 0, 6);
    await driven.tick();
    await driven.tick();
    expect(seen).toHaveLength(1);
    const [after] = holdsOf(parts.cell.get());
    expect(after).toMatchObject({ attempt: 2, probing: false, evidence: 'still down' });
    expect(Date.parse(after?.nextProbeAt ?? '') - parts.clock.now()).toBeGreaterThan(MINUTE);
    await stopped(driven);
  });

  it('[ADHD-03] a half-open record becomes probing at its due time and lets a claim through (valid)', async () => {
    const claimed: number[] = [];
    const parts = build(
      { claimForFreeSlots: claims(claimed) },
      sampleState({
        slots: [sampleSlot()],
        holds: [record('runner', 'failed-runs')],
        counters: {
          runs: 0,
          prsOpened: 0,
          failedAt: [1, 2, 3].map((minutes) => isoOf(NOW - minutes * MINUTE)),
        },
      }),
      undefined,
      { restart: true },
    );
    const driven = drive(parts);
    expect(await driven.until(() => claimed.length > 0, 8)).toBe(true);
    expect(holdsOf(parts.cell.get())[0]).toMatchObject({ cause: 'failed-runs', probing: true });
    const probes = parts.log.events.filter((event) => event.event === 'hold-probe');
    expect(probes[0]?.detail).toMatchObject({ kind: 'half-open', cause: 'failed-runs' });
    await stopped(driven);
  });

  it('[ADHD-04] a record that is not due is not probed, and a runner hold whose probe fails claims nothing (invalid)', async () => {
    const seen: HoldRecord[] = [];
    const claimed: number[] = [];
    const parts = build(
      {
        probeHold: probeBy(() => ({ kind: 'passed' }), seen),
        claimForFreeSlots: claims(claimed),
      },
      sampleState({
        slots: [sampleSlot()],
        holds: [
          record('vendor:openai', 'harness-screen', { nextProbeAt: isoOf(NOW + 20 * MINUTE) }),
        ],
      }),
    );
    const driven = drive(parts);
    for (let at = 0; at < 6; at += 1) await driven.tick();
    expect(seen).toHaveLength(0);
    expect(holdsOf(parts.cell.get())).toHaveLength(1);
    await stopped(driven);
    const failing = build(
      {
        probeHold: probeBy(() => ({ kind: 'failed', evidence: 'down' }), []),
        claimForFreeSlots: claims(claimed),
      },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'tracker-down')] }),
    );
    claimed.length = 0;
    const second = drive(failing);
    for (let at = 0; at < 6; at += 1) await second.tick();
    expect(claimed).toHaveLength(0);
    await stopped(second);
  });

  it('[ADHD-05] two due records are probed one after the other, never at the same time (invalid)', async () => {
    let inFlight = 0;
    let most = 0;
    const seen: HoldRecord[] = [];
    const parts = build(
      {
        probeHold: (input) =>
          op('probe')(async (task) => {
            inFlight += 1;
            most = Math.max(most, inFlight);
            await parts.deps.clock.sleep(1000, { signal: task.signal });
            inFlight -= 1;
            seen.push(input.record);
            return { kind: 'passed' } as const;
          }),
      },
      sampleState({
        slots: [sampleSlot()],
        holds: [record('runner', 'tracker-down'), record('runner', 'git-remote-down')],
      }),
    );
    const driven = drive(parts);
    await driven.until(() => seen.length === 2, 10);
    expect(most).toBe(1);
    expect(holdsOf(parts.cell.get())).toHaveLength(0);
    await stopped(driven);
  });

  it('[ADHD-06] a probe that throws gives probeFailed with the defect text (exceptional)', async () => {
    const parts = build(
      {
        probeHold: () =>
          op('probe')(async (): Promise<ProbeResult> => {
            await Promise.resolve();
            return panic(new Error('port exploded'));
          }),
      },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'tracker-down')] }),
    );
    const driven = drive(parts);
    await driven.until(() => (holdsOf(parts.cell.get())[0]?.attempt ?? 1) === 2, 8);
    expect(holdsOf(parts.cell.get())[0]?.evidence).toContain('probe-defect');
    expect(holdsOf(parts.cell.get())[0]?.evidence).toContain('port exploded');
    await stopped(driven);
  });

  it('[ADHD-07] a quiet half-open record lifts after 30 minutes with no end, and not before, and not while a run works (exceptional)', () => {
    const probing = (minutes: number) =>
      record('runner', 'failed-runs', {
        probing: true,
        nextProbeAt: isoOf(NOW - minutes * MINUTE),
      });
    const state = (minutes: number, busy: boolean) =>
      sampleState({
        slots: [busy ? sampleSlot({ run: sampleRun(), phase: 'running' }) : sampleSlot()],
        holds: [probing(minutes)],
      });
    expect(quietHolds(state(29, false), NOW, BREAKERS)).toHaveLength(0);
    expect(quietHolds(state(30, false), NOW, BREAKERS)).toHaveLength(1);
    expect(quietHolds(state(90, true), NOW, BREAKERS)).toHaveLength(0);
  });

  it('[ADHD-08] a good end lifts the probing half-open records of its runner, its vendor and its slot, and no other (valid, invalid)', () => {
    const end = { slot: 'w1', vendor: 'openai', class: 'none' } as const;
    const holds = [
      record('runner', 'failed-runs', { probing: true }),
      record('vendor:openai', 'provider-limited', { probing: true }),
      record('vendor:xai', 'provider-limited', { probing: true }),
      record('slot:w1', 'model-failures', { probing: true }),
      record('slot:w2', 'model-failures', { probing: true }),
      record('runner', 'tracker-down'),
    ];
    const kept = settleHalfOpen(holds, end, NOW, BREAKERS).map((each) => [each.scope, each.cause]);
    expect(kept).toStrictEqual([
      ['vendor:xai', 'provider-limited'],
      ['slot:w2', 'model-failures'],
      ['runner', 'tracker-down'],
    ]);
  });

  it('[ADHD-09] a model end fails the probe of failed-runs with attempt 2, and an environment end does not (valid, invalid)', () => {
    const holds = [record('runner', 'failed-runs', { probing: true })];
    const model = settleHalfOpen(holds, { slot: 'w1', vendor: 'v', class: 'model' }, NOW, BREAKERS);
    expect(model[0]).toMatchObject({ attempt: 2, probing: false });
    const environment = settleHalfOpen(
      holds,
      { slot: 'w1', vendor: 'v', class: 'environment' },
      NOW,
      BREAKERS,
    );
    expect(environment).toStrictEqual(holds);
  });

  it('[ADHD-10] an environment end fails the probe of an environment hold, and a stop by a person changes nothing (valid, exceptional)', () => {
    const holds = [record('runner', 'environment', { probing: true })];
    const failed = settleHalfOpen(
      holds,
      { slot: 'w1', vendor: 'v', class: 'environment' },
      NOW,
      BREAKERS,
    );
    expect(failed[0]).toMatchObject({ attempt: 2, probing: false });
    expect(
      settleHalfOpen(holds, { slot: 'w1', vendor: 'v', class: 'person' }, NOW, BREAKERS),
    ).toStrictEqual(holds);
  });

  it('[ADHD-11] a record that waits (not probing) is not changed by any end (invalid)', () => {
    const holds = [record('runner', 'failed-runs')];
    for (const kind of ['none', 'model', 'environment'] as const) {
      expect(settleHalfOpen(holds, { slot: 'w1', vendor: 'v', class: kind }, NOW, BREAKERS)).toBe(
        holds,
      );
    }
    expect(probeStarted(holds, { scope: 'runner', cause: 'failed-runs' })[0]?.probing).toBe(true);
  });

  it('[ADHD-12] a later result moves nextProbeAt and keeps the attempt (valid)', async () => {
    const seen: HoldRecord[] = [];
    const parts = build(
      {
        probeHold: probeBy(() => ({ kind: 'later', notBefore: NOW + 20 * MINUTE }), seen),
      },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'disk-low')] }),
    );
    const driven = drive(parts);
    await driven.until(() => seen.length > 0, 6);
    await driven.tick();
    const [after] = holdsOf(parts.cell.get());
    expect(after).toMatchObject({ attempt: 1, nextProbeAt: isoOf(NOW + 20 * MINUTE) });
    expect(seen).toHaveLength(1);
    await stopped(driven);
  });

  it('[ADHD-13] a runner hold claims nothing while its probe fails, and the claim step runs again after the probe passes (valid)', async () => {
    const claimed: number[] = [];
    const seen: HoldRecord[] = [];
    const parts = build(
      {
        claimForFreeSlots: claims(claimed),
        probeHold: probeBy(
          (call) => (call === 1 ? { kind: 'failed', evidence: 'x' } : { kind: 'passed' }),
          seen,
        ),
      },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'tracker-down')] }),
    );
    const driven = drive(parts);
    await driven.tick();
    expect(claimed).toHaveLength(0);
    expect(await driven.until(() => claimed.length > 0, 20)).toBe(true);
    expect(seen).toHaveLength(2);
    expect(holdsOf(parts.cell.get())).toHaveLength(0);
    await stopped(driven);
  });

  it('[ADHD-14] a record from yesterday is due at the first tick, probes, lifts and the claim step runs (valid)', async () => {
    const claimed: number[] = [];
    const seen: HoldRecord[] = [];
    const parts = build(
      {
        claimForFreeSlots: claims(claimed),
        probeHold: probeBy(() => ({ kind: 'passed' }), seen),
      },
      sampleState({
        slots: [sampleSlot()],
        holds: [record('runner', 'tracker-down', { nextProbeAt: isoOf(NOW - 24 * 60 * MINUTE) })],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => claimed.length > 0, 8)).toBe(true);
    expect(seen).toHaveLength(1);
    await stopped(driven);
  });

  it('[ADHD-15] a later result that lies past the longest wait of its policy is cut to that wait, so the record is not read as a clock jump (exceptional)', async () => {
    const seen: HoldRecord[] = [];
    const parts = build(
      {
        probeHold: probeBy(() => ({ kind: 'later', notBefore: NOW + 600 * MINUTE }), seen),
      },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'disk-low')] }),
    );
    const driven = drive(parts);
    await driven.until(() => seen.length > 0, 6);
    for (let at = 0; at < 4; at += 1) await driven.tick();
    expect(seen).toHaveLength(1);
    const [after] = holdsOf(parts.cell.get());
    expect(Date.parse(after?.nextProbeAt ?? '') - NOW).toBeLessThanOrEqual(31 * MINUTE);
    await stopped(driven);
  });

  it('[ADHD-16] a good end of a run with a worktree outside the half-open window lifts the waiting runner holds environment, tracker-down and git-remote-down, and no other hold and no other end does (valid, invalid, regression)', () => {
    const later = { nextProbeAt: isoOf(NOW + 20 * MINUTE) };
    const holds = [
      record('runner', 'environment', later),
      record('runner', 'tracker-down', later),
      record('runner', 'git-remote-down', later),
      record('runner', 'failed-runs', later),
      record('runner', 'team-stop', later),
      record('runner', 'disk-low', later),
      record('vendor:openai', 'provider-limited', later),
      record('slot:w1', 'model-failures', later),
    ];
    const good = settleHalfOpen(
      holds,
      { slot: 'w1', vendor: 'openai', class: 'none', proves: true, remote: true },
      NOW,
      BREAKERS,
    );
    expect(good.map((each) => [each.scope, each.cause])).toStrictEqual([
      ['runner', 'failed-runs'],
      ['runner', 'team-stop'],
      ['runner', 'disk-low'],
      ['vendor:openai', 'provider-limited'],
      ['slot:w1', 'model-failures'],
    ]);
    expect(
      settleHalfOpen(holds, { slot: 'w1', vendor: 'openai', class: 'none' }, NOW, BREAKERS),
    ).toBe(holds);
    for (const kind of ['model', 'environment', 'person'] as const) {
      expect(
        settleHalfOpen(holds, { slot: 'w1', vendor: 'openai', class: kind }, NOW, BREAKERS),
      ).toBe(holds);
    }
  });

  it('[ADHD-17] [regression] a due environment record calls probeHold once: a probe that passes makes it half-open and one claim goes through, the hold stays until a run ends, and a probe that fails gives a longer wait with no claim (valid, invalid)', async () => {
    const claimed: number[] = [];
    const seen: HoldRecord[] = [];
    const parts = build(
      {
        claimForFreeSlots: claims(claimed),
        probeHold: probeBy(() => ({ kind: 'passed' }), seen),
      },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'environment')] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => claimed.length > 0, 8)).toBe(true);
    expect(seen.map((each) => each.cause)).toStrictEqual(['environment']);
    expect(holdsOf(parts.cell.get())).toMatchObject([
      { scope: 'runner', cause: 'environment', probing: true, attempt: 1 },
    ]);
    const probes = parts.log.events.filter((event) => event.event === 'hold-probe');
    expect(probes.map((event) => event.detail?.['kind'])).toStrictEqual(['half-open']);
    expect(parts.log.events.filter((event) => event.event === 'hold-lifted')).toHaveLength(0);
    await stopped(driven);
    const failing = build(
      { claimForFreeSlots: claims([]), probeHold: probeBy(() => FAILED_PROBE, []) },
      sampleState({ slots: [sampleSlot()], holds: [record('runner', 'environment')] }),
    );
    const second = drive(failing);
    expect(
      await second.until(() => holdsOf(failing.cell.get()).some((each) => each.attempt === 2), 8),
    ).toBe(true);
    expect(holdsOf(failing.cell.get())).toMatchObject([{ cause: 'environment', probing: false }]);
    await stopped(second);
  });

  it('[ADHD-18] [regression] only a completed or handed-off end proves the environment: an end as ownership-lost, paused, blocked or failed lifts no waiting runner hold (valid, invalid)', () => {
    const later = { nextProbeAt: isoOf(NOW + 20 * MINUTE) };
    const holds = [record('runner', 'tracker-down', later), record('runner', 'environment', later)];
    expect(provesEnvironment('completed')).toBe(true);
    expect(provesEnvironment('handed-off')).toBe(true);
    for (const outcome of ['ownership-lost', 'paused', 'blocked', 'failed', 'stopped'] as const) {
      expect(provesEnvironment(outcome)).toBe(false);
      const end = {
        slot: 'w1',
        vendor: 'openai',
        class: runEndClassOf(outcome, undefined),
        proves: provesEnvironment(outcome),
      };
      expect(settleHalfOpen(holds, end, NOW, BREAKERS)).toBe(holds);
    }
    const proved = { slot: 'w1', vendor: 'openai', class: 'none', proves: true } as const;
    expect(settleHalfOpen(holds, proved, NOW, BREAKERS)).toStrictEqual([]);
  });

  it('[ADHD-19] [regression] a good end of a run with no worktree, as a plan or a plan review, lifts environment and tracker-down and leaves git-remote-down to its probe (valid, invalid)', () => {
    const later = { nextProbeAt: isoOf(NOW + 20 * MINUTE) };
    const holds = [
      record('runner', 'environment', later),
      record('runner', 'tracker-down', later),
      record('runner', 'git-remote-down', later),
    ];
    const end = { slot: 'w1', vendor: 'openai', class: 'none', proves: true } as const;
    const kept = (facts: Parameters<typeof settleHalfOpen>[1]): readonly string[] =>
      settleHalfOpen(holds, facts, NOW, BREAKERS).map((each) => each.cause);
    expect(kept(end)).toStrictEqual(['git-remote-down']);
    expect(kept({ ...end, remote: false })).toStrictEqual(['git-remote-down']);
    expect(kept({ ...end, remote: true })).toStrictEqual([]);
  });
});
