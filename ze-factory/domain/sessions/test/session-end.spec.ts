import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { HarnessID, SlotRecord } from '@better-effect/zf-model';
import { CORE_CODES } from '@better-effect/zf-model';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { endSession } from '../src/session-end.ts';
import type { EndInput } from '../src/session-types.ts';
import { holdsOf, parkSlot } from '@better-effect/zf-state';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { Rig, RigOptions } from '../src/testkit/session-kit.ts';
import {
  callsOf,
  drive,
  failing,
  SERVER,
  sessionRig,
  valueOf,
} from '../src/testkit/session-kit.ts';

const FIRST = 'mbp-worker-1';
const SONNET = 'claude-sonnet-5-5';
const TRANSCRIPT = '/runs/one/transcript.txt';
const EXIT = [FIRST, ['ctrl+c', 'ctrl+c']];

function usedSlot(patch: Partial<SlotRecord> = {}): SlotRecord {
  return sampleSlot({
    session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    phase: 'free',
    ...patch,
  });
}

function agentOf(patch: Partial<Agent> = {}, kind: HarnessID = 'claude'): Agent {
  return { name: FIRST, address: 't1', kind, status: 'idle', turn: 0, ...patch };
}

function rigOf(slot: SlotRecord, agent: Agent | undefined, over: Partial<RigOptions> = {}): Rig {
  return sessionRig({
    state: sampleState({ slots: [slot] }),
    core: {
      coreId: SERVER,
      ...(agent === undefined
        ? { terminals: [{ name: FIRST, address: 't1' }] }
        : { agents: [agentOf({ ...agent })] }),
    },
    ...over,
  });
}

function input(patch: Partial<EndInput> = {}): EndInput {
  return { slot: FIRST, next: undefined, deadline: undefined, coreId: SERVER, ...patch };
}

async function end(rig: Rig, patch: Partial<EndInput> = {}) {
  return drive(endSession(rig.deps, input(patch))({}), rig.clock);
}

function eventNames(rig: Rig): readonly string[] {
  return rig.log.events.map((event) => event.event);
}

describe('session end: unit tests generated from this BDD description: Given a slot whose harness works in a folder that the director prepared, When endSession runs after the run, Then the harness gets only its own exit keys, the end is proven by the session host through the agent that is gone and an idle shell, the transcript is saved once before the keys, a harness that does not exit after two rounds needs a person and the worktree stays, a stop deadline or a silent session host defers the end, a program that is no known harness is left alone, and the slot is free again only after the proof', () => {
  it('[ADEN-01] a used session with an idle harness gets the exit keys, then the slot is free with the label and the event (valid)', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    const result = await end(rig);
    expect(valueOf(result)).toBe('ended');
    const record = rig.cell.get().slots[0];
    expect(record?.session.state).toBe('cleared');
    expect(record?.session.clearedAt?.startsWith('2026-12-18T10:00:')).toBe(true);
    expect(callsOf(rig.core, 'keys')).toStrictEqual([EXIT]);
    expect(callsOf(rig.core, 'send')).toStrictEqual([]);
    expect(callsOf(rig.core, 'label')).toStrictEqual([
      [FIRST, { 'ad-summary': 'free' }],
      [FIRST, { where: `${FIRST} ${SONNET}` }],
    ]);
    expect(rig.log.events.find((event) => event.event === 'session-ended')?.detail).toStrictEqual({
      how: 'exit-keys',
    });
  });

  it('[ADEN-02] the transcript is saved once before the keys, also when the end is asked again (valid)', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.core.setScreen(FIRST, 'the whole run');
    await end(rig, { transcript: TRANSCRIPT });
    await end(rig, { transcript: TRANSCRIPT });
    expect(rig.written.get(TRANSCRIPT)).toBe('the whole run\n');
    expect(eventNames(rig).filter((name) => name === 'transcript-saved')).toHaveLength(1);
    const methods = rig.core.calls.map((call) => call.method);
    expect(methods.indexOf('read')).toBeLessThan(methods.indexOf('keys'));
  });

  it('[ADEN-03] a harness that does not exit after two rounds needs a person: the state, the summary, the warning and the event say so (invalid)', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({ ...base, keys: () => async () => Promise.resolve(ok(undefined)) }),
    });
    const result = await end(rig);
    expect(valueOf(result)).toBe('needs-person');
    expect(rig.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(callsOf(rig.core, 'label')).toStrictEqual([[FIRST, { 'ad-summary': 'needs you' }]]);
    expect(rig.log.warnings).toStrictEqual([
      `agent-director: ${FIRST} waits for you: the harness did not exit`,
    ]);
    expect(
      rig.log.events.find((event) => event.event === 'session-end-failed')?.detail,
    ).toStrictEqual({ reason: 'the harness did not exit' });
    expect(eventNames(rig)).not.toContain('session-ended');
  });

  it('[ADEN-04] a deadline that passed defers the end and touches nothing (exceptional)', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    const result = await end(rig, { deadline: rig.clock.now() });
    expect(valueOf(result)).toBe('deferred');
    expect(rig.core.calls).toStrictEqual([]);
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
  });

  it('[ADEN-05] a slot that is not in the state or has no terminal is skipped, and a terminal that is gone makes the slot not started (exceptional)', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    expect(valueOf(await end(rig, { slot: 'nobody' }))).toBe('skipped');
    const bare = rigOf(usedSlot({ terminal: null }), undefined);
    expect(valueOf(await end(bare))).toBe('skipped');
    expect(bare.core.calls).toStrictEqual([]);
    const gone = rigOf(usedSlot(), undefined);
    gone.core.endTerminal(FIRST, undefined);
    expect(valueOf(await end(gone))).toBe('ended');
    expect(gone.cell.get().slots[0]?.session.state).toBe('not-started');
    expect(gone.log.events.find((event) => event.event === 'session-ended')?.detail).toStrictEqual({
      how: 'terminal-gone',
    });
  });

  it('[ADEN-06] a pending change of the answer is applied after the end, with the new where label (valid)', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    await end(rig, { next: { harness: 'codex', model: 'gpt-6-luna', vendor: 'gpt' } });
    expect(rig.cell.get().slots[0]).toMatchObject({
      harness: 'codex',
      model: 'gpt-6-luna',
      vendor: 'gpt',
      session: { state: 'cleared' },
    });
    expect(callsOf(rig.core, 'label')).toContainEqual([FIRST, { where: `${FIRST} gpt-6-luna` }]);
  });

  it('[ADEN-07] a program that is no known harness is left alone: no key, no state change (invalid)', async () => {
    const rig = rigOf(usedSlot(), agentOf({}, 'opencode'), { registered: ['claude', 'codex'] });
    const result = await end(rig);
    expect(valueOf(result)).toBe('skipped');
    expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
    expect(eventNames(rig)).toContain('session-end-skipped');
  });

  it('[ADEN-08] a session host that does not answer defers the end and types no key (exceptional)', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({ ...base, agent: () => failing(CORE_CODES.noAnswer) }),
    });
    const result = await end(rig);
    expect(valueOf(result)).toBe('deferred');
    expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
    expect(eventNames(rig)).toContain('session-end-deferred');
  });

  it('[ADEN-09] a program that stays in the foreground after the harness is gone needs a person and the slot is not free (invalid)', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        keys: (name, keys) => async () => {
          const sent = await base.keys(name, keys)({});
          base.setForeground(name, ['vim']);
          return sent;
        },
      }),
    });
    const result = await end(rig);
    expect(valueOf(result)).toBe('needs-person');
    expect(rig.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(
      rig.log.events.find((event) => event.event === 'session-end-failed')?.detail,
    ).toStrictEqual({ reason: 'another program runs in the terminal: vim' });
  });

  it('[ADEN-10] a slot with no harness running is freed with no key and the event says it was gone already (valid)', async () => {
    const rig = rigOf(usedSlot(), undefined);
    const result = await end(rig);
    expect(valueOf(result)).toBe('ended');
    expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
    expect(rig.log.events.find((event) => event.event === 'session-ended')?.detail).toStrictEqual({
      how: 'already-gone',
    });
  });

  it('[ADEN-11] a slot whose harness is not registered needs a person and no key is typed (invalid)', async () => {
    const rig = rigOf(usedSlot({ harness: 'pi' }), undefined, { registered: ['claude'] });
    const result = await end(rig);
    expect(valueOf(result)).toBe('needs-person');
    expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
  });

  it('[ADEN-12] the harness that quits at the first exit keys needs no second round (valid)', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    await end(rig);
    expect(callsOf(rig.core, 'keys')).toHaveLength(1);
  });

  it('[ADEN-13] a terminal that is gone applies the pending change of the answer like every other end (valid)', async () => {
    const rig = rigOf(usedSlot(), undefined);
    rig.core.endTerminal(FIRST, undefined);
    const result = await end(rig, {
      next: { harness: 'codex', model: 'gpt-6-luna', vendor: 'gpt' },
    });
    expect(valueOf(result)).toBe('ended');
    expect(rig.cell.get().slots[0]).toMatchObject({
      harness: 'codex',
      model: 'gpt-6-luna',
      vendor: 'gpt',
      session: { state: 'not-started', clearedAt: null },
    });
  });

  it('[ADEN-14] a slot held after a start that needed a person keeps needs-person and its summary when the run ends, and the end still reports ended (valid)', async () => {
    const rig = rigOf(
      usedSlot({
        session: { state: 'needs-person', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      }),
      undefined,
    );
    rig.deps.notices.add(`hold:${FIRST}`);
    const result = await end(rig);
    expect(valueOf(result)).toBe('ended');
    expect(rig.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(callsOf(rig.core, 'label')).toStrictEqual([]);
    expect(rig.deps.notices.has(`hold:${FIRST}`)).toBe(true);
  });

  it('[ADEN-16] a slot with a park record keeps needs-person when the run ends, with no notice needed (valid)', async () => {
    const rig = rigOf(
      usedSlot({
        session: { state: 'needs-person', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      }),
      undefined,
    );
    await parkSlot(rig.cell, {
      slot: FIRST,
      cause: 'start-screen',
      evidence: 'seed',
      now: 1,
      policy: { baseMs: 900_000, maxMs: 14_400_000 },
    })({});
    expect(valueOf(await end(rig))).toBe('ended');
    expect(rig.cell.get().slots[0]?.session.state).toBe('needs-person');
  });

  it('[ADEN-15] a slot with no hold is freed as before and the hold of another slot does not count (exceptional)', async () => {
    const rig = rigOf(usedSlot(), undefined);
    rig.deps.notices.add('hold:another-slot');
    const result = await end(rig);
    expect(valueOf(result)).toBe('ended');
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
  });
  it('[ADEN-30] the final save keeps the lines that the watch collected and adds the lines of the last read that are new, and says so in the event (valid)', async () => {
    const collected = Array.from({ length: 100 }, (_, index) => `row ${String(index + 1)}`);
    const rig = rigOf(usedSlot(), agentOf(), {
      seeded: { [TRANSCRIPT]: `${collected.join('\n')}\n` },
    });
    rig.core.setScreen(FIRST, collected.slice(70).concat(['row 101', 'row 102']).join('\n'));
    await end(rig, { transcript: TRANSCRIPT });
    expect(rig.written.get(TRANSCRIPT)).toBe(
      `${collected.concat(['row 101', 'row 102']).join('\n')}\n`,
    );
    expect(
      rig.log.events.find((event) => event.event === 'transcript-saved')?.detail,
    ).toStrictEqual({
      path: TRANSCRIPT,
      lines: 102,
      cut: false,
      collected: 100,
      history: 20_000,
    });
  });

  it('[ADEN-31] a history over the cap is cut to the last lines and the event says that it was cut (valid)', async () => {
    const history = Array.from({ length: 20_050 }, (_, index) => `row ${String(index + 1)}`);
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        read: () => async () => Promise.resolve(ok(history.join('\n'))),
      }),
    });
    await end(rig, { transcript: TRANSCRIPT });
    const saved = (rig.written.get(TRANSCRIPT) ?? '').trimEnd().split('\n');
    expect(saved).toHaveLength(20_000);
    expect(saved[0]).toBe('row 51');
    expect(
      rig.log.events.find((event) => event.event === 'transcript-saved')?.detail,
    ).toMatchObject({ lines: 20_000, cut: true });
  });

  it('[ADEN-32] a history that is busy is read again with fewer lines, and then as the screen only (invalid)', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        read: (name, lines) =>
          lines === undefined || lines === 0 ? base.read(name, lines) : failing('busy'),
      }),
    });
    rig.core.setScreen(FIRST, 'only the screen');
    await end(rig, { transcript: TRANSCRIPT });
    expect(rig.written.get(TRANSCRIPT)).toBe('only the screen\n');
    expect(
      rig.log.events.find((event) => event.event === 'transcript-saved')?.detail,
    ).toMatchObject({ history: 0 });
  });

  it('[ADEN-33] a read that fails with another code saves nothing and says why, and the end goes on (exceptional)', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({ ...base, read: () => failing(CORE_CODES.noAnswer) }),
    });
    const result = await end(rig, { transcript: TRANSCRIPT });
    expect(valueOf(result)).toBe('ended');
    expect(rig.written.has(TRANSCRIPT)).toBe(false);
    expect(
      rig.log.events.find((event) => event.event === 'transcript-save-failed')?.detail,
    ).toStrictEqual({ reason: CORE_CODES.noAnswer, path: TRANSCRIPT });
  });

  it('[ADEN-34] a collected file that is at the cap is saved as it is, with cut true in the event, and the last read is not added (invalid, exceptional)', async () => {
    const collected = Array.from({ length: 20_000 }, (_, index) => `row ${String(index + 1)}`);
    const rig = rigOf(usedSlot(), agentOf(), {
      seeded: { [TRANSCRIPT]: `${collected.join('\n')}\n` },
    });
    rig.core.setScreen(FIRST, 'a line that came after the cap');
    await end(rig, { transcript: TRANSCRIPT });
    expect(rig.written.get(TRANSCRIPT)).toBe(`${collected.join('\n')}\n`);
    expect(
      rig.log.events.find((event) => event.event === 'transcript-saved')?.detail,
    ).toMatchObject({ lines: 20_000, cut: true, collected: 20_000 });
  });

  it('[ADEN-35] the saved event names the run id when the transcript lies in a run folder, and names none for another folder (valid, exceptional)', async () => {
    const folder = '/r/scratch/octo/mbp/mbp-worker-1@20261218T100000Z';
    const rig = rigOf(usedSlot(), agentOf());
    rig.core.setScreen(FIRST, 'the run');
    await end(rig, { transcript: `${folder}/transcript.txt` });
    const saved = rig.log.events.find((event) => event.event === 'transcript-saved');
    expect(saved?.runId).toBe('octo/mbp/mbp-worker-1@20261218T100000Z');
    const other = rigOf(usedSlot(), agentOf());
    await end(other, { transcript: TRANSCRIPT });
    expect(
      other.log.events.find((event) => event.event === 'transcript-saved')?.runId,
    ).toBeUndefined();
  });

  it('[ADEN-36] a harness that does not exit gets as many rounds of exit keys as the deps say: 3 rounds read the agent more often than 2 rounds (valid, exceptional)', async () => {
    const stuck: Partial<RigOptions> = {
      wrap: (base) => ({ ...base, keys: () => async () => Promise.resolve(ok(undefined)) }),
    };
    const two = rigOf(usedSlot(), agentOf(), stuck);
    expect(valueOf(await end(two))).toBe('needs-person');
    const three = rigOf(usedSlot(), agentOf(), stuck);
    const deps = { ...three.deps, times: { ...three.deps.times, endRounds: 3 } };
    const result = await drive(endSession(deps, input())({}), three.clock);
    expect(valueOf(result)).toBe('needs-person');
    expect(two.cell.get().slots[0]?.session.state).toBe('needs-person');
    const counted = (rig: Rig): number => callsOf(rig.core, 'agent').length;
    expect(counted(two)).toBeGreaterThan(0);
    expect(counted(three)).toBeGreaterThan(counted(two));
  });

  it('[ADEN-37] a harness with an open side pane ignores the first exit keys, gets one Esc that closes the pane, and exits on the second round (valid)', async () => {
    const pressed: (readonly string[])[] = [];
    let open = true;
    const rig = rigOf(usedSlot(), agentOf({}, 'codex'), {
      wrap: (base) => ({
        ...base,
        keys: (target, group) => {
          pressed.push(group);
          if (group.includes('esc')) open = false;
          return open || group.includes('esc')
            ? async () => Promise.resolve(ok(undefined))
            : base.keys(target, group);
        },
      }),
    });
    rig.core.setScreen(FIRST, 'a long answer\nesc close · c copy path · p show path');
    const result = await end(rig);
    expect(valueOf(result)).toBe('ended');
    expect(pressed).toStrictEqual([['ctrl+c', 'ctrl+c'], ['esc'], ['ctrl+c', 'ctrl+c']]);
    expect(eventNames(rig)).toContain('session-end-pane-closed');
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
  });

  it('[ADEN-38] a harness that shows an approval dialog or is blocked gets no Esc between the rounds, and the slot needs a person (invalid)', async () => {
    const stuckWith = (pressed: (readonly string[])[]): Partial<RigOptions> => ({
      wrap: (base) => ({
        ...base,
        keys: (_target, group) => {
          pressed.push(group);
          return async () => Promise.resolve(ok(undefined));
        },
      }),
    });
    const atDialog: (readonly string[])[] = [];
    const dialog = rigOf(usedSlot(), agentOf(), stuckWith(atDialog));
    dialog.core.setScreen(FIRST, 'Do you want to proceed?\n❯ 1. Yes\n  2. No');
    expect(valueOf(await end(dialog))).toBe('needs-person');
    expect(atDialog.flat()).not.toContain('esc');
    const atBlocked: (readonly string[])[] = [];
    const blocked = rigOf(usedSlot(), agentOf({ status: 'blocked' }), stuckWith(atBlocked));
    expect(valueOf(await end(blocked))).toBe('needs-person');
    expect(atBlocked.flat()).not.toContain('esc');
    expect(eventNames(blocked)).not.toContain('session-end-pane-closed');
  });

  it('[ADEN-39] a screen read that fails between the rounds sends no Esc, and a harness that stays after the Esc needs a person (exceptional)', async () => {
    const pressed: (readonly string[])[] = [];
    const unread = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        read: () => failing(CORE_CODES.noAnswer),
        keys: (_target, group) => {
          pressed.push(group);
          return async () => Promise.resolve(ok(undefined));
        },
      }),
    });
    expect(valueOf(await end(unread))).toBe('needs-person');
    expect(pressed.flat()).not.toContain('esc');
    const kept: (readonly string[])[] = [];
    const stays = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        keys: (_target, group) => {
          kept.push(group);
          return async () => Promise.resolve(ok(undefined));
        },
      }),
    });
    expect(valueOf(await end(stays))).toBe('needs-person');
    expect(kept.filter((group) => group.includes('esc'))).toHaveLength(1);
    expect(stays.cell.get().slots[0]?.session.state).toBe('needs-person');
  });

  it('[ADEN-40] a session host that fails with a blip code while the agent is read defers the end: no park, no warning, no key and the state is kept, for each blip code (exceptional)', async () => {
    const blips = [
      CORE_CODES.unavailable,
      CORE_CODES.failed,
      CORE_CODES.busy,
      CORE_CODES.badJson,
      CORE_CODES.cancelled,
      CORE_CODES.noAnswer,
      CORE_CODES.notInstalled,
    ];
    for (const code of blips) {
      const rig = rigOf(usedSlot(), agentOf());
      rig.core.failNext('agent', code);
      expect(valueOf(await end(rig))).toBe('deferred');
      expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
      expect(rig.log.warnings).toStrictEqual([]);
      expect(rig.cell.get().slots[0]?.session.state).toBe('used');
      expect(holdsOf(rig.cell.get())).toStrictEqual([]);
    }
  });

  it('[ADEN-41] a blip while the exit keys are typed defers the end with no park, and the next end after the blip frees the slot (exceptional)', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.core.failNext('keys', CORE_CODES.failed);
    expect(valueOf(await end(rig))).toBe('deferred');
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
    expect(rig.log.warnings).toStrictEqual([]);
    expect(holdsOf(rig.cell.get())).toStrictEqual([]);
    expect(eventNames(rig)).toContain('session-end-deferred');
    expect(valueOf(await end(rig))).toBe('ended');
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
  });

  it('[ADEN-42] a blip while the exit is awaited defers the end in the first round, with no second round and no park (exceptional)', async () => {
    let reads = 0;
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        agent: (name) => {
          reads += 1;
          return reads === 1 ? base.agent(name) : failing(CORE_CODES.unavailable);
        },
        keys: () => async () => Promise.resolve(ok(undefined)),
      }),
    });
    expect(valueOf(await end(rig))).toBe('deferred');
    expect(reads).toBe(2);
    expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
    expect(holdsOf(rig.cell.get())).toStrictEqual([]);
    expect(rig.log.warnings).toStrictEqual([]);
  });

  it('[ADEN-43] an answer that is no blip, such as not_ours on the keys, still needs a person after the rounds (invalid)', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({ ...base, keys: () => failing(CORE_CODES.notOurs) }),
    });
    expect(valueOf(await end(rig))).toBe('needs-person');
    expect(rig.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(rig.log.warnings).toStrictEqual([
      `agent-director: ${FIRST} waits for you: the harness did not exit`,
    ]);
  });

  it('[ADEN-44] a terminal that is gone while the keys are typed counts as exited, and the end is proven by the idle shell (valid)', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        keys: (name) => async (ctx) => {
          base.exitHarness(name);
          return failing(CORE_CODES.notFound)(ctx);
        },
      }),
    });
    const result = await end(rig);
    expect(valueOf(result)).toBe('ended');
    expect(eventNames(rig)).not.toContain('session-end-failed');
  });

  it('[ADEN-45] the notice of a saved transcript is kept once per slot: a new file of the slot replaces the old notice and the notice of another slot stays (valid, exceptional)', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.deps.notices.add('transcript:another-slot:/runs/x/transcript.txt');
    await end(rig, { transcript: TRANSCRIPT });
    const second = '/runs/two/transcript.txt';
    await end(rig, { transcript: second });
    const kept = [...rig.deps.notices].filter((key) => key.startsWith('transcript:'));
    expect(kept.toSorted()).toStrictEqual([
      'transcript:another-slot:/runs/x/transcript.txt',
      `transcript:${FIRST}:${second}`,
    ]);
    expect(eventNames(rig).filter((name) => name === 'transcript-saved')).toHaveLength(2);
  });
});
