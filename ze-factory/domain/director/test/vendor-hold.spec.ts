import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import {
  DEFAULT_TUNING,
  holdPolicyOf,
  isoOf,
  startedHold,
  vendorHeld,
  vendorScopeOf,
  withoutBadHolds,
} from '@better-effect/zf-model';
import type { HoldCause, HoldRecord, HoldScope } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { SAMPLE_TIME, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { Steps, WatchOutcome } from '../src/steps.ts';
import { WATCH_MEMORY, build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const NOW = SAMPLE_TIME;
const MINUTE = 60_000;
const SECOND = 'mbp-worker-2';

function waiting(said: string): WatchOutcome {
  return {
    kind: 'keep',
    memory: { ...WATCH_MEMORY, providerSince: NOW, providerSaid: said },
    lastActivityAt: 0,
  };
}

function clear(): WatchOutcome {
  return { kind: 'keep', memory: { ...WATCH_MEMORY }, lastActivityAt: 0 };
}

function running(slot: string, vendor: string, issue: number) {
  return sampleSlot({
    slot,
    agentId: `octo/mbp/${slot}`,
    vendor,
    phase: 'running',
    run: sampleRun({ issue, runId: `run-${slot}` }),
  });
}

function seeded(scope: HoldScope, cause: HoldCause, patch: Partial<HoldRecord> = {}): HoldRecord {
  const [made] = startedHold([], {
    scope,
    cause,
    evidence: 'seed',
    now: NOW,
    policy: holdPolicyOf(DEFAULT_TUNING.breakers, scope, cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, ...patch };
}

function watchBy(of: (slot: string) => WatchOutcome): Steps['watchSlot'] {
  return (input) => done(of(input.slot));
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

function vendorHolds(driven: Driven, vendor: string) {
  return holdsOf(driven.parts.cell.get()).filter((record) => record.scope === `vendor:${vendor}`);
}

describe('vendor holds: unit tests generated from this BDD description: Given runs that wait on a provider limit and slots that wait on a start screen, When a run first waits, when it resumes, and when slots of one harness park within ten minutes, Then the vendor is held with provider-limited and lifted when no run of it waits, the hold of one vendor holds no other vendor, a vendor hold is not probed while a run waits, and a harness-wide screen holds the harness', () => {
  it('[ADHD-90] a run that first waits on a usage limit holds its vendor, with the verdict as the evidence (valid)', async () => {
    const parts = build(
      { watchSlot: watchBy(() => waiting('usage-limit')) },
      sampleState({
        slots: [
          running('mbp-worker-1', 'claude', 7),
          sampleSlot({ slot: SECOND, vendor: 'claude' }),
        ],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => vendorHolds(driven, 'claude').length > 0, 6)).toBe(true);
    expect(vendorHolds(driven, 'claude')[0]).toMatchObject({
      cause: 'provider-limited',
      evidence: 'usage-limit',
    });
    expect(vendorHeld(holdsOf(parts.cell.get()), 'claude')).toBe(true);
    expect(parts.log.events.filter((event) => event.event === 'hold-start')).toHaveLength(1);
    await stopped(driven);
  });

  it('[ADHD-91] the run that resumes lifts the vendor hold (valid)', async () => {
    let limited = true;
    const parts = build(
      { watchSlot: watchBy(() => (limited ? waiting('usage-limit') : clear())) },
      sampleState({ slots: [running('mbp-worker-1', 'claude', 7)] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => vendorHolds(driven, 'claude').length > 0, 6)).toBe(true);
    limited = false;
    expect(await driven.until(() => vendorHolds(driven, 'claude').length === 0, 6)).toBe(true);
    expect(parts.log.events.map((event) => event.event)).toContain('hold-lifted');
    await stopped(driven);
  });

  it('[ADHD-92] a limit of one vendor holds no slot of another vendor (invalid)', async () => {
    const parts = build(
      { watchSlot: watchBy(() => waiting('provider-errors')) },
      sampleState({
        slots: [running('mbp-worker-1', 'xai', 7), sampleSlot({ slot: SECOND, vendor: 'openai' })],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => vendorHolds(driven, 'xai').length > 0, 6)).toBe(true);
    expect(vendorHeld(holdsOf(parts.cell.get()), 'openai')).toBe(false);
    expect(vendorHolds(driven, 'openai')).toHaveLength(0);
    await stopped(driven);
  });

  it('[ADVH-01] a run of a vendor that models.md names with capitals holds the lower-case scope, and the state that holds it passes the schema, so a restart can read it (valid, exceptional)', async () => {
    const parts = build(
      { watchSlot: watchBy(() => waiting('usage-limit')) },
      sampleState({
        slots: [
          running('mbp-worker-1', 'Anthropic', 7),
          sampleSlot({ slot: SECOND, vendor: 'Z.ai' }),
        ],
      }),
    );
    const driven = drive(parts);
    const scope = vendorScopeOf('Anthropic');
    expect(
      await driven.until(
        () => holdsOf(parts.cell.get()).some((record) => record.scope === scope),
        6,
      ),
    ).toBe(true);
    expect(scope).toBe('vendor:anthropic');
    expect(withoutBadHolds(parts.cell.get()).dropped).toStrictEqual([]);
    expect(vendorHeld(holdsOf(parts.cell.get()), 'Anthropic')).toBe(true);
    expect(vendorHeld(holdsOf(parts.cell.get()), 'Z.ai')).toBe(false);
    await stopped(driven);
  });

  it('[ADHD-93] while a second run of the vendor still waits, the first run that resumes lifts nothing and a due probe only moves its time (exceptional)', async () => {
    let first = true;
    const parts = build(
      {
        watchSlot: watchBy((slot) =>
          slot === 'mbp-worker-1' && !first ? clear() : waiting('usage-limit'),
        ),
      },
      sampleState({
        slots: [running('mbp-worker-1', 'claude', 7), running(SECOND, 'claude', 8)],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => vendorHolds(driven, 'claude').length > 0, 6)).toBe(true);
    first = false;
    await driven.until(() => false, 3);
    expect(vendorHolds(driven, 'claude')).toHaveLength(1);
    await parts.cell.update((state) => ({
      ...state,
      holds: (state.holds ?? []).map((record) => ({ ...record, nextProbeAt: isoOf(NOW - MINUTE) })),
    }))({});
    await driven.until(() => false, 4);
    const [record] = vendorHolds(driven, 'claude');
    expect(record?.probing).toBe(false);
    expect(Date.parse(record?.nextProbeAt ?? '')).toBeGreaterThan(parts.clock.now());
    await stopped(driven);
  });

  it('[ADHD-94] a due vendor hold with no run that waits becomes half-open (valid)', async () => {
    const parts = build(
      {},
      sampleState({
        slots: [sampleSlot({ vendor: 'claude' })],
        holds: [seeded('vendor:claude', 'provider-limited', { nextProbeAt: isoOf(NOW - MINUTE) })],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => vendorHolds(driven, 'claude')[0]?.probing === true, 6)).toBe(
      true,
    );
    await stopped(driven);
  });

  it('[ADHD-95] two slots of one harness that park a start screen within ten minutes hold the harness (valid)', async () => {
    const second = sampleSlot({ slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' });
    const parts = build(
      {},
      sampleState({
        slots: [sampleSlot(), second],
        holds: [
          seeded('slot:mbp-worker-1', 'start-screen', { nextProbeAt: isoOf(NOW + 60 * MINUTE) }),
          seeded('slot:mbp-worker-2', 'start-screen', {
            since: isoOf(NOW + 5 * MINUTE),
            nextProbeAt: isoOf(NOW + 60 * MINUTE),
          }),
        ],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => vendorHolds(driven, 'claude').length > 0, 6)).toBe(true);
    expect(vendorHolds(driven, 'claude')[0]).toMatchObject({ cause: 'harness-screen' });
    await stopped(driven);
  });

  it('[ADHD-96] two start screen parks more than ten minutes apart hold no harness, and one park holds none (invalid)', async () => {
    const second = sampleSlot({ slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' });
    const far = build(
      {},
      sampleState({
        slots: [sampleSlot(), second],
        holds: [
          seeded('slot:mbp-worker-1', 'start-screen', { nextProbeAt: isoOf(NOW + 60 * MINUTE) }),
          seeded('slot:mbp-worker-2', 'start-screen', {
            since: isoOf(NOW + 30 * MINUTE),
            nextProbeAt: isoOf(NOW + 60 * MINUTE),
          }),
        ],
      }),
    );
    const driven = drive(far);
    await driven.until(() => false, 6);
    expect(vendorHolds(driven, 'claude')).toHaveLength(0);
    await stopped(driven);
    const single = build(
      {},
      sampleState({
        slots: [sampleSlot(), second],
        holds: [
          seeded('slot:mbp-worker-1', 'start-screen', { nextProbeAt: isoOf(NOW + 60 * MINUTE) }),
        ],
      }),
    );
    const alone = drive(single);
    await alone.until(() => false, 6);
    expect(vendorHolds(alone, 'claude')).toHaveLength(0);
    await stopped(alone);
  });

  it('[ADHD-97] a harness-wide hold is lifted by its probe when the screen of the first parked slot is gone (valid)', async () => {
    const parts = build(
      {},
      sampleState({
        slots: [sampleSlot()],
        holds: [
          seeded('slot:mbp-worker-1', 'start-screen', { nextProbeAt: isoOf(NOW + 100 * MINUTE) }),
          seeded('vendor:claude', 'harness-screen', { nextProbeAt: isoOf(NOW - MINUTE) }),
        ],
      }),
      [
        {
          name: 'mbp-worker-1',
          slot: 'mbp-worker-1',
          kind: 'claude',
          status: 'idle',
          screen: '$ ',
        },
      ],
    );
    const driven = drive(parts);
    expect(await driven.until(() => vendorHolds(driven, 'claude').length === 0, 6)).toBe(true);
    expect(holdsOf(parts.cell.get()).map((record) => record.cause)).toStrictEqual(['start-screen']);
    await stopped(driven);
  });
});
