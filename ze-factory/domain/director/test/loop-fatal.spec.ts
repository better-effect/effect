import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { HoldRecord } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { ClaimTick } from '@better-effect/zf-claims';
import type { ProbeResult, Steps } from '../src/steps.ts';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

type Fatal = ClaimTick['fatal'];

function claimsWith(fatal: Fatal, times = 1): Steps['claimForFreeSlots'] {
  let given = 0;
  return () => {
    const now = given < times ? fatal : undefined;
    given += 1;
    return done({ claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: now });
  };
}

function probeBy(result: ProbeResult, seen: HoldRecord[]): Steps['probeHold'] {
  return (input) => {
    seen.push(input.record);
    return done(result);
  };
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

describe('fatal classes: unit tests generated from this BDD description: Given a claim step that reports a fatal class, When the control step reads it, Then a probe confirms it, a confirmed credentials-lost, permission-denied or runner-fault starts the runner hold of its cause and no drain, an unconfirmed one holds nothing and logs, a probe that throws counts as confirmed, and the runner is never stopped', () => {
  it('[ADHD-40] a fatal claim answer that is followed by claim ticks with no fatal is still confirmed (valid)', async () => {
    const seen: HoldRecord[] = [];
    const parts = build(
      {
        claimForFreeSlots: claimsWith('credentials-lost'),
        probeHold: probeBy({ kind: 'failed', evidence: 'login refused' }, seen),
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => holdsOf(parts.cell.get()).length > 0, 10)).toBe(true);
    expect(seen.map((each) => each.cause)).toStrictEqual(['credentials']);
    await stopped(driven);
  });

  it('[ADHD-41] a confirmed credentials-lost holds credentials with the evidence, and starts no drain (valid)', async () => {
    const applied: string[] = [];
    const parts = build(
      {
        claimForFreeSlots: claimsWith('credentials-lost'),
        probeHold: probeBy({ kind: 'failed', evidence: 'login refused' }, []),
        applyStop: (input) => {
          applied.push(input.signal.kind);
          return done(undefined);
        },
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    await driven.until(() => holdsOf(parts.cell.get()).length > 0, 10);
    const [held] = holdsOf(parts.cell.get());
    expect(held).toMatchObject({ scope: 'runner', cause: 'credentials' });
    expect(held?.evidence).toBe('credentials-lost confirmed: login refused');
    expect(applied).toStrictEqual([]);
    expect(driven.end()).toBeUndefined();
    await stopped(driven);
  });

  it('[ADHD-42] permission-denied holds permission and runner-fault holds runner-fault (valid)', async () => {
    const causes: Fatal[] = ['permission-denied', 'runner-fault'];
    const expected = ['permission', 'runner-fault'];
    for (const [at, fatal] of causes.entries()) {
      const parts = build(
        {
          claimForFreeSlots: claimsWith(fatal),
          probeHold: probeBy({ kind: 'failed', evidence: 'x' }, []),
        },
        sampleState({ slots: [sampleSlot()] }),
      );
      const driven = drive(parts);
      await driven.until(() => holdsOf(parts.cell.get()).length > 0, 10);
      expect(holdsOf(parts.cell.get())[0]?.cause).toBe(expected[at]);
      await stopped(driven);
    }
  });

  it('[ADHD-43] an unconfirmed permission-denied holds nothing, logs the class and the claims go on (invalid)', async () => {
    const calls: number[] = [];
    const once = claimsWith('permission-denied');
    const parts = build(
      {
        claimForFreeSlots: (input) => {
          calls.push(1);
          return once(input);
        },
        probeHold: probeBy({ kind: 'passed' }, []),
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    await driven.until(() => calls.length > 3, 10);
    expect(holdsOf(parts.cell.get())).toStrictEqual([]);
    const events = parts.log.events.filter((event) => event.event === 'fatal-not-confirmed');
    expect(events).toHaveLength(1);
    expect(events[0]?.detail).toStrictEqual({ class: 'permission-denied' });
    await stopped(driven);
  });

  it('[ADHD-44] a probe that throws counts as confirmed and holds (exceptional)', async () => {
    const parts = build(
      {
        claimForFreeSlots: claimsWith('credentials-lost'),
        probeHold: () =>
          op('probe')(async (): Promise<ProbeResult> => {
            await Promise.resolve();
            return panic(new Error('port exploded'));
          }),
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    await driven.until(() => holdsOf(parts.cell.get()).length > 0, 10);
    expect(holdsOf(parts.cell.get())[0]?.evidence).toContain('probe-defect');
    await stopped(driven);
  });

  it('[ADHD-45] a later answer of the probe counts as not confirmed (exceptional)', async () => {
    const parts = build(
      {
        claimForFreeSlots: claimsWith('runner-fault'),
        probeHold: probeBy({ kind: 'later', notBefore: 1 }, []),
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    await driven.until(
      () => parts.log.events.some((event) => event.event === 'fatal-not-confirmed'),
      10,
    );
    expect(holdsOf(parts.cell.get())).toStrictEqual([]);
    await stopped(driven);
  });

  it('[ADHD-46] a fatal class is read once: the probe runs once for one fatal answer (valid)', async () => {
    const seen: HoldRecord[] = [];
    const parts = build(
      {
        claimForFreeSlots: claimsWith('credentials-lost'),
        probeHold: probeBy({ kind: 'passed' }, seen),
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    for (let at = 0; at < 6; at += 1) await driven.tick();
    expect(seen).toHaveLength(1);
    await stopped(driven);
  });
});
