import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { HarnessID, SlotRecord } from '@better-effect/zf-model';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { CORE_CODES } from '@better-effect/zf-model';
import { clearSession } from '../src/sessions.ts';
import type { ClearInput } from '../src/session-types.ts';
import { SAMPLE_TIME, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { Rig, RigOptions, WrapCore } from '../src/testkit/session-kit.ts';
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
const APPROVAL = 'Do you want to proceed?\n❯ 1. Yes\n  2. No';
const PROSE = 'Review done. Verdict: approve. Allow the merge.\nDo you want to proceed (y/n)? Yes.';

function usedSlot(
  patch: Partial<SlotRecord> = {},
  state: SlotRecord['session']['state'] = 'used',
): SlotRecord {
  return sampleSlot({
    session: { state, clearedAt: null, startedIn: SERVER, lastTryAt: null },
    phase: 'free',
    ...patch,
  });
}

function agentOf(patch: Partial<Agent> = {}, kind: HarnessID = 'claude'): Agent {
  return {
    name: FIRST,
    address: 't1',
    kind,
    status: 'idle',
    turn: 0,
    ...patch,
  };
}

function rigOf(slot: SlotRecord, agent: Agent | undefined, over: Partial<RigOptions> = {}): Rig {
  return sessionRig({
    state: sampleState({ slots: [slot] }),
    core: {
      coreId: SERVER,
      ...(agent === undefined
        ? { terminals: [{ name: FIRST, address: 't1' }] }
        : { agents: [agent] }),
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

function silentPrompts(sent: string[]): WrapCore {
  return (base) => ({
    ...base,
    send: (name, text) => {
      if (!text.startsWith('/')) return base.send(name, text);
      sent.push(text);
      return async () => Promise.resolve(ok(undefined));
    },
  });
}

function clearSends(rig: Rig): readonly (readonly unknown[])[] {
  return callsOf(rig.core, 'send').filter((args) => String(args[1]).startsWith('/'));
}

function harnessSends(rig: Rig): readonly (readonly unknown[])[] {
  return callsOf(rig.core, 'send').filter((args) => String(args[1]).startsWith("'"));
}

function needsYou(rig: Rig): readonly (readonly unknown[])[] {
  return callsOf(rig.core, 'label').filter((args) => JSON.stringify(args).includes('needs you'));
}

describe('clear: unit tests generated from this BDD description: Given a used session of a slot whose run ended, When clearSession runs, Then only the agent-director clears it, with the clear command of the harness and a check by the plugin of the harness that the screen lost the run id, a failed check ends the harness and starts it again in the same terminal, a dialog chrome or a blocked status gets no key and waits for a person while the words of the model on an idle screen are no dialog, a working or unknown agent gets no key into a dialog, a stop deadline or a silent herdr-core defers the clear, and the verdict of the plugin of the harness decides whether the screen proves the clear (ADCL-33, ADCL-34, ADCL-35)', () => {
  it('[ADCL-01] a screen that lost the run id after the clear command is a cleared session', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    const result = await clear(rig);
    expect(valueOf(result)).toBe('cleared');
    const record = rig.cell.get().slots[0];
    expect(record?.session.state).toBe('cleared');
    expect(record?.session.clearedAt?.startsWith('2026-12-18T10:00:')).toBe(true);
    expect(callsOf(rig.core, 'send')).toStrictEqual([[FIRST, '/clear']]);
    expect(callsOf(rig.core, 'label')).toStrictEqual([
      [FIRST, { 'ad-summary': 'free' }],
      [FIRST, { where: `${FIRST} ${SONNET}` }],
    ]);
  });

  it('[ADCL-02] a screen that shows no run id after a command that the harness took is a cleared session', async () => {
    const sent: string[] = [];
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: silentPrompts(sent),
    });
    rig.core.setScreen(FIRST, 'ready for input');
    const result = await clear(rig, { proofText: 'octo/mbp/mbp-worker-1@20261218T100000Z' });
    expect(valueOf(result)).toBe('cleared');
    expect(sent).toStrictEqual(['/clear']);
  });

  it('[ADCL-03] the clear command is /new for Codex and OpenCode and /clear for Claude and Grok', async () => {
    const seen: [HarnessID, string][] = [];
    for (const kind of ['claude', 'codex', 'opencode', 'grok'] as const) {
      const rig = rigOf(usedSlot({ harness: kind }), agentOf({}, kind));
      await clear(rig);
      seen.push([kind, String(callsOf(rig.core, 'send')[0]?.[1])]);
    }
    expect(seen).toStrictEqual([
      ['claude', '/clear'],
      ['codex', '/new'],
      ['opencode', '/new'],
      ['grok', '/clear'],
    ]);
  });

  it('[ADCL-04] a changed answer restarts the harness after the run and sends no clear command', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    const next = { harness: 'claude', model: 'claude-opus-5-5', vendor: 'claude' } as const;
    const result = await clear(rig, { next });
    expect(valueOf(result)).toBe('restarted');
    expect(clearSends(rig)).toHaveLength(0);
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(harnessSends(rig)).toHaveLength(1);
    expect(rig.cell.get().slots[0]?.model).toBe('claude-opus-5-5');
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
    expect(callsOf(rig.core, 'label')).toContainEqual([
      FIRST,
      { where: `${FIRST} claude-opus-5-5` },
    ]);
  });

  it('[ADCL-05] a session that is already clear is skipped and herdr-core gets no call', async () => {
    const rig = rigOf(usedSlot({}, 'cleared'), agentOf());
    expect(valueOf(await clear(rig))).toBe('skipped');
    expect(rig.core.calls).toHaveLength(0);
  });

  it('[ADCL-06] a session that waits for a person is skipped, also when the answer changed', async () => {
    const rig = rigOf(usedSlot({}, 'needs-person'), agentOf());
    expect(valueOf(await clear(rig))).toBe('skipped');
    const ready = rigOf(usedSlot({}, 'cleared'), agentOf());
    const next = { harness: 'claude', model: 'claude-opus-5-5', vendor: 'claude' } as const;
    expect(valueOf(await clear(ready, { next }))).toBe('skipped');
    expect(rig.core.calls).toHaveLength(0);
    expect(ready.core.calls).toHaveLength(0);
  });

  it('[ADCL-07] an approval screen gets no key, one warning and one label, and the clear goes on after it is answered', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.core.setScreen(FIRST, APPROVAL);
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(rig.log.warnings).toStrictEqual([`agent-director: ${FIRST} waits for you: 2. No`]);
    expect(needsYou(rig)).toHaveLength(1);
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
    rig.core.setScreen(FIRST, 'ready for input');
    expect(valueOf(await clear(rig))).toBe('cleared');
    expect(rig.deps.notices.size).toBe(0);
  });

  it('[ADCL-08] a clear that never changes the session ends the harness and starts it again in the same terminal', async () => {
    const sent: string[] = [];
    const rig = rigOf(usedSlot(), agentOf(), { wrap: silentPrompts(sent) });
    rig.core.setScreen(FIRST, 'Work order octo/mbp/mbp-worker-1@20261218T100000Z');
    expect(valueOf(await clear(rig))).toBe('restarted');
    expect(sent).toStrictEqual(['/clear', '/clear']);
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(harnessSends(rig)).toHaveLength(1);
    expect(callsOf(rig.core, 'open')).toHaveLength(0);
    expect(
      rig.log.events.find((event) => event.event === 'session-restarted')?.detail,
    ).toStrictEqual({
      reason: 'clear-failed',
    });
  });

  it('[ADCL-09] a harness that does not exit leaves the slot to a person with one warning', async () => {
    const sent: string[] = [];
    const rig = rigOf(usedSlot({ harness: 'opencode' }), agentOf({}, 'opencode'), {
      wrap: silentPrompts(sent),
    });
    rig.core.setScreen(FIRST, 'Work order octo/mbp/mbp-worker-1@20261218T100000Z');
    expect(valueOf(await clear(rig))).toBe('needs-person');
    expect(rig.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(rig.log.warnings).toHaveLength(1);
    expect(needsYou(rig)).toHaveLength(1);
    expect(harnessSends(rig)).toHaveLength(0);
  });

  it('[ADCL-10] an agent that still works after 60 seconds gets one esc and then the last resort', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'working' }));
    expect(valueOf(await clear(rig))).toBe('restarted');
    const keys = callsOf(rig.core, 'keys');
    expect(keys[0]).toStrictEqual([FIRST, ['esc']]);
    expect(keys[1]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(clearSends(rig)).toHaveLength(0);
  });

  it('[ADCL-11] a deadline that passes during the settle defers the clear and keeps the state', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'working' }));
    const result = await clear(rig, { deadline: SAMPLE_TIME + 10_000 });
    expect(valueOf(result)).toBe('deferred');
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
  });

  it('[ADCL-12] a herdr-core that does not answer defers the clear and the op does not fail', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.core.failNext('agent', 'no-answer');
    const result = await clear(rig);
    expect(valueOf(result)).toBe('deferred');
    expect(rig.log.events.map((event) => event.event)).toContain('clear-deferred');
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
  });

  it('[ADCL-13] a state file that cannot be written fails the clear with StateError', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.files.failNextWrite();
    const result = await clear(rig);
    expect(result.kind === 'failure' ? result.error.name : 'none').toBe('StateError');
  });

  it('[ADCL-14] a lost session ends what is left and starts the harness again', async () => {
    const rig = rigOf(usedSlot({}, 'lost'), undefined);
    expect(valueOf(await clear(rig))).toBe('restarted');
    expect(clearSends(rig)).toHaveLength(0);
    expect(harnessSends(rig)).toHaveLength(1);
  });

  it('[ADCL-15] a text that herdr-core refuses as blocked is sent again once the screen is free', async () => {
    const sent: string[] = [];
    let first = true;
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        send: (name, text) => {
          if (!text.startsWith('/')) return base.send(name, text);
          sent.push(text);
          if (!first) return base.send(name, text);
          first = false;
          return failing(CORE_CODES.blocked);
        },
      }),
    });
    expect(valueOf(await clear(rig))).toBe('cleared');
    expect(sent).toStrictEqual(['/clear', '/clear']);
  });

  it('[ADCL-16] a text that fails twice for another reason ends in the last resort', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        send: (name, text) => (text.startsWith('/') ? failing('failed') : base.send(name, text)),
      }),
    });
    expect(valueOf(await clear(rig))).toBe('restarted');
  });

  it('[ADCL-17] a slot that is not in the state file is skipped', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    expect(
      valueOf(await drive(clearSession(rig.deps, input({ slot: 'nobody' }))({}), rig.clock)),
    ).toBe('skipped');
  });

  it('[ADCL-18] the words of the model on an idle screen are no approval: the session is cleared, not held for a person', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.core.setScreen(FIRST, PROSE);
    expect(valueOf(await clear(rig))).toBe('cleared');
    expect(rig.log.warnings).toHaveLength(0);
    expect(callsOf(rig.core, 'send')).toStrictEqual([[FIRST, '/clear']]);
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
  });

  it('[ADCL-19] a blocked status with any screen gets no key and waits for a person', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'blocked' }));
    rig.core.setScreen(FIRST, 'something nobody knows');
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(rig.log.warnings).toHaveLength(1);
    expect(needsYou(rig)).toHaveLength(1);
  });

  it('[ADCL-20] an agent of unknown status after 60 seconds gets no key: the slot waits for a person', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'unknown' }));
    rig.core.setScreen(FIRST, 'a screen that herdr-core cannot read');
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(rig.log.warnings).toStrictEqual([
      `agent-director: ${FIRST} waits for you: a screen that herdr-core cannot read`,
    ]);
  });

  it('[ADCL-22] an agent with the status error gets no key and no clear command: the slot waits for a person', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'error' }));
    rig.core.setScreen(FIRST, 'an error that herdr-core reports');
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
  });

  it('[ADCL-21] a session that another life of the core started is ended and started again, with no clear command sent into it', async () => {
    const slot = usedSlot({
      session: {
        state: 'used',
        clearedAt: null,
        startedIn: 'server-0',
        lastTryAt: null,
      },
    });
    const rig = rigOf(slot, agentOf());
    expect(valueOf(await clear(rig))).toBe('restarted');
    expect(clearSends(rig)).toHaveLength(0);
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(harnessSends(rig)).toHaveLength(1);
  });

  it('[ADCL-32] a used slot whose harness is not registered waits for a person and no key or command goes into the terminal (exceptional)', async () => {
    const rig = rigOf(usedSlot({ harness: 'pi' }), agentOf({}, 'pi'), {
      registered: ['claude', 'codex'],
    });
    expect(valueOf(await clear(rig))).toBe('needs-person');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(rig.cell.get().slots[0]?.session.state).toBe('needs-person');
  });

  it('[ADCL-33] the verdict of the plugin decides: a plugin that calls a screen with the run id cleared gets a cleared session, and the plugin gets the screen and the run id (valid)', async () => {
    const seen: { screen: string; marker: string }[] = [];
    const sent: string[] = [];
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: silentPrompts(sent),
      harness: {
        claude: {
          clearProof: (given) => {
            seen.push(given);
            return 'cleared';
          },
        },
      },
    });
    rig.core.setScreen(FIRST, 'banner with octo/mbp/mbp-worker-1@20261218T100000Z');
    const result = await clear(rig, { proofText: 'octo/mbp/mbp-worker-1@20261218T100000Z' });
    expect(valueOf(result)).toBe('cleared');
    expect(seen[0]).toStrictEqual({
      screen: 'banner with octo/mbp/mbp-worker-1@20261218T100000Z',
      marker: 'octo/mbp/mbp-worker-1@20261218T100000Z',
    });
  });

  it('[ADCL-34] a plugin that calls a clean screen not cleared sends the session to the last resort, and without a run id the plugin gets the words of a work order (invalid)', async () => {
    const seen: string[] = [];
    const sent: string[] = [];
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: silentPrompts(sent),
      harness: {
        claude: {
          clearProof: (given) => {
            seen.push(given.marker);
            return 'not-cleared';
          },
        },
      },
    });
    rig.core.setScreen(FIRST, 'ready for input');
    expect(valueOf(await clear(rig))).toBe('restarted');
    expect(new Set(seen)).toStrictEqual(new Set(['Work order ']));
    expect(
      rig.log.events.find((event) => event.event === 'session-clear-failed')?.detail,
    ).toStrictEqual({ command: '/clear', reason: 'the screen kept the run id' });
  });

  it('[ADCL-35] a blank screen after the command gives no proof, so the session is not called cleared and the harness is started again (exceptional)', async () => {
    const sent: string[] = [];
    const rig = rigOf(usedSlot(), agentOf(), { wrap: silentPrompts(sent) });
    rig.core.setScreen(FIRST, '  \n');
    expect(valueOf(await clear(rig))).toBe('restarted');
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
    expect(rig.log.events.map((event) => event.event)).toContain('session-clear-failed');
  });
});
