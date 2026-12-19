import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { HarnessKind, SlotRecord } from '../agent-director/src/model.ts';
import type { Agent, Workspace } from '../agent-director/src/ports.ts';
import { clearSession } from '../agent-director/src/sessions.ts';
import type { ClearInput } from '../agent-director/src/steps.ts';
import { SAMPLE_TIME, sampleSlot, sampleState } from './support/agent-director/fixtures.ts';
import type { Rig, RigOptions, WrapHerdr } from './support/agent-director/session-kit.ts';
import {
  callsOf,
  drive,
  failing,
  SERVER,
  sessionRig,
  valueOf,
} from './support/agent-director/session-kit.ts';

const FIRST = 'mbp-worker-1';
const SONNET = 'claude-sonnet-5-5';
const APPROVAL = 'Do you want to proceed?\n❯ 1. Yes\n  2. No';
const PROSE = 'Review done. Verdict: approve. Allow the merge.\nDo you want to proceed (y/n)? Yes.';
const SPACE: Workspace = {
  workspaceId: 'ws-1',
  label: `${FIRST} ${SONNET}`,
  rootPaneId: 'pane-1',
  cwd: '/work/effect',
};

function usedSlot(
  patch: Partial<SlotRecord> = {},
  state: SlotRecord['session']['state'] = 'used',
): SlotRecord {
  return sampleSlot({
    session: { state, sessionRef: 'r1', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    phase: 'free',
    ...patch,
  });
}

function agentOf(patch: Partial<Agent> = {}, kind: HarnessKind = 'claude'): Agent {
  return {
    name: FIRST,
    paneId: 'pane-1',
    kind,
    status: 'idle',
    sessionRef: 'r1',
    completionSeq: undefined,
    ...patch,
  };
}

function rigOf(slot: SlotRecord, agent: Agent | undefined, over: Partial<RigOptions> = {}): Rig {
  return sessionRig({
    state: sampleState({ slots: [slot] }),
    herdr: {
      serverId: SERVER,
      workspaces: [SPACE],
      ...(agent === undefined ? {} : { agents: [agent] }),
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
    serverId: SERVER,
    ...patch,
  };
}

async function clear(rig: Rig, patch: Partial<ClearInput> = {}) {
  return drive(clearSession(rig.deps, input(patch))({}), rig.clock);
}

function silentPrompts(sent: string[]): WrapHerdr {
  return (base) => ({
    ...base,
    prompt: (_name, text) => {
      sent.push(text);
      return async () => Promise.resolve(ok(undefined));
    },
  });
}

describe('clear: unit tests generated from this BDD description: Given a used session of a slot whose run ended, When clearSession runs, Then only the agent-director clears it, with the clear command of the harness and a check that the session reference changed or the screen lost the run id, a failed check ends the harness and starts it again in the same pane, a dialog chrome or a blocked status gets no key and waits for a person while the words of the model on an idle screen are no dialog, a working or unknown agent gets no key into a dialog, and a stop deadline or a silent Herdr defers the clear', () => {
  it('[ADCL-01] a new session reference after the clear command is a cleared session', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    const result = await clear(rig);
    expect(valueOf(result)).toBe('cleared');
    const record = rig.cell.get().slots[0];
    expect(record?.session.state).toBe('cleared');
    expect(record?.session.sessionRef).toBe('session-1');
    expect(record?.session.clearedAt?.startsWith('2026-12-18T10:00:')).toBe(true);
    expect(callsOf(rig.herdr, 'prompt')).toStrictEqual([[FIRST, '/clear']]);
    expect(callsOf(rig.herdr, 'setToken')).toStrictEqual([['pane-1', 'summary', 'free']]);
    expect(callsOf(rig.herdr, 'renameWorkspace')).toStrictEqual([['ws-1', `${FIRST} ${SONNET}`]]);
  });

  it('[ADCL-02] no reference and a screen that lost the run id is a cleared session', async () => {
    const sent: string[] = [];
    const rig = rigOf(usedSlot(), agentOf({ sessionRef: undefined }), {
      wrap: silentPrompts(sent),
    });
    rig.herdr.setScreen(FIRST, 'visible', 'ready for input');
    const result = await clear(rig, { proofText: 'octo/mbp/mbp-worker-1@20261218T100000Z' });
    expect(valueOf(result)).toBe('cleared');
    expect(sent).toStrictEqual(['/clear']);
  });

  it('[ADCL-03] the clear command is /new for Codex and OpenCode and /clear for Claude and Grok', async () => {
    const seen: [HarnessKind, string][] = [];
    for (const kind of ['claude', 'codex', 'opencode', 'grok'] as const) {
      const rig = rigOf(usedSlot({ harness: kind }), agentOf({}, kind));
      await clear(rig);
      seen.push([kind, String(callsOf(rig.herdr, 'prompt')[0]?.[1])]);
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
    expect(callsOf(rig.herdr, 'prompt')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(callsOf(rig.herdr, 'startAgent')).toMatchObject([[{ name: FIRST, paneId: 'pane-1' }]]);
    expect(rig.cell.get().slots[0]?.model).toBe('claude-opus-5-5');
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
    expect(callsOf(rig.herdr, 'renameWorkspace')).toStrictEqual([
      ['ws-1', `${FIRST} claude-opus-5-5`],
    ]);
  });

  it('[ADCL-05] a session that is already clear is skipped and Herdr gets no call', async () => {
    const rig = rigOf(usedSlot({}, 'cleared'), agentOf());
    expect(valueOf(await clear(rig))).toBe('skipped');
    expect(rig.herdr.calls).toHaveLength(0);
  });

  it('[ADCL-06] a session that waits for a person is skipped, also when the answer changed', async () => {
    const rig = rigOf(usedSlot({}, 'needs-person'), agentOf());
    expect(valueOf(await clear(rig))).toBe('skipped');
    const ready = rigOf(usedSlot({}, 'cleared'), agentOf());
    const next = { harness: 'claude', model: 'claude-opus-5-5', vendor: 'claude' } as const;
    expect(valueOf(await clear(ready, { next }))).toBe('skipped');
    expect(rig.herdr.calls).toHaveLength(0);
    expect(ready.herdr.calls).toHaveLength(0);
  });

  it('[ADCL-07] an approval screen gets no key, one notification, and the clear goes on after it is answered', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.herdr.setScreen(FIRST, 'visible', APPROVAL);
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(callsOf(rig.herdr, 'prompt')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'sendKeys')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'notify')).toStrictEqual([
      [`agent-director: ${FIRST} waits for you`, '2. No'],
    ]);
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
    rig.herdr.setScreen(FIRST, 'visible', 'ready for input');
    expect(valueOf(await clear(rig))).toBe('cleared');
    expect(rig.deps.notices.size).toBe(0);
  });

  it('[ADCL-08] a clear that never changes the session ends the harness and starts it again in the same pane', async () => {
    const sent: string[] = [];
    const rig = rigOf(usedSlot(), agentOf(), { wrap: silentPrompts(sent) });
    rig.herdr.setScreen(FIRST, 'visible', 'Work order octo/mbp/mbp-worker-1@20261218T100000Z');
    expect(valueOf(await clear(rig))).toBe('restarted');
    expect(sent).toStrictEqual(['/clear', '/clear']);
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(callsOf(rig.herdr, 'startAgent')).toMatchObject([[{ name: FIRST, paneId: 'pane-1' }]]);
    expect(callsOf(rig.herdr, 'createWorkspace')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'closeWorkspace')).toHaveLength(0);
    expect(
      rig.log.events.find((event) => event.event === 'session-restarted')?.detail,
    ).toStrictEqual({
      reason: 'clear-failed',
    });
  });

  it('[ADCL-09] a harness that does not exit leaves the slot to a person with one notification', async () => {
    const sent: string[] = [];
    const rig = rigOf(usedSlot({ harness: 'opencode' }), agentOf({}, 'opencode'), {
      wrap: silentPrompts(sent),
    });
    expect(valueOf(await clear(rig))).toBe('needs-person');
    expect(rig.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(callsOf(rig.herdr, 'notify')).toHaveLength(1);
    expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(0);
  });

  it('[ADCL-10] an agent that still works after 60 seconds gets one esc and then the last resort', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'working' }));
    expect(valueOf(await clear(rig))).toBe('restarted');
    const keys = callsOf(rig.herdr, 'sendKeys');
    expect(keys[0]).toStrictEqual([FIRST, ['esc']]);
    expect(keys[1]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(callsOf(rig.herdr, 'prompt')).toHaveLength(0);
  });

  it('[ADCL-11] a deadline that passes during the settle defers the clear and keeps the state', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'working' }));
    const result = await clear(rig, { deadline: SAMPLE_TIME + 10_000 });
    expect(valueOf(result)).toBe('deferred');
    expect(rig.cell.get().slots[0]?.session.state).toBe('used');
    expect(callsOf(rig.herdr, 'sendKeys')).toHaveLength(0);
  });

  it('[ADCL-12] a Herdr that does not answer defers the clear and the op does not fail', async () => {
    const rig = rigOf(usedSlot(), agentOf());
    rig.herdr.failNext('agent', 'no-answer');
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
    expect(callsOf(rig.herdr, 'prompt')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(1);
  });

  it('[ADCL-15] a prompt that Herdr refuses as blocked is sent again once the screen is free', async () => {
    const sent: string[] = [];
    let first = true;
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({
        ...base,
        prompt: (name, text) => {
          sent.push(text);
          if (!first) return base.prompt(name, text);
          first = false;
          return failing('agent_blocked');
        },
      }),
    });
    expect(valueOf(await clear(rig))).toBe('cleared');
    expect(sent).toStrictEqual(['/clear', '/clear']);
  });

  it('[ADCL-16] a prompt that fails twice for another reason ends in the last resort', async () => {
    const rig = rigOf(usedSlot(), agentOf(), {
      wrap: (base) => ({ ...base, prompt: () => failing('failed') }),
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
    rig.herdr.setScreen(FIRST, 'visible', PROSE);
    expect(valueOf(await clear(rig))).toBe('cleared');
    expect(callsOf(rig.herdr, 'notify')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'prompt')).toStrictEqual([[FIRST, '/clear']]);
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
  });

  it('[ADCL-19] a blocked status with any screen gets no key and waits for a person', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'blocked' }));
    rig.herdr.setScreen(FIRST, 'visible', 'something nobody knows');
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(callsOf(rig.herdr, 'sendKeys')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'notify')).toHaveLength(1);
  });

  it('[ADCL-20] an agent of unknown status after 60 seconds gets no key: the slot waits for a person', async () => {
    const rig = rigOf(usedSlot(), agentOf({ status: 'unknown' }));
    rig.herdr.setScreen(FIRST, 'visible', 'a screen that Herdr cannot read');
    expect(valueOf(await clear(rig))).toBe('waiting');
    expect(callsOf(rig.herdr, 'sendKeys')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'prompt')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'notify')).toStrictEqual([
      [`agent-director: ${FIRST} waits for you`, 'a screen that Herdr cannot read'],
    ]);
  });

  it('[ADCL-21] a session that another life of the server started is ended and started again, with no clear command sent into it', async () => {
    const slot = usedSlot({
      session: {
        state: 'used',
        sessionRef: 'r1',
        clearedAt: null,
        startedIn: 'server-0',
        lastTryAt: null,
      },
    });
    const rig = rigOf(slot, agentOf());
    expect(valueOf(await clear(rig))).toBe('restarted');
    expect(callsOf(rig.herdr, 'prompt')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(1);
  });
});
