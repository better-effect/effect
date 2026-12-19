import { describe, expect, it } from '@rstest/core';
import type { Answer } from '../agent-director/src/model.ts';
import type { SlotRecord } from '../agent-director/src/model.ts';
import { ensureSlots, retryStart } from '../agent-director/src/sessions.ts';
import {
  sampleAnswer,
  sampleRun,
  sampleSlot,
  sampleState,
} from './support/agent-director/fixtures.ts';
import type { Rig, WrapCore } from './support/agent-director/session-kit.ts';
import {
  callsOf,
  drive,
  SERVER,
  sessionRig,
  valueOf,
} from './support/agent-director/session-kit.ts';

const SONNET = 'claude-sonnet-5-5';
const FIRST = 'mbp-worker-1';
const OLD = 'old-1';
const GONE = 'the terminal is gone';
const UNPROVEN = 'the terminal is not proven to hold an idle shell';

function answerOf(): Answer {
  return sampleAnswer({ lines: [{ harness: 'claude', model: SONNET, workers: 1 }] });
}

function slotOf(patch: Partial<SlotRecord> = {}): SlotRecord {
  return sampleSlot({
    terminal: { name: FIRST, address: OLD },
    session: { state: 'ready', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    ...patch,
  });
}

function rigOf(slot: SlotRecord, wrap?: WrapCore): Rig {
  return sessionRig({
    state: sampleState({ slots: [slot] }),
    core: { coreId: SERVER, terminals: [{ name: FIRST, address: OLD, slot: FIRST }] },
    ...(wrap === undefined ? {} : { wrap }),
  });
}

async function ensure(rig: Rig) {
  return drive(ensureSlots(rig.deps, { answer: answerOf(), coreId: SERVER })({}), rig.clock);
}

async function retry(rig: Rig) {
  return drive(retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}), rig.clock);
}

function lostOf(rig: Rig) {
  return rig.log.events.filter((event) => event.event === 'session-lost');
}

function hiddenFor(count: number): WrapCore {
  const seen = { calls: 0 };
  return (base) => ({
    ...base,
    foreground: (name) => async () => {
      seen.calls += 1;
      if (seen.calls <= count) return { kind: 'ok', value: undefined };
      return base.foreground(name)({});
    },
  });
}

describe('reopen: unit tests generated from this BDD description: Given a slot whose terminal ended or is gone from herdr-core and a terminal that was just opened, When the slots are ensured, a start is retried or a harness is started, Then a new terminal is opened for the slot with the name and the labels of the director, the new address is written to the record, a run that was open stays open, a session-lost event names the reason that herdr-core reports, a live terminal is never replaced, a failed open is logged and changes nothing, a program that is no known harness is never ended, and a terminal with no foreground yet is polled for a bounded time before the start gives up', () => {
  it('[ADRO-01] a terminal that ended while a run is open is opened again, the run stays, and the event carries the reason of herdr-core (valid)', async () => {
    const rig = rigOf(slotOf({ run: sampleRun(), phase: 'running' }));
    rig.core.endTerminal(FIRST, 'killed');
    await ensure(rig);
    expect(callsOf(rig.core, 'open')).toHaveLength(1);
    const record = rig.cell.get().slots[0];
    expect(record?.terminal).toStrictEqual({ name: FIRST, address: rig.core.addressOf(FIRST) });
    expect(record?.terminal?.address).not.toBe(OLD);
    expect(record?.run).not.toBeNull();
    expect(record?.session.state).toBe('not-started');
    expect(lostOf(rig).map((event) => event.detail)).toStrictEqual([
      { reason: 'killed', reopened: true, from: OLD, to: record?.terminal?.address },
    ]);
  });

  it('[ADRO-02] a terminal that is gone from the list of herdr-core gives the reason the terminal is gone (valid)', async () => {
    const rig = rigOf(slotOf({ run: sampleRun(), phase: 'running' }));
    rig.core.endTerminal(FIRST, undefined);
    await ensure(rig);
    expect(callsOf(rig.core, 'open')).toHaveLength(1);
    expect(lostOf(rig).map((event) => event.detail?.['reason'])).toStrictEqual([GONE]);
    expect(rig.cell.get().slots[0]?.run).not.toBeNull();
  });

  it('[ADRO-03] a slot with no run and an ended terminal gets a new terminal and a new harness, and the event is logged (valid)', async () => {
    const rig = rigOf(slotOf());
    rig.core.endTerminal(FIRST, 'exited');
    const result = await ensure(rig);
    expect(callsOf(rig.core, 'open')).toHaveLength(1);
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(lostOf(rig).map((event) => event.detail?.['reason'])).toStrictEqual(['exited']);
    expect(rig.cell.get().slots[0]?.terminal?.address).toBe(rig.core.addressOf(FIRST));
  });

  it('[ADRO-04] a live terminal is never replaced and no session-lost event is written (invalid)', async () => {
    const rig = rigOf(slotOf({ run: sampleRun(), phase: 'running' }));
    await ensure(rig);
    expect(callsOf(rig.core, 'open')).toHaveLength(0);
    expect(lostOf(rig)).toHaveLength(0);
    expect(rig.cell.get().slots[0]?.terminal).toStrictEqual({ name: FIRST, address: OLD });
  });

  it('[ADRO-05] a failed open of the new terminal is logged, the record keeps its address and the run stays (exceptional)', async () => {
    const rig = rigOf(slotOf({ run: sampleRun(), phase: 'running' }));
    rig.core.endTerminal(FIRST, 'killed');
    rig.core.failNext('open', 'unavailable');
    await ensure(rig);
    expect(lostOf(rig).map((event) => event.detail)).toStrictEqual([
      { reason: 'killed', reopened: false, failure: 'unavailable' },
    ]);
    expect(rig.cell.get().slots[0]?.terminal).toStrictEqual({ name: FIRST, address: OLD });
    expect(rig.cell.get().slots[0]?.run).not.toBeNull();
  });

  it('[ADRO-06] retryStart of a slot whose terminal ended opens a new terminal first and then starts the harness in it (valid)', async () => {
    const rig = rigOf(
      slotOf({
        session: { state: 'not-started', clearedAt: null, startedIn: null, lastTryAt: null },
      }),
    );
    rig.core.endTerminal(FIRST, 'killed');
    const result = await retry(rig);
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.core, 'open')).toHaveLength(1);
    expect(lostOf(rig).map((event) => event.detail?.['reason'])).toStrictEqual(['killed']);
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
  });

  it('[ADRO-07] retryStart with a failed open waits with the reason of herdr-core and types nothing (invalid)', async () => {
    const rig = rigOf(
      slotOf({
        session: { state: 'not-started', clearedAt: null, startedIn: null, lastTryAt: null },
      }),
    );
    rig.core.endTerminal(FIRST, undefined);
    rig.core.failNext('open', 'unavailable');
    const result = await retry(rig);
    expect(valueOf(result)).toStrictEqual({
      start: 'not-started',
      why: 'herdr-core: unavailable',
    });
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
  });

  it('[ADRO-08] a program that is no known harness holds the terminal: it is not ended, nothing is typed (invalid)', async () => {
    const rig = sessionRig({
      state: sampleState({
        slots: [
          slotOf({
            session: { state: 'not-started', clearedAt: null, startedIn: null, lastTryAt: null },
          }),
        ],
      }),
      core: { coreId: SERVER, terminals: [{ name: FIRST, address: OLD, kind: 'vim' }] },
    });
    const result = await retry(rig);
    expect(valueOf(result)).toStrictEqual({
      start: 'not-started',
      why: 'another program holds the terminal',
    });
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
  });

  it('[ADRO-09] a freshly opened terminal with no foreground for a few seconds is polled and then used (valid)', async () => {
    const rig = rigOf(
      slotOf({
        session: { state: 'not-started', clearedAt: null, startedIn: null, lastTryAt: null },
      }),
      hiddenFor(4),
    );
    const before = rig.clock.now();
    const result = await retry(rig);
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(rig.clock.now() - before).toBeGreaterThanOrEqual(4_000);
  });

  it('[ADRO-10] a terminal whose foreground never appears gives up after the bounded wait and types nothing (exceptional)', async () => {
    const rig = rigOf(
      slotOf({
        session: { state: 'not-started', clearedAt: null, startedIn: null, lastTryAt: null },
      }),
      hiddenFor(1_000),
    );
    const before = rig.clock.now();
    const result = await retry(rig);
    expect(valueOf(result)).toStrictEqual({ start: 'not-started', why: UNPROVEN });
    expect(rig.clock.now() - before).toBeGreaterThanOrEqual(15_000);
    expect(rig.clock.now() - before).toBeLessThan(20_000);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
  });

  it('[ADRO-11] a foreign program in the foreground ends the wait at once: one read and no poll (invalid)', async () => {
    const rig = rigOf(
      slotOf({
        session: { state: 'not-started', clearedAt: null, startedIn: null, lastTryAt: null },
      }),
    );
    rig.core.setForeground(FIRST, ['vim']);
    const result = await retry(rig);
    expect(valueOf(result)).toStrictEqual({
      start: 'not-started',
      why: 'another program runs in the terminal: vim',
    });
    expect(callsOf(rig.core, 'foreground')).toHaveLength(1);
  });
});
