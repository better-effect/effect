import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { SlotRecord } from '../agent-director/src/model.ts';
import type { Agent } from '../agent-director/src/ports.ts';
import { launchMemory, sendFollowUp, sendOrder } from '../agent-director/src/launch.ts';
import type { LaunchDeps } from '../agent-director/src/launch.ts';
import { clearSession, retryStart } from '../agent-director/src/sessions.ts';
import type { FollowUp } from '../agent-director/src/follow-up-write.ts';
import type { ClearInput } from '../agent-director/src/session-types.ts';
import { valueOp } from '../agent-director/src/try-op.ts';
import {
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from './support/agent-director/fixtures.ts';
import type { Rig, WrapCore } from './support/agent-director/session-kit.ts';
import {
  callsOf,
  drive,
  failing,
  SERVER,
  sessionRig,
  valueOf,
} from './support/agent-director/session-kit.ts';

const SONNET = 'claude-sonnet-5-5';
const ORDER_FILE = `${SAMPLE_RUN_DIR}/work-order.md`;
const ROUND_FILE = `${SAMPLE_RUN_DIR}/work-order-2.md`;
const INPUTS: FollowUp = { kind: 'inputs', runId: SAMPLE_RUN, round: 2, file: ROUND_FILE };
const UNREAD: WrapCore = (base) => ({ ...base, coreID: () => failing('no-answer') });
const NO_ID: WrapCore = (base) => ({
  ...base,
  coreID: () => async () => Promise.resolve(ok(undefined)),
});

function agentOf(patch: Partial<Agent> = {}): Agent {
  return { name: SAMPLE_SLOT, address: 't1', kind: 'claude', status: 'idle', turn: 0, ...patch };
}

function slotOf(patch: Partial<SlotRecord> = {}): SlotRecord {
  return sampleSlot({
    phase: 'ordered',
    session: { state: 'cleared', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    run: sampleRun(),
    ...patch,
  });
}

function rigOf(slot: SlotRecord, wrap: WrapCore | undefined, agent = agentOf()): Rig {
  return sessionRig({
    state: sampleState({ slots: [slot] }),
    core: { coreId: SERVER, agents: [agent] },
    ...(wrap === undefined ? {} : { wrap }),
  });
}

function depsOf(rig: Rig): LaunchDeps {
  return {
    ...rig.deps,
    exists: (path) => valueOp(path === ORDER_FILE || path === ROUND_FILE),
    memory: launchMemory(),
    silenceMs: 900_000,
  };
}

async function order(rig: Rig, cached: string | undefined) {
  return drive(
    sendOrder(depsOf(rig), { slot: SAMPLE_SLOT, ownership: 'own', coreId: cached })({}),
    rig.clock,
  );
}

async function follow(rig: Rig, cached: string | undefined) {
  return drive(
    sendFollowUp(depsOf(rig), {
      slot: SAMPLE_SLOT,
      ownership: 'own',
      coreId: cached,
      followUp: INPUTS,
    })({}),
    rig.clock,
  );
}

function clearInput(cached: string | undefined): ClearInput {
  return {
    slot: SAMPLE_SLOT,
    proofText: undefined,
    next: undefined,
    deadline: undefined,
    coreId: cached,
  };
}

function typedLines(rig: Rig): readonly string[] {
  return callsOf(rig.core, 'send').map((args) => String(args[1]));
}

describe('core id: unit tests generated from this BDD description: Given a session that the director started in the life of a herdr-core and a read of the core id that fails, When the gate, the clear or the start asks for the id, Then the cached id of the loop is used, an id that is neither read nor cached waits and never ends a working harness, a follow-up never ends a harness at all, and only an id that herdr-core answered and that differs from the recorded one makes the session foreign', () => {
  it('[ADCI-01] the core id cannot be read and the loop cached the id of the session: the order goes out and no key is sent (valid)', async () => {
    const rig = rigOf(slotOf(), UNREAD);
    const result = await order(rig, SERVER);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(typedLines(rig).some((line) => line.includes(SAMPLE_RUN))).toBe(true);
  });

  it('[ADCI-02] the core id can be neither read nor taken from the cache: the gate waits, sends nothing and ends no harness (invalid)', async () => {
    const rig = rigOf(slotOf(), UNREAD);
    const result = await order(rig, undefined);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'herdr-core id unread' });
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(typedLines(rig)).toStrictEqual([]);
  });

  it('[ADCI-03] a cached id that differs from the one of the session and an unread core id wait, they do not end the harness (invalid)', async () => {
    const rig = rigOf(slotOf(), UNREAD);
    const result = await order(rig, 'server-0');
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'herdr-core id unread' });
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
  });

  it('[ADCI-04] the unread id of a follow-up waits too, and an id that herdr-core answered and that differs makes the follow-up wait with the harness kept (invalid, exceptional)', async () => {
    const running = slotOf({ phase: 'running', session: slotOf().session });
    const unread = rigOf(running, UNREAD);
    expect(valueOf(await follow(unread, undefined))).toStrictEqual({
      kind: 'waiting',
      why: 'herdr-core id unread',
    });
    const foreign = rigOf(
      slotOf({
        phase: 'running',
        session: { state: 'used', clearedAt: null, startedIn: 'server-0', lastTryAt: null },
      }),
      undefined,
    );
    expect(valueOf(await follow(foreign, SERVER))).toStrictEqual({
      kind: 'waiting',
      why: 'session of another life',
    });
    expect(callsOf(foreign.core, 'keys')).toHaveLength(0);
    expect(callsOf(unread.core, 'keys')).toHaveLength(0);
  });

  it('[ADCI-05] a core that answers with no id still makes the session foreign for an order: it is ended and started again (valid)', async () => {
    const rig = rigOf(slotOf(), NO_ID);
    const result = await order(rig, SERVER);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'session restarted' });
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([SAMPLE_SLOT, ['ctrl+c', 'ctrl+c']]);
  });

  it('[ADCI-06] the clear with an unread, uncached core id is deferred and ends nothing; with the cached id of the session it clears (invalid, valid)', async () => {
    const used = sampleSlot({
      phase: 'free',
      session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    });
    const deferred = rigOf(used, UNREAD);
    const waited = await drive(
      clearSession(deferred.deps, clearInput(undefined))({}),
      deferred.clock,
    );
    expect(valueOf(waited)).toBe('deferred');
    expect(callsOf(deferred.core, 'keys')).toHaveLength(0);
    expect(typedLines(deferred)).toStrictEqual([]);
    const cached = rigOf(used, UNREAD);
    const cleared = await drive(clearSession(cached.deps, clearInput(SERVER))({}), cached.clock);
    expect(valueOf(cleared)).toBe('cleared');
    expect(typedLines(cached)).toStrictEqual(['/clear']);
  });

  it('[ADCI-07] the clear of a session that another life of the core started is ended and started again, also when the id is read (valid)', async () => {
    const used = sampleSlot({
      phase: 'free',
      session: { state: 'used', clearedAt: null, startedIn: 'server-0', lastTryAt: null },
    });
    const rig = rigOf(used, undefined);
    rig.core.setScreen(SAMPLE_SLOT, `claude model ${SONNET}`);
    const result = await drive(clearSession(rig.deps, clearInput(SERVER))({}), rig.clock);
    expect(valueOf(result)).toBe('restarted');
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([SAMPLE_SLOT, ['ctrl+c', 'ctrl+c']]);
  });

  it('[ADCI-08] retryStart with an unread, uncached id leaves an agent in the terminal alone, and with the cached id it records that id (invalid, valid)', async () => {
    const stuck = sampleSlot({
      session: { state: 'not-started', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    });
    const alone = rigOf(stuck, UNREAD);
    const waited = await drive(
      retryStart(alone.deps, { slot: SAMPLE_SLOT, coreId: undefined })({}),
      alone.clock,
    );
    expect(valueOf(waited)).toStrictEqual({ start: 'not-started', why: 'herdr-core id unread' });
    expect(callsOf(alone.core, 'keys')).toHaveLength(0);
    const cached = rigOf(stuck, UNREAD);
    cached.core.setScreen(SAMPLE_SLOT, `claude model ${SONNET}`);
    const taken = await drive(
      retryStart(cached.deps, { slot: SAMPLE_SLOT, coreId: SERVER })({}),
      cached.clock,
    );
    expect(valueOf(taken)).toStrictEqual({ start: 'ready' });
    expect(cached.cell.get().slots[0]?.session.startedIn).toBe(SERVER);
    expect(callsOf(cached.core, 'keys')).toHaveLength(0);
  });
});
