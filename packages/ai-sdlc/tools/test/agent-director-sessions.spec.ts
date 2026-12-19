import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { Answer } from '../agent-director/src/model.ts';
import type { Agent, Workspace } from '../agent-director/src/ports.ts';
import { ensureSlots, retryStart } from '../agent-director/src/sessions.ts';
import {
  sampleAnswer,
  sampleRun,
  sampleSlot,
  sampleState,
} from './support/agent-director/fixtures.ts';
import type { Rig, RigOptions, WrapHerdr } from './support/agent-director/session-kit.ts';
import {
  callsOf,
  drive,
  failing,
  methodsOf,
  notReady,
  SERVER,
  sessionRig,
  valueOf,
} from './support/agent-director/session-kit.ts';
import { SAMPLE_SWEEP_LOG } from './support/agent-director/fixtures.ts';

const SONNET = 'claude-sonnet-5-5';
const TRUST = 'Do you trust the files in this folder?\n1. Yes\n2. No';
const FIRST = 'mbp-worker-1';
const SPACE: Workspace = {
  workspaceId: 'ws-1',
  label: `${FIRST} ${SONNET}`,
  rootPaneId: 'pane-1',
  cwd: '/work/effect',
};

function answerOf(
  workers: number,
  model = SONNET,
  harness: 'claude' | 'opencode' = 'claude',
): Answer {
  return sampleAnswer({ lines: [{ harness, model, workers }] });
}

function agentOf(name: string, patch: Partial<Agent> = {}): Agent {
  return {
    name,
    paneId: 'pane-1',
    kind: 'claude',
    status: 'idle',
    sessionRef: 'session-0',
    completionSeq: undefined,
    ...patch,
  };
}

function existing(patch: Partial<RigOptions> = {}, slot = sampleSlot()): Rig {
  return sessionRig({
    state: sampleState({ slots: [slot] }),
    herdr: { serverId: SERVER, workspaces: [SPACE], agents: [agentOf(FIRST)] },
    ...patch,
  });
}

interface EnsureOver {
  readonly serverId?: string | undefined;
  readonly install?: readonly 'claude'[];
}

async function ensure(rig: Rig, answer: Answer, over: EnsureOver = {}) {
  const server = 'serverId' in over ? over.serverId : SERVER;
  return drive(
    ensureSlots(rig.deps, { answer, install: over.install ?? [], serverId: server })({}),
    rig.clock,
  );
}

function startsOf(rig: Rig): readonly string[] {
  return rig.cell.get().slots.map((slot) => slot.session.state);
}

function blockedAtStart(screen: string): WrapHerdr {
  return (base) => ({
    ...base,
    startAgent: (input) => async () => {
      await base.startAgent(input)({});
      base.setStatus(input.name, 'blocked');
      base.setScreen(input.name, 'visible', screen);
      return notReady();
    },
    sendKeys: (name, keys) => async () => {
      const sent = await base.sendKeys(name, keys)({});
      base.setStatus(name, 'idle');
      base.setScreen(name, 'visible', `claude model ${SONNET}`);
      return sent;
    },
  });
}

describe('sessions: unit tests generated from this BDD description: Given an answer, the state file and a fake Herdr, When ensureSlots and retryStart run, Then one workspace and one lasting harness session exist for each slot with the guarded environment, nothing is sent as a prompt, an existing session is reused only in the life of the Herdr server that started it, a changed answer restarts a slot with no run and waits for a slot with a run, and an unknown dialog or a missing model proof gives no key and no false ready, nothing is typed into a pane that is not proven to hold an idle shell, a harness of another life of the server is never taken over, and no workspace is ever closed', () => {
  it('[ADSE-01] three slots on an empty Herdr are made and started', async () => {
    const rig = sessionRig();
    const answer = sampleAnswer({
      lines: [
        { harness: 'claude', model: SONNET, workers: 2 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
      ],
    });
    const result = await ensure(rig, answer);
    const report = valueOf(result);
    expect(report?.reports.map((each) => each.start)).toStrictEqual(['ready', 'ready', 'ready']);
    expect(callsOf(rig.herdr, 'createWorkspace')).toMatchObject([
      [{ cwd: '/work/effect', label: `mbp-worker-1 ${SONNET}` }],
      [{ cwd: '/work/effect', label: `mbp-worker-2 ${SONNET}` }],
      [{ cwd: '/work/effect', label: 'mbp-worker-3 gpt-6-luna' }],
    ]);
    expect(callsOf(rig.herdr, 'startAgent')).toMatchObject([
      [{ name: 'mbp-worker-1', kind: 'claude', timeout: 120_000 }],
      [{ name: 'mbp-worker-2', kind: 'claude', timeout: 120_000 }],
      [{ name: 'mbp-worker-3', kind: 'codex', timeout: 120_000 }],
    ]);
    expect(callsOf(rig.herdr, 'prompt')).toHaveLength(0);
    expect(startsOf(rig)).toStrictEqual(['cleared', 'cleared', 'cleared']);
    expect(rig.cell.get().slots.map((slot) => slot.session.startedIn)).toStrictEqual([
      SERVER,
      SERVER,
      SERVER,
    ]);
  });

  it('[ADSE-02] a second start makes nothing and reuses every slot', async () => {
    const rig = sessionRig();
    await ensure(rig, answerOf(2));
    const before = rig.herdr.calls.length;
    const result = await ensure(rig, answerOf(2));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['reused', 'reused']);
    const after = methodsOf(rig.herdr).slice(before);
    expect(after.filter((method) => method !== 'workspaces' && method !== 'agents')).toStrictEqual(
      [],
    );
  });

  it('[ADSE-03] the environment line runs before the agent start, in the pane of a workspace that exists', async () => {
    const rig = existing({ herdr: { serverId: SERVER, workspaces: [SPACE] } });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    const methods = methodsOf(rig.herdr);
    expect(methods.indexOf('runInPane')).toBeLessThan(methods.indexOf('startAgent'));
    expect(callsOf(rig.herdr, 'createWorkspace')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'runInPane')).toMatchObject([
      ['pane-1', expect.stringContaining('export GH_CONFIG_DIR=')],
    ]);
    expect(callsOf(rig.herdr, 'runInPane')[0]?.[1]).not.toContain('ad-env-ok-');
  });

  it('[ADSE-04] the trust dialog of Claude Code at the start gets enter once and the slot is ready', async () => {
    const rig = sessionRig({ wrap: blockedAtStart(TRUST) });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    expect(callsOf(rig.herdr, 'sendKeys')).toStrictEqual([[FIRST, ['enter']]]);
    expect(rig.log.events.map((event) => event.event)).toContain('dialog-answered');
    expect(startsOf(rig)).toStrictEqual(['cleared']);
  });

  it('[ADSE-05] a changed model with no run restarts the harness in the same pane', async () => {
    const rig = existing();
    const result = await ensure(rig, answerOf(1, 'claude-opus-5-5'));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(callsOf(rig.herdr, 'startAgent')).toMatchObject([[{ name: FIRST, paneId: 'pane-1' }]]);
    expect(JSON.stringify(callsOf(rig.herdr, 'startAgent'))).toContain('claude-opus-5-5');
    expect(callsOf(rig.herdr, 'renameWorkspace')).toStrictEqual([
      ['ws-1', `${FIRST} claude-opus-5-5`],
    ]);
    expect(rig.cell.get().slots[0]?.model).toBe('claude-opus-5-5');
    expect(
      rig.log.events
        .filter((event) => event.event === 'session-restarted')
        .map((event) => event.detail),
    ).toStrictEqual([{ reason: 'answer-changed' }]);
  });

  it('[ADSE-06] a changed model with a run sends nothing and is kept for the clear after the run', async () => {
    const rig = existing({}, sampleSlot({ run: sampleRun(), phase: 'running' }));
    const result = await ensure(rig, answerOf(1, 'claude-opus-5-5'));
    const report = valueOf(result);
    expect(report?.reports.map((each) => each.start)).toStrictEqual(['reused']);
    expect(callsOf(rig.herdr, 'sendKeys')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(0);
    expect(report?.pendingChange.get(FIRST)).toStrictEqual({
      harness: 'claude',
      model: 'claude-opus-5-5',
      vendor: 'claude',
    });
  });

  it('[ADSE-07] a harness of another life of the server is ended and started again in the same pane', async () => {
    const slot = sampleSlot({
      session: {
        state: 'cleared',
        sessionRef: 's',
        clearedAt: null,
        startedIn: 's1',
        lastTryAt: null,
      },
    });
    const rig = existing(
      { herdr: { serverId: 's2', workspaces: [SPACE], agents: [agentOf(FIRST)] } },
      slot,
    );
    const result = await ensure(rig, answerOf(1), { serverId: 's2' });
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    const methods = methodsOf(rig.herdr);
    expect(methods.indexOf('sendKeys')).toBeLessThan(methods.indexOf('runInPane'));
    expect(methods.indexOf('runInPane')).toBeLessThan(methods.indexOf('startAgent'));
    expect(
      rig.log.events.find((event) => event.event === 'session-restarted')?.detail,
    ).toStrictEqual({
      reason: 'environment-unknown',
    });
    expect(rig.cell.get().slots[0]?.session.startedIn).toBe('s2');
  });

  it('[ADSE-08] Herdr prints no server id and the slot holds a run: the recover decides, no key is sent', async () => {
    const rig = existing({}, sampleSlot({ run: sampleRun(), phase: 'running' }));
    const result = await ensure(rig, answerOf(1), { serverId: undefined });
    const report = valueOf(result)?.reports[0];
    expect(report?.start).toBe('reused');
    expect(report?.why).toContain('the recover decides');
    expect(callsOf(rig.herdr, 'sendKeys')).toHaveLength(0);
  });

  it('[ADSE-09] the model is not on the start screen: the harness is ended and the slot is not started', async () => {
    const rig = sessionRig({ harness: { claude: { modelProof: /never-on-screen/u } } });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]).toStrictEqual({
      slot: FIRST,
      harness: 'claude',
      model: SONNET,
      start: 'not-started',
      why: 'model not confirmed',
    });
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(startsOf(rig)).toStrictEqual(['not-started']);
  });

  it('[ADSE-30] a model that is not confirmed leaves an event with the bottom of the start screen, so a person sees what the harness drew', async () => {
    const rig = sessionRig({ harness: { claude: { modelProof: /never-on-screen/u } } });
    await ensure(rig, answerOf(1));
    const event = rig.log.events.find((entry) => entry.event === 'model-not-confirmed');
    expect(event?.slot).toBe(FIRST);
    expect(JSON.stringify(event?.detail)).toContain(`claude model ${SONNET}`);
  });

  it('[ADSE-31] a model that is not confirmed because the screen cannot be read leaves the event with no screen', async () => {
    const rig = sessionRig({
      noProof: true,
      wrap: (base) => ({ ...base, read: () => failing('failed') }),
    });
    await ensure(rig, answerOf(1));
    const event = rig.log.events.find((entry) => entry.event === 'model-not-confirmed');
    expect(event?.detail).toStrictEqual({ screen: '' });
  });

  it('[ADSE-10] a harness with no proof pattern is never ready', async () => {
    const rig = sessionRig({ noProof: true });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.why).toBe('model not confirmed');
  });

  it('[ADSE-11] a slot name that another machine holds fails before any Herdr call', async () => {
    const rig = sessionRig();
    const at = new Date(Date.UTC(2026, 11, 17, 10)).toISOString();
    rig.tracker.addComment(SAMPLE_SWEEP_LOG, {
      id: 1,
      url: 'https://example.test/1',
      author: 'ann',
      createdAt: at,
      updatedAt: at,
      body: `CONTRIBUTE START 2026-12-17T10:00:00Z start=ann/box@20261217T100000Z login=ann machine=box prefix=mbp slots=${FIRST}:claude:${SONNET}`,
    });
    const result = await ensure(rig, answerOf(1));
    expect(result.kind === 'failure' ? result.error.name : 'none').toBe('CheckFailed');
    expect(rig.herdr.calls).toHaveLength(0);
  });

  it('[ADSE-12] an empty prefix fails before any Herdr call', async () => {
    const rig = sessionRig();
    const result = await ensure(rig, sampleAnswer({ prefix: '' }));
    expect(result.kind === 'failure' ? result.error.message : 'none').toBe(
      'the prefix is necessary (epic §A1, decision 18)',
    );
    expect(rig.herdr.calls).toHaveLength(0);
  });

  it('[ADSE-13] one slot that is not ready in time does not stop the others', async () => {
    const rig = sessionRig({
      wrap: (base) => ({
        ...base,
        startAgent: (input) =>
          input.name === 'mbp-worker-2' ? failing('timeout') : base.startAgent(input),
      }),
    });
    const result = await ensure(rig, answerOf(3));
    const reports = valueOf(result)?.reports ?? [];
    expect(reports.map((each) => each.start)).toStrictEqual(['ready', 'not-started', 'ready']);
    expect(reports[1]?.why).toBe('timeout: fake timeout');
  });

  it('[ADSE-14] an unknown dialog at the start gets no key, one notification, and needs a person', async () => {
    const rig = sessionRig({ wrap: blockedAtStart('Choose a theme\n 1. Dark\n 2. Light') });
    const result = await ensure(rig, answerOf(1));
    const report = valueOf(result)?.reports[0];
    expect(report?.start).toBe('needs-person');
    expect(report?.why).toBe('unknown start dialog: 2. Light');
    expect(callsOf(rig.herdr, 'sendKeys')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'notify')).toStrictEqual([
      [`agent-director: ${FIRST} waits for you`, '2. Light'],
    ]);
    expect(startsOf(rig)).toStrictEqual(['not-started']);
    expect(callsOf(rig.herdr, 'setToken')).toContainEqual(['pane-1', 'summary', 'needs you']);
  });

  it('[ADSE-15] a shell that does not answer gives no agent start', async () => {
    const rig = sessionRig();
    rig.herdr.failNext('waitOutput', 'timeout');
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.why).toBe('the shell of the pane did not answer');
    expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(0);
  });

  it('[ADSE-16] a refused workspace create closes nothing, leaves what this call made for the next start and keeps an earlier workspace', async () => {
    let creates = 0;
    const rig = existing({
      wrap: (base) => ({
        ...base,
        createWorkspace: (input) => {
          creates += 1;
          return creates === 2 ? failing('failed') : base.createWorkspace(input);
        },
      }),
    });
    const result = await ensure(rig, answerOf(3));
    expect(result.kind === 'failure' ? result.error.name : 'none').toBe('HerdrError');
    expect(callsOf(rig.herdr, 'closeWorkspace')).toHaveLength(0);
    expect(rig.log.events.some((event) => event.event === 'workspace-left')).toBe(true);
    expect(rig.cell.get().slots.map((slot) => slot.slot)).toStrictEqual([FIRST]);
  });

  it('[ADSE-17] a crash that left a workspace with the label of a slot reuses that workspace', async () => {
    const left: Workspace = {
      workspaceId: 'ws-7',
      label: `${FIRST} ${SONNET}`,
      rootPaneId: 'pane-7',
      cwd: '/work/effect',
    };
    const rig = sessionRig({ herdr: { serverId: SERVER, workspaces: [left] } });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(callsOf(rig.herdr, 'createWorkspace')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'runInPane')[0]?.[0]).toBe('pane-7');
    expect(rig.cell.get().slots[0]?.herdr).toStrictEqual({ workspaceId: 'ws-7', paneId: 'pane-7' });
  });

  it('[ADSE-18] a harness that Herdr resumed in the pane is ended before the environment line runs', async () => {
    const rig = existing({
      herdr: { serverId: SERVER, workspaces: [SPACE], agents: [agentOf('pane-1')] },
    });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual(['pane-1', ['ctrl+c', 'ctrl+c']]);
    const methods = methodsOf(rig.herdr);
    expect(methods.indexOf('sendKeys')).toBeLessThan(methods.indexOf('runInPane'));
  });

  it('[ADSE-19] an integration that does not install is a warning and the slot still starts', async () => {
    const rig = sessionRig();
    rig.herdr.failNext('installIntegration', 'failed');
    const result = await ensure(rig, answerOf(1), { install: ['claude'] });
    const report = valueOf(result);
    expect(report?.warnings).toStrictEqual([
      'claude: herdr integration install failed (failed). The check of a clear uses the screen.',
    ]);
    expect(report?.reports[0]?.start).toBe('ready');
  });

  it('[ADSE-20] a harness that does not exit leaves the pane to the other program', async () => {
    const slot = sampleSlot({
      harness: 'opencode',
      model: 'openrouter/glm-5',
      vendor: 'openrouter',
    });
    const rig = sessionRig({
      state: sampleState({ slots: [slot] }),
      herdr: {
        serverId: SERVER,
        workspaces: [SPACE],
        agents: [agentOf('pane-1', { kind: 'opencode' })],
      },
    });
    const result = await ensure(rig, answerOf(1, 'openrouter/glm-5', 'opencode'));
    expect(valueOf(result)?.reports[0]?.why).toBe('another program holds the pane');
    expect(callsOf(rig.herdr, 'runInPane')).toHaveLength(0);
  });

  it('[ADSE-21] a slot that is not in the answer and holds no run leaves the state and keeps its workspace and session open', async () => {
    const gone = sampleSlot({
      slot: 'mbp-worker-9',
      herdr: { workspaceId: 'ws-9', paneId: 'pane-9' },
    });
    const rig = existing({}, sampleSlot());
    await rig.cell.update((state) => ({ ...state, slots: [...state.slots, gone] }))({});
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.retiring).toStrictEqual([]);
    expect(callsOf(rig.herdr, 'closeWorkspace')).toHaveLength(0);
    expect(valueOf(result)?.warnings).toStrictEqual([
      'mbp-worker-9: left its Herdr workspace ws-9 open; a person closes it',
    ]);
    expect(rig.log.events.find((event) => event.event === 'slot-retired')?.slot).toBe(
      'mbp-worker-9',
    );
    expect(rig.cell.get().slots.map((slot) => slot.slot)).toStrictEqual([FIRST]);
  });

  it('[ADSE-22] a slot that is not in the answer and holds a run ends its run first', async () => {
    const busy = sampleSlot({ slot: 'mbp-worker-9', run: sampleRun(), phase: 'running' });
    const rig = existing();
    await rig.cell.update((state) => ({ ...state, slots: [...state.slots, busy] }))({});
    const result = await ensure(rig, answerOf(1));
    const report = valueOf(result);
    expect(report?.retiring).toStrictEqual(['mbp-worker-9']);
    expect(report?.warnings).toStrictEqual([
      'mbp-worker-9 is not in your answer; it ends its run first',
    ]);
    expect(callsOf(rig.herdr, 'closeWorkspace')).toHaveLength(0);
  });

  it('[ADSE-23] retryStart takes a slot that turned idle once its screen proves the model', async () => {
    const stuck = sampleSlot({
      session: {
        state: 'not-started',
        sessionRef: null,
        clearedAt: null,
        startedIn: SERVER,
        lastTryAt: null,
      },
    });
    const rig = existing({}, stuck);
    rig.herdr.setScreen(FIRST, 'visible', `claude model ${SONNET}`);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, serverId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(startsOf(rig)).toStrictEqual(['cleared']);
  });

  it('[ADSE-24] retryStart waits for five minutes after the last try', async () => {
    const stuck = sampleSlot({
      session: {
        state: 'not-started',
        sessionRef: null,
        clearedAt: null,
        startedIn: null,
        lastTryAt: '2026-12-18T10:00:00Z',
      },
    });
    const rig = existing({}, stuck);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, serverId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'not-started', why: 'waits' });
    expect(rig.herdr.calls).toHaveLength(0);
  });

  it('[ADSE-25] retryStart answers a known start dialog that a person left open', async () => {
    const stuck = sampleSlot({
      session: {
        state: 'not-started',
        sessionRef: null,
        clearedAt: null,
        startedIn: SERVER,
        lastTryAt: null,
      },
    });
    const rig = existing({ wrap: blockedAtStart(TRUST) }, stuck);
    rig.herdr.setStatus(FIRST, 'blocked');
    rig.herdr.setScreen(FIRST, 'visible', TRUST);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, serverId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.herdr, 'sendKeys')).toStrictEqual([[FIRST, ['enter']]]);
  });

  it('[ADSE-26] retryStart of a slot whose agent is gone runs the full start', async () => {
    const stuck = sampleSlot({
      session: {
        state: 'not-started',
        sessionRef: null,
        clearedAt: null,
        startedIn: null,
        lastTryAt: null,
      },
    });
    const rig = existing({ herdr: { serverId: SERVER, workspaces: [SPACE] } }, stuck);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, serverId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(1);
  });

  it('[ADSE-27] a slot of needs-person with no run starts again at the next go of a person', async () => {
    const waiting = sampleSlot({
      session: {
        state: 'needs-person',
        sessionRef: null,
        clearedAt: null,
        startedIn: SERVER,
        lastTryAt: null,
      },
    });
    const rig = existing({}, waiting);
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(
      rig.log.events.find((event) => event.event === 'session-restarted')?.detail,
    ).toStrictEqual({
      reason: 'person-go',
    });
    expect(startsOf(rig)).toStrictEqual(['cleared']);
  });

  it('[ADSE-28] the state file cannot be written: ensureSlots fails with StateError', async () => {
    const rig = sessionRig();
    rig.files.failNextWrite();
    const result = await ensure(rig, answerOf(1));
    expect(result.kind === 'failure' ? result.error.name : 'none').toBe('StateError');
  });

  it('[ADSE-29] a chosen job gets a slot with its role, and its pane has the job variables and keeps gh and git push (valid)', async () => {
    const rig = sessionRig();
    const answer = sampleAnswer({
      jobs: [{ job: 'sweep', harness: 'claude', model: SONNET, everyMinutes: 5 }],
    });
    const result = await drive(
      ensureSlots(rig.deps, { answer, install: [], serverId: SERVER, jobs: ['sweep'] })({}),
      rig.clock,
    );
    expect(valueOf(result)?.reports.map((report) => report.slot)).toStrictEqual([
      'mbp-worker-1',
      'mbp-sweep',
    ]);
    expect(rig.cell.get().slots.map((slot) => slot.role)).toStrictEqual(['worker', 'sweep']);
    const lines = callsOf(rig.herdr, 'runInPane').map((call) => String(call[1]));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('GIT_CONFIG_KEY_0');
    expect(lines[1]).toContain('AGENT_DIRECTOR_JOB');
    expect(lines[1]).not.toContain('GH_CONFIG_DIR');
    expect(lines[1]).not.toContain('GIT_CONFIG_KEY_0');
  });

  it('[ADSE-30] a job slot that the answer no longer names is retired like a worker slot (valid)', async () => {
    const sweep = sampleSlot({ slot: 'mbp-sweep', role: 'sweep', herdr: null });
    const rig = sessionRig({ state: sampleState({ slots: [sweep] }) });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.retiring).toStrictEqual([]);
    expect(rig.cell.get().slots.map((slot) => slot.slot)).toStrictEqual(['mbp-worker-1']);
  });

  it('[ADSE-31] a job slot with a run is not removed and ends its run first (exceptional)', async () => {
    const sweep = sampleSlot({
      slot: 'mbp-sweep',
      role: 'sweep',
      herdr: null,
      run: sampleRun(),
    });
    const rig = sessionRig({ state: sampleState({ slots: [sweep] }) });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.retiring).toStrictEqual(['mbp-sweep']);
    expect(rig.cell.get().slots.map((slot) => slot.slot)).toContain('mbp-sweep');
  });

  it('[ADSE-32] a job whose model has no vendor fails with a CheckFailed that names the job (invalid)', async () => {
    const rig = sessionRig();
    const answer = sampleAnswer({
      lines: [],
      jobs: [{ job: 'watch', harness: 'claude', model: SONNET, everyMinutes: 15 }],
    });
    const result = await drive(
      ensureSlots(
        { ...rig.deps, vendorOf: () => undefined },
        { answer, install: [], serverId: SERVER, jobs: ['watch'] },
      )({}),
      rig.clock,
    );
    expect(result.kind === 'failure' ? result.error.message : 'none').toContain(
      'watch cannot start',
    );
  });

  it('[ADSE-38] an agent that only the list of agents shows in the pane is the occupant: it is ended before the environment line', async () => {
    const hidden: WrapHerdr = (base) => ({
      ...base,
      agent: (name) =>
        name === 'pane-1' ? async () => Promise.resolve(ok(undefined)) : base.agent(name),
    });
    const rig = sessionRig({
      wrap: hidden,
      herdr: { serverId: SERVER, workspaces: [SPACE], agents: [agentOf('someone-else')] },
    });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual(['pane-1', ['ctrl+c', 'ctrl+c']]);
    const methods = methodsOf(rig.herdr);
    expect(methods.indexOf('sendKeys')).toBeLessThan(methods.indexOf('runInPane'));
  });

  it('[ADSE-39] a pane whose foreground is not a shell gets no typed line and the slot is not started', async () => {
    const rig = sessionRig({ herdr: { serverId: SERVER, workspaces: [SPACE] } });
    rig.herdr.setForeground('pane-1', ['vim']);
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]).toStrictEqual({
      slot: FIRST,
      harness: 'claude',
      model: SONNET,
      start: 'not-started',
      why: 'another program runs in the pane: vim',
    });
    expect(callsOf(rig.herdr, 'runInPane')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'sendKeys')).toHaveLength(0);
  });

  it('[ADSE-40] a pane whose foreground Herdr cannot tell is not proven idle: nothing is typed', async () => {
    const rig = sessionRig({ herdr: { serverId: SERVER, workspaces: [SPACE] } });
    rig.herdr.setForeground('pane-1', undefined);
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('not-started');
    expect(valueOf(result)?.reports[0]?.why).toBe('the pane is not proven to hold an idle shell');
    expect(callsOf(rig.herdr, 'runInPane')).toHaveLength(0);
  });

  it('[ADSE-41] a refused foreground or agent list gives no typed line and names the Herdr code', async () => {
    const first = sessionRig({ herdr: { serverId: SERVER, workspaces: [SPACE] } });
    first.herdr.failNext('foreground', 'failed');
    expect(valueOf(await ensure(first, answerOf(1)))?.reports[0]?.why).toBe('herdr: failed');
    expect(callsOf(first.herdr, 'runInPane')).toHaveLength(0);
    let lists = 0;
    const second = sessionRig({
      herdr: { serverId: SERVER, workspaces: [SPACE] },
      wrap: (base) => ({
        ...base,
        agents: () => {
          lists += 1;
          return lists === 1 ? base.agents() : failing('failed');
        },
      }),
    });
    expect(valueOf(await ensure(second, answerOf(1)))?.reports[0]?.why).toBe('herdr: failed');
    expect(callsOf(second.herdr, 'runInPane')).toHaveLength(0);
  });

  it('[ADSE-42] a login shell and a shell with a path are shells', async () => {
    for (const programs of [['-zsh'], ['/bin/bash'], ['fish', 'zsh'], []]) {
      const rig = sessionRig({ herdr: { serverId: SERVER, workspaces: [SPACE] } });
      rig.herdr.setForeground('pane-1', programs);
      const result = await ensure(rig, answerOf(1));
      expect(valueOf(result)?.reports[0]?.start).toBe('ready');
      expect(callsOf(rig.herdr, 'runInPane')).toHaveLength(1);
    }
  });

  it('[ADSE-43] retryStart never takes an idle agent that this life of the server did not start: it ends it and starts again', async () => {
    for (const startedIn of [null, 'server-0']) {
      const stuck = sampleSlot({
        session: {
          state: 'not-started',
          sessionRef: null,
          clearedAt: null,
          startedIn,
          lastTryAt: null,
        },
      });
      const rig = existing({}, stuck);
      rig.herdr.setScreen(FIRST, 'visible', `claude model ${SONNET}`);
      const result = await drive(
        retryStart(rig.deps, { slot: FIRST, serverId: SERVER })({}),
        rig.clock,
      );
      expect(valueOf(result)).toStrictEqual({ start: 'ready' });
      const methods = methodsOf(rig.herdr);
      expect(methods.indexOf('sendKeys')).toBeLessThan(methods.indexOf('runInPane'));
      expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(1);
      expect(rig.cell.get().slots[0]?.session.startedIn).toBe(SERVER);
    }
  });

  it('[ADSE-44] the server id is read again: a restart between the ensure and the retry makes the agent foreign', async () => {
    let id = SERVER;
    const rig = existing(
      {
        wrap: (base) => ({ ...base, serverID: () => async () => Promise.resolve(ok(id)) }),
      },
      sampleSlot({
        session: {
          state: 'not-started',
          sessionRef: null,
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      }),
    );
    rig.herdr.setScreen(FIRST, 'visible', `claude model ${SONNET}`);
    id = 'server-2';
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, serverId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual(['pane-1', ['ctrl+c', 'ctrl+c']]);
    expect(callsOf(rig.herdr, 'startAgent')).toHaveLength(1);
    expect(rig.cell.get().slots[0]?.session.startedIn).toBe('server-2');
  });

  it('[ADSE-45] a Herdr that prints no server id never gets an agent adopted and the start records no id', async () => {
    const rig = existing(
      {
        herdr: { workspaces: [SPACE], agents: [agentOf(FIRST)] },
      },
      sampleSlot({
        session: {
          state: 'not-started',
          sessionRef: null,
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      }),
    );
    rig.herdr.setScreen(FIRST, 'visible', `claude model ${SONNET}`);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, serverId: undefined })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.herdr, 'sendKeys')[0]).toStrictEqual(['pane-1', ['ctrl+c', 'ctrl+c']]);
    expect(rig.cell.get().slots[0]?.session.startedIn).toBeNull();
  });

  it('[ADSE-46] a labelled workspace with no pane that can be read is not closed: the slot needs a person', async () => {
    const left: Workspace = {
      workspaceId: 'ws-7',
      label: `${FIRST} ${SONNET}`,
      rootPaneId: undefined,
      cwd: '/work/effect',
    };
    const rig = sessionRig({ herdr: { serverId: SERVER, workspaces: [left] } });
    const result = await ensure(rig, answerOf(1));
    const report = valueOf(result)?.reports[0];
    expect(report?.start).toBe('needs-person');
    expect(report?.why).toBe('the Herdr workspace ws-7 has no pane that can be read');
    expect(callsOf(rig.herdr, 'closeWorkspace')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'createWorkspace')).toHaveLength(0);
    expect(callsOf(rig.herdr, 'runInPane')).toHaveLength(0);
  });
});
