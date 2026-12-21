import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { launchMemory, sendOrder } from '@better-effect/zf-sessions/internal/launch.ts';
import type { LaunchDeps } from '@better-effect/zf-sessions/internal/launch.ts';
import { newMemory } from '../src/loop-context.ts';
import { noteFinished } from '../src/loop-memory.ts';
import type { HarnessID, SlotRecord } from '@better-effect/zf-model/internal/model.ts';
import { clearSession } from '@better-effect/zf-sessions/internal/sessions.ts';
import { TRANSCRIPT_LINES } from '@better-effect/zf-sessions/internal/session-transcript.ts';
import type { ClearInput } from '@better-effect/zf-sessions/internal/session-types.ts';
import { valueOp } from '@better-effect/zf-model/internal/try-op.ts';
import {
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { Rig, RigOptions, WrapCore } from '@better-effect/zf-sessions/testkit';
import {
  callsOf,
  drive,
  failing,
  SERVER,
  sessionRig,
  valueOf,
} from '@better-effect/zf-sessions/testkit';

const FIRST = SAMPLE_SLOT;
const TRANSCRIPT = `${SAMPLE_RUN_DIR}/transcript.txt`;
const ORDER_FILE = `${SAMPLE_RUN_DIR}/work-order.md`;

function usedSlot(patch: Partial<SlotRecord> = {}): SlotRecord {
  return sampleSlot({
    session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    phase: 'free',
    ...patch,
  });
}

function rigOf(slot: SlotRecord, over: Partial<RigOptions> = {}): Rig {
  const kind: HarnessID = slot.harness;
  return sessionRig({
    state: sampleState({ slots: [slot] }),
    core: {
      coreId: SERVER,
      agents: [{ name: FIRST, address: 't1', kind, status: 'idle', turn: 0 }],
    },
    ...over,
  });
}

function input(patch: Partial<ClearInput> = {}): ClearInput {
  return {
    slot: FIRST,
    proofText: undefined,
    next: undefined,
    deadline: undefined,
    coreId: SERVER,
    ...patch,
  };
}

async function clear(rig: Rig, patch: Partial<ClearInput> = {}) {
  return drive(clearSession(rig.deps, input(patch))({}), rig.clock);
}

function silentPrompts(): WrapCore {
  return (base) => ({
    ...base,
    send: (name, text) =>
      text.startsWith('/') ? async () => Promise.resolve(ok(undefined)) : base.send(name, text),
  });
}

function eventsOf(rig: Rig, name: string) {
  return rig.log.events.filter((event) => event.event === name);
}

function indexOfCall(
  rig: Rig,
  test: (method: string, args: readonly unknown[]) => boolean,
): number {
  return rig.core.calls.findIndex((call) => test(call.method, call.args));
}

describe('clear proof and transcript: unit tests generated from this BDD description: Given a used session after a run, When the director clears it, Then the whole transcript of the run is saved to the run folder before the clear command is typed, a failed save is logged and never blocks the clear, every clear leaves the event session-cleared with the command and how it was proven, a clear that is not proven leaves session-clear-failed and then a restart that leaves session-cleared with how restart, and no work order goes to a session that is not proven cleared', () => {
  it('[ADCP-01] a proven clear writes session-cleared with the clear command of each harness and the proof by the screen (valid)', async () => {
    const seen: [HarnessID, unknown][] = [];
    for (const kind of ['claude', 'codex', 'opencode', 'grok'] as const) {
      const rig = rigOf(usedSlot({ harness: kind }));
      expect(valueOf(await clear(rig))).toBe('cleared');
      const events = eventsOf(rig, 'session-cleared');
      expect(events).toHaveLength(1);
      expect(events[0]?.slot).toBe(FIRST);
      seen.push([kind, events[0]?.detail]);
      expect(eventsOf(rig, 'session-clear-failed')).toHaveLength(0);
    }
    expect(seen).toStrictEqual([
      ['claude', { command: '/clear', how: 'screen' }],
      ['codex', { command: '/new', how: 'screen' }],
      ['opencode', { command: '/new', how: 'screen' }],
      ['grok', { command: '/clear', how: 'screen' }],
    ]);
  });

  it('[ADCP-02] a clear that the screen does not prove writes session-clear-failed with the reason, then the restart writes session-cleared with how restart (invalid)', async () => {
    const rig = rigOf(usedSlot(), { wrap: silentPrompts() });
    rig.core.setScreen(FIRST, `Work order ${SAMPLE_RUN}`);
    expect(valueOf(await clear(rig))).toBe('restarted');
    const names = rig.log.events
      .map((event) => event.event)
      .filter((name) => name.startsWith('session-clear') || name === 'session-restarted');
    expect(names).toStrictEqual(['session-clear-failed', 'session-restarted', 'session-cleared']);
    expect(eventsOf(rig, 'session-clear-failed')[0]?.detail).toStrictEqual({
      command: '/clear',
      reason: 'the screen kept the run id',
    });
    expect(eventsOf(rig, 'session-cleared')[0]?.detail).toStrictEqual({
      command: 'claude',
      how: 'restart',
    });
  });

  it('[ADCP-03] a harness that is gone writes session-clear-failed with that reason and the restart is recorded (exceptional)', async () => {
    const rig = rigOf(usedSlot());
    rig.core.exitHarness(FIRST);
    expect(valueOf(await clear(rig))).toBe('restarted');
    expect(eventsOf(rig, 'session-clear-failed')[0]?.detail).toStrictEqual({
      command: '/clear',
      reason: 'the harness is gone',
    });
    expect(eventsOf(rig, 'session-cleared')[0]?.detail).toMatchObject({ how: 'restart' });
  });

  it('[ADCP-04] a changed answer restarts with a session-cleared of how restart and no session-clear-failed (valid)', async () => {
    const rig = rigOf(usedSlot());
    const next = { harness: 'claude', model: 'claude-opus-5-5', vendor: 'claude' } as const;
    expect(valueOf(await clear(rig, { next }))).toBe('restarted');
    expect(eventsOf(rig, 'session-clear-failed')).toHaveLength(0);
    expect(eventsOf(rig, 'session-cleared').map((event) => event.detail)).toStrictEqual([
      { command: 'claude', how: 'restart' },
    ]);
  });

  it('[ADCP-05] a clear with no session skips and writes no event (invalid)', async () => {
    const rig = rigOf(
      usedSlot({
        session: { state: 'cleared', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      }),
    );
    expect(valueOf(await clear(rig, { transcript: TRANSCRIPT }))).toBe('skipped');
    expect(rig.log.events).toStrictEqual([]);
    expect(rig.written.size).toBe(0);
  });

  it('[ADCP-06] the transcript is read with history, written to the run folder, and saved before the clear command is typed (valid)', async () => {
    const rig = rigOf(usedSlot());
    rig.core.setScreen(FIRST, 'one\ntwo\nthree');
    expect(valueOf(await clear(rig, { transcript: TRANSCRIPT }))).toBe('cleared');
    expect(rig.written.get(TRANSCRIPT)).toBe('one\ntwo\nthree');
    expect(eventsOf(rig, 'transcript-saved')[0]).toMatchObject({
      slot: FIRST,
      detail: { path: TRANSCRIPT, lines: 3 },
    });
    const read = indexOfCall(
      rig,
      (method, args) => method === 'read' && args[1] === TRANSCRIPT_LINES[0],
    );
    const typed = indexOfCall(rig, (method, args) => method === 'send' && args[1] === '/clear');
    expect(read).toBeGreaterThanOrEqual(0);
    expect(read).toBeLessThan(typed);
  });

  it('[ADCP-07] a history that is not complete is read again with more lines, and a history that is never complete is a failed save (exceptional)', async () => {
    const asked: (number | undefined)[] = [];
    const rig = rigOf(usedSlot(), {
      wrap: (base) => ({
        ...base,
        read: (name, lines) => {
          asked.push(lines);
          return lines === TRANSCRIPT_LINES[0] ? failing('busy') : base.read(name, lines);
        },
      }),
    });
    rig.core.setScreen(FIRST, 'a\nb');
    await clear(rig, { transcript: TRANSCRIPT });
    expect(asked.slice(0, 2)).toStrictEqual([...TRANSCRIPT_LINES]);
    expect(rig.written.get(TRANSCRIPT)).toBe('a\nb');
    const never = rigOf(usedSlot(), {
      wrap: (base) => ({
        ...base,
        read: (name, lines) => (lines === undefined ? base.read(name) : failing('busy')),
      }),
    });
    expect(valueOf(await clear(never, { transcript: TRANSCRIPT }))).toBe('cleared');
    expect(never.written.size).toBe(0);
    expect(eventsOf(never, 'transcript-save-failed')[0]?.detail).toStrictEqual({
      reason: 'busy',
      path: TRANSCRIPT,
    });
  });

  it('[ADCP-08] a refused read or a failed write logs transcript-save-failed and the clear goes on (exceptional)', async () => {
    const refused = rigOf(usedSlot());
    refused.core.failNext('read', 'no-answer');
    expect(valueOf(await clear(refused, { transcript: TRANSCRIPT }))).toBe('cleared');
    expect(eventsOf(refused, 'transcript-save-failed')[0]?.detail).toStrictEqual({
      reason: 'no-answer',
      path: TRANSCRIPT,
    });
    const full = rigOf(usedSlot(), { failWrite: true });
    expect(valueOf(await clear(full, { transcript: TRANSCRIPT }))).toBe('cleared');
    expect(eventsOf(full, 'transcript-save-failed')[0]?.detail).toStrictEqual({
      reason: 'disk full',
      path: TRANSCRIPT,
    });
    expect(eventsOf(full, 'session-cleared')).toHaveLength(1);
  });

  it('[ADCP-09] the transcript of one run is saved once, however often the clear is asked, and a clear with no path saves nothing (valid, invalid)', async () => {
    const rig = rigOf(usedSlot(), { wrap: silentPrompts() });
    rig.core.setScreen(FIRST, `Work order ${SAMPLE_RUN}`);
    await clear(rig, { transcript: TRANSCRIPT });
    await clear(rig, { transcript: TRANSCRIPT });
    expect(
      eventsOf(rig, 'transcript-saved').length + eventsOf(rig, 'transcript-save-failed').length,
    ).toBe(1);
    const none = rigOf(usedSlot());
    await clear(none);
    expect(
      callsOf(none.core, 'read').filter((args) => args[1] === TRANSCRIPT_LINES[0]),
    ).toHaveLength(0);
    expect(none.written.size).toBe(0);
  });

  it('[ADCP-10] a finished run makes the loop remember the transcript path in the run folder for the clear (valid)', () => {
    const memory = newMemory();
    noteFinished(memory, FIRST, {
      kind: 'finished',
      summary: {
        slot: FIRST,
        issue: 1,
        state: 'plan',
        outcome: 'completed',
        minutes: 1,
        tokens: undefined,
      },
      clearProof: SAMPLE_RUN,
      runDir: SAMPLE_RUN_DIR,
      fatal: undefined,
    });
    expect(memory.clearTranscript.get(FIRST)).toBe(TRANSCRIPT);
    expect(memory.clearProof.get(FIRST)).toBe(SAMPLE_RUN);
  });

  describe('the gate', () => {
    const depsOf = (rig: Rig): LaunchDeps => ({
      ...rig.deps,
      exists: (path) => valueOp(path === ORDER_FILE),
      memory: launchMemory(),
      silenceMs: 900_000,
    });

    it('[ADCP-11] no work order goes to a session that is not proven cleared, in any other session state (invalid)', async () => {
      for (const state of ['not-started', 'ready', 'used', 'needs-person', 'lost'] as const) {
        const rig = sessionRig({
          state: sampleState({
            slots: [
              sampleSlot({
                phase: 'ordered',
                session: { state, clearedAt: null, startedIn: SERVER, lastTryAt: null },
                run: sampleRun(),
              }),
            ],
          }),
          core: {
            coreId: SERVER,
            agents: [{ name: FIRST, address: 't1', kind: 'claude', status: 'idle', turn: 0 }],
          },
          wrap: silentPrompts(),
        });
        rig.core.setScreen(FIRST, `Work order ${SAMPLE_RUN}`);
        const outcome = await drive(
          sendOrder(depsOf(rig), { slot: FIRST, ownership: 'own', coreId: SERVER })({}),
          rig.clock,
        );
        expect(valueOf(outcome)?.kind).toBe('waiting');
        const typed = callsOf(rig.core, 'send').map((args) => String(args[1]));
        expect(typed.some((line) => line.includes(`Work order ${SAMPLE_RUN}: read the file`))).toBe(
          false,
        );
        expect(rig.cell.get().slots[0]?.run?.promptSentAt).toBeNull();
      }
    });

    it('[ADCP-12] a cleared session gets the order (valid)', async () => {
      const rig = sessionRig({
        state: sampleState({
          slots: [
            sampleSlot({
              phase: 'ordered',
              session: { state: 'cleared', clearedAt: null, startedIn: SERVER, lastTryAt: null },
              run: sampleRun(),
            }),
          ],
        }),
        core: {
          coreId: SERVER,
          agents: [{ name: FIRST, address: 't1', kind: 'claude', status: 'idle', turn: 0 }],
        },
      });
      const outcome = await drive(
        sendOrder(depsOf(rig), { slot: FIRST, ownership: 'own', coreId: SERVER })({}),
        rig.clock,
      );
      expect(valueOf(outcome)).toStrictEqual({ kind: 'started', beat: true });
    });
  });
});
