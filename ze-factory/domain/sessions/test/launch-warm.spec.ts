import { describe, expect, it } from '@rstest/core';
import { valueOp } from '@better-effect/zf-model';
import type { FollowUp } from '@better-effect/zf-model';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import type { Agent } from '@better-effect/zf-session-host-contract';
import {
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { SlotRecord } from '@better-effect/zf-model';
import { launchFactsOf, launchKeyOf } from '../src/launch-key.ts';
import { launchMemory } from '../src/launch-kit.ts';
import type { LaunchDeps } from '../src/launch-kit.ts';
import { sendFollowUp, sendOrder } from '../src/launch.ts';
import type { SendOutcome } from '../src/launch-types.ts';
import type { Rig } from '../src/testkit/session-kit.ts';
import {
  callsOf,
  drive,
  RIG_PLACE,
  SERVER,
  sessionRig,
  valueOf,
} from '../src/testkit/session-kit.ts';

const ORDER_FILE = `${SAMPLE_RUN_DIR}/work-order.md`;
const ROUND_FILE = `${SAMPLE_RUN_DIR}/work-order-2.md`;
const EXIT_KEYS = ['ctrl+c', 'ctrl+c'] as const;
const APPROVAL = 'Do you want to proceed?\n❯ 1. Yes\n  2. No';
const INPUTS: FollowUp = { kind: 'inputs', runId: SAMPLE_RUN, round: 2, file: ROUND_FILE };

interface Setup {
  readonly agent?: Partial<Agent> | null;
  readonly files?: readonly string[];
  readonly place?: HarnessPlace | null;
  readonly slot?: Partial<SlotRecord>;
}
interface Bed {
  readonly rig: Rig;
  readonly deps: LaunchDeps;
  readonly files: Set<string>;
}

function agentOf(patch: Partial<Agent>): Agent {
  return { name: SAMPLE_SLOT, address: 't1', kind: 'claude', status: 'idle', turn: 0, ...patch };
}

function bed(setup: Setup = {}): Bed {
  const slot = sampleSlot({
    phase: 'ordered',
    session: { state: 'cleared', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    run: sampleRun(),
    ...setup.slot,
  });
  const agent = setup.agent === undefined ? agentOf({}) : setup.agent;
  const rig = sessionRig({
    state: sampleState({ slots: [slot] }),
    core: {
      coreId: SERVER,
      ...(agent === null
        ? { terminals: [{ name: SAMPLE_SLOT, address: 't1' }] }
        : { agents: [agentOf(agent)] }),
    },
    ...(setup.place === undefined ? {} : { place: setup.place }),
  });
  const files = new Set<string>(setup.files ?? [ORDER_FILE]);
  const deps: LaunchDeps = {
    ...rig.deps,
    exists: (path) => valueOp(files.has(path)),
    memory: launchMemory(),
    silenceMs: 900_000,
  };
  return { rig, deps, files };
}

function keyFor(held: Bed, place: HarnessPlace = RIG_PLACE): string {
  const key = launchKeyOf(held.deps, {
    slot: SAMPLE_SLOT,
    harness: 'claude',
    model: SAMPLE_MODEL,
    role: 'worker',
    place,
  });
  return key ?? '';
}

async function order(held: Bed): Promise<SendOutcome | undefined> {
  return valueOf(
    await drive(
      sendOrder(held.deps, { slot: SAMPLE_SLOT, ownership: 'own', coreId: SERVER })({}),
      held.rig.clock,
    ),
  );
}

function harnessStarts(held: Bed): number {
  return callsOf(held.rig.core, 'send').filter(
    (args) => String(args[1]).startsWith('/bin/sh -c ') && String(args[1]).includes("'claude'"),
  ).length;
}

function exitKeys(held: Bed): number {
  return callsOf(held.rig.core, 'keys').filter(
    (args) => JSON.stringify(args[1]) === JSON.stringify(EXIT_KEYS),
  ).length;
}

function eventsOf(held: Bed, name: string): number {
  return held.rig.log.events.filter((event) => event.event === name).length;
}

describe('launch gate with a warm harness: unit tests generated from this BDD description: Given an order whose harness was started before the send and a launch key in the memory of the runner, When the gate checks the harness, Then an idle harness with an equal key gets the order with no exit key and no second start and the key is used up, a key that differs ends the harness with its own exit keys once, starts it again in the real place and sends the order, no key in the memory gives the order to the present idle harness as before, a stored outcome of a failed warm start answers the first send once with no start and no key, a blocked harness goes to the dialog path with no exit key whatever the key says, a place that cannot be made waits with no key and no start, a start of the gate stores its key so that a second pass of the same run sends with no restart, and a follow-up never runs the key check (ADLW-01 to ADLW-08)', () => {
  it('[ADLW-01] an idle harness with an equal launch key gets the order with no exit key and no second start, and the key is used up (valid)', async () => {
    const held = bed();
    held.deps.memory.launchKeys.set(SAMPLE_SLOT, keyFor(held));
    expect(await order(held)).toStrictEqual({ kind: 'started', beat: true });
    expect(exitKeys(held)).toBe(0);
    expect(harnessStarts(held)).toBe(0);
    expect(held.deps.memory.launchKeys.has(SAMPLE_SLOT)).toBe(false);
    expect(eventsOf(held, 'session-warm-hit')).toBe(1);
  });

  it('[ADLW-02] a launch key that differs ends the harness by its exit keys once, starts it again in the real place and sends the order (valid)', async () => {
    const held = bed();
    held.deps.memory.launchKeys.set(
      SAMPLE_SLOT,
      keyFor(held, { ...RIG_PLACE, root: '/elsewhere' }),
    );
    held.deps.memory.launchFacts.set(
      SAMPLE_SLOT,
      launchFactsOf({
        slot: SAMPLE_SLOT,
        harness: 'claude',
        model: SAMPLE_MODEL,
        role: 'worker',
        place: { ...RIG_PLACE, root: '/elsewhere' },
      }),
    );
    expect(await order(held)).toStrictEqual({ kind: 'started', beat: true });
    expect(exitKeys(held)).toBe(1);
    expect(harnessStarts(held)).toBe(1);
    expect(
      held.rig.log.events.find((event) => event.event === 'session-launch-mismatch')?.detail,
    ).toStrictEqual({
      harness: 'claude',
      differs: [{ field: 'root', old: '/elsewhere', new: RIG_PLACE.root }],
    });
    expect(held.rig.core.cwdOf(SAMPLE_SLOT)).toBe(RIG_PLACE.root);
  });

  it('[ADLW-03] no key in the memory gives the order to the present idle harness, as before the warm start (valid)', async () => {
    const held = bed();
    expect(await order(held)).toStrictEqual({ kind: 'started', beat: true });
    expect(exitKeys(held)).toBe(0);
    expect(harnessStarts(held)).toBe(0);
    expect(eventsOf(held, 'session-warm-hit')).toBe(0);
  });

  it('[ADLW-04] a stored outcome of a failed warm start answers the first send once, with no start and no key (exceptional)', async () => {
    const held = bed({ agent: null });
    const stored: SendOutcome = { kind: 'failed', cause: 'start-needs-person' };
    held.deps.memory.warmOutcomes.set(SAMPLE_RUN, stored);
    expect(await order(held)).toStrictEqual(stored);
    expect(held.deps.memory.warmOutcomes.has(SAMPLE_RUN)).toBe(false);
    expect(harnessStarts(held)).toBe(0);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(await order(held)).toStrictEqual({ kind: 'started', beat: true });
    expect(harnessStarts(held)).toBe(1);
  });

  it('[ADLW-05] a blocked harness goes to the dialog path with no exit key, whatever the launch key says (exceptional)', async () => {
    const held = bed({ agent: { status: 'blocked' } });
    held.rig.core.setScreen(SAMPLE_SLOT, APPROVAL);
    held.deps.memory.launchKeys.set(SAMPLE_SLOT, 'another-key');
    expect(await order(held)).toMatchObject({ kind: 'blocked' });
    expect(exitKeys(held)).toBe(0);
    expect(harnessStarts(held)).toBe(0);
  });

  it('[ADLW-06] a stored key with no place for the run waits, and sends no key and starts nothing (invalid)', async () => {
    const held = bed({ place: null });
    held.deps.memory.launchKeys.set(SAMPLE_SLOT, keyFor(held));
    expect(await order(held)).toStrictEqual({ kind: 'waiting', why: 'no folder for the run' });
    expect(exitKeys(held)).toBe(0);
    expect(harnessStarts(held)).toBe(0);
  });

  it('[ADLW-07] a start of the gate stores its launch key, so a second pass of the same run sends with no restart (valid)', async () => {
    const held = bed({ agent: null, files: [] });
    expect(await order(held)).toStrictEqual({ kind: 'waiting', why: 'no work order' });
    expect(harnessStarts(held)).toBe(1);
    expect(held.deps.memory.launchKeys.get(SAMPLE_SLOT)).toBe(keyFor(held));
    held.files.add(ORDER_FILE);
    expect(await order(held)).toStrictEqual({ kind: 'started', beat: true });
    expect(harnessStarts(held)).toBe(1);
    expect(exitKeys(held)).toBe(0);
  });

  it('[ADLW-08] a follow-up never runs the key check, and a stored outcome is not used up by a follow-up (valid)', async () => {
    const held = bed({
      slot: {
        phase: 'running',
        session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      },
      files: [ROUND_FILE],
    });
    held.deps.memory.launchKeys.set(SAMPLE_SLOT, 'another-key');
    held.deps.memory.warmOutcomes.set(SAMPLE_RUN, { kind: 'failed', cause: 'start-exited' });
    const sent = valueOf(
      await drive(
        sendFollowUp(held.deps, {
          slot: SAMPLE_SLOT,
          ownership: 'own',
          coreId: SERVER,
          followUp: INPUTS,
        })({}),
        held.rig.clock,
      ),
    );
    expect(sent).toStrictEqual({ kind: 'started', beat: true });
    expect(exitKeys(held)).toBe(0);
    expect(held.deps.memory.warmOutcomes.size).toBe(1);
  });
});
