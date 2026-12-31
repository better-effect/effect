import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { CheckFailed, StateError } from '@better-effect/zf-model';
import type { Answer, JobName } from '@better-effect/zf-model';
import type { Agent } from '@better-effect/zf-session-host-contract';
import type { SessionDeps } from '../src/session-kit.ts';
import { ensureSlots } from '../src/sessions.ts';
import { retryStart, startSession } from '../src/session-start.ts';
import type { SlotOwner, SlotPlan } from '../src/slots.ts';
import {
  sampleAnswer,
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { parkSlot } from '@better-effect/zf-state';
import type { Rig, RigOptions, WrapCore } from '../src/testkit/session-kit.ts';
import {
  callsOf,
  drive,
  failing,
  methodsOf,
  HOME,
  RIG_PLACE,
  SERVER,
  valueOf,
} from '../src/testkit/session-kit.ts';
import { dialogRig } from './support/dialog-rig.ts';

type NameChecker = SessionDeps['checkNames'];

interface NameCall {
  readonly plans: readonly SlotPlan[];
  readonly self: SlotOwner;
  readonly methodsBefore: readonly string[];
}

function spiedNames(rig: Rig, answer: (call: NameCall) => ReturnType<NameChecker>) {
  const calls: NameCall[] = [];
  const checkNames: NameChecker = (input): ReturnType<NameChecker> => {
    const call = { plans: input.plans, self: input.self, methodsBefore: methodsOf(rig.core) };
    calls.push(call);
    return answer(call);
  };
  return { calls, deps: { ...rig.deps, checkNames } satisfies SessionDeps };
}

const NAMES_OK = (): Op<{ readonly log: number }, CheckFailed | StateError> => async () =>
  Promise.resolve(ok({ log: SAMPLE_SWEEP_LOG }));

const SONNET = 'claude-sonnet-5-5';
const placeKeys = {
  placeKeyFiles: (root: string): readonly string[] => [
    `${root}/.claude/settings.json`,
    `${root}/.claude/settings.local.json`,
  ],
  placeKeyKind: (text: string): 'clean' | 'key' | 'unreadable' => {
    if (!text.startsWith('{')) return 'unreadable';
    return text.includes('API_KEY') ? 'key' : 'clean';
  },
} as const;
const TRUST = 'Do you trust the files in this folder?\n1. Yes\n2. No';
const FIRST = 'mbp-worker-1';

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
    address: 't1',
    kind: 'claude',
    status: 'idle',
    turn: 0,
    ...patch,
  };
}

function existing(patch: Partial<RigOptions> = {}, slot = sampleSlot()): Rig {
  return dialogRig({
    state: sampleState({ slots: [slot] }),
    core: { coreId: SERVER, agents: [agentOf(FIRST)] },
    ...patch,
  });
}

interface EnsureOver {
  readonly coreId?: string | undefined;
  readonly jobs?: readonly JobName[];
  readonly leftOut?: readonly string[];
}

async function ensure(rig: Rig, answer: Answer, over: EnsureOver = {}) {
  const server = 'coreId' in over ? over.coreId : SERVER;
  const leftOut = over.leftOut === undefined ? {} : { leftOut: over.leftOut };
  return drive(ensureSlots(rig.deps, { answer, coreId: server, ...leftOut })({}), rig.clock);
}

async function ensureStarted(rig: Rig, answer: Answer, over: EnsureOver = {}) {
  const server = 'coreId' in over ? over.coreId : SERVER;
  const input = { answer, coreId: server, ...(over.jobs === undefined ? {} : { jobs: over.jobs }) };
  const first = await drive(ensureSlots(rig.deps, input)({}), rig.clock);
  if (first.kind !== 'ok') return first;
  const reports = [];
  for (const report of first.value.reports) {
    if (report.start !== 'ready') {
      reports.push(report);
      continue;
    }
    const started = await drive(
      startSession(rig.deps, {
        slot: report.slot,
        harness: report.harness,
        model: report.model,
        coreId: server,
        place: RIG_PLACE,
      })({}),
      rig.clock,
    );
    const result = valueOf(started);
    reports.push(
      result === undefined
        ? report
        : {
            ...report,
            start: result.start,
            why: result.start === 'ready' ? undefined : result.why,
          },
    );
  }
  return ok({ ...first.value, reports });
}

function startsOf(rig: Rig): readonly string[] {
  return rig.cell.get().slots.map((slot) => slot.session.state);
}

function harnessLine(text: string): boolean {
  return text.startsWith('/bin/sh -c ');
}

function blockedAtStart(screen: string): WrapCore {
  return (base) => ({
    ...base,
    send: (name, text) => async () => {
      const sent = await base.send(name, text)({});
      if (harnessLine(text)) {
        base.setStatus(name, 'blocked');
        base.setScreen(name, screen);
      }
      return sent;
    },
    keys: (name, keys) => async () => {
      const sent = await base.keys(name, keys)({});
      base.setStatus(name, 'idle');
      base.setScreen(name, `claude model ${SONNET}`);
      return sent;
    },
  });
}

function sendsOf(rig: Rig): readonly string[] {
  return callsOf(rig.core, 'send').map((args) => String(args[1]));
}

function isEnvSend(text: string): boolean {
  return text.includes('export ') || text.startsWith(`. '${HOME}/session-env/`);
}

function envSends(rig: Rig): readonly string[] {
  return sendsOf(rig)
    .filter(isEnvSend)
    .map((text) => {
      const file = /^\. '([^']+)'/u.exec(text)?.[1];
      return (file === undefined ? undefined : rig.written.get(file)) ?? text;
    });
}

function harnessSends(rig: Rig): readonly string[] {
  const root = `'${RIG_PLACE.root}' `;
  return sendsOf(rig)
    .filter(harnessLine)
    .map((text) => text.slice(text.indexOf(root) + root.length));
}

function firstIndex(rig: Rig, method: string, test: (args: readonly unknown[]) => boolean): number {
  return rig.core.calls.findIndex((call) => call.method === method && test(call.args));
}

describe("sessions: unit tests generated from this BDD description: Given an answer, the state file and a fake herdr-core, When ensureSlots and retryStart run, Then one terminal and one lasting harness session exist for each slot with the guarded environment, nothing is sent as a work order, an existing session is reused only in the life of the herdr-core that started it and at the same address, a terminal that is not the director's blocks its slot, a changed answer restarts a slot with no run and waits for a slot with a run, and an unknown dialog, a missing model proof or the echo of the typed harness line gives no key and no false ready, nothing is typed into a terminal that is not proven to hold an idle shell, a harness of another life of the core is never taken over, the address that herdr-core reports for a slot is the address that the state file keeps, and no terminal is ever ended or closed, and the slot names are checked through the checkNames dependency before any terminal is read, a failure of that check stops the ensure with the same error (ADSE-49, ADSE-50, ADSE-51), and a restart that goes on with the same slots checks no names and leaves the start of a worker session to the loop (CLF-30, CLF-31)", () => {
  it('[ADSE-01] three slots on an empty herdr-core are opened and started', async () => {
    const rig = dialogRig();
    const answer = sampleAnswer({
      lines: [
        { harness: 'claude', model: SONNET, workers: 2 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
      ],
    });
    const result = await ensureStarted(rig, answer);
    const report = valueOf(result);
    expect(report?.reports.map((each) => each.start)).toStrictEqual(['ready', 'ready', 'ready']);
    expect(callsOf(rig.core, 'open')).toMatchObject([
      [{ name: 'mbp-worker-1', cwd: '/work/effect', where: `mbp-worker-1 ${SONNET}` }],
      [{ name: 'mbp-worker-2', cwd: '/work/effect', where: `mbp-worker-2 ${SONNET}` }],
      [{ name: 'mbp-worker-3', cwd: '/work/effect', where: 'mbp-worker-3 gpt-6-luna' }],
    ]);
    expect(harnessSends(rig).map((line) => line.split(' ')[0])).toStrictEqual([
      "'claude'",
      "'claude'",
      "'codex'",
    ]);
    expect(envSends(rig)).toHaveLength(3);
    expect(startsOf(rig)).toStrictEqual(['cleared', 'cleared', 'cleared']);
    expect(rig.cell.get().slots.map((slot) => slot.session.startedIn)).toStrictEqual([
      SERVER,
      SERVER,
      SERVER,
    ]);
    expect(rig.cell.get().slots.map((slot) => slot.terminal)).toStrictEqual([
      { name: 'mbp-worker-1', address: 't1' },
      { name: 'mbp-worker-2', address: 't2' },
      { name: 'mbp-worker-3', address: 't3' },
    ]);
  });

  it('[ADSE-02] a second ensure opens nothing, types nothing and ends nothing on slots that hold no harness (valid)', async () => {
    const rig = dialogRig();
    await ensure(rig, answerOf(2));
    const before = rig.core.calls.length;
    const result = await ensure(rig, answerOf(2));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready', 'ready']);
    const after = rig.core.calls.slice(before).map((call) => call.method);
    expect(after.filter((method) => ['open', 'send', 'keys'].includes(method))).toStrictEqual([]);
  });

  it('[ADSE-03] the environment line is typed before the harness line, into a terminal that exists', async () => {
    const rig = existing({ core: { coreId: SERVER, terminals: [{ name: FIRST, address: 't1' }] } });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    expect(callsOf(rig.core, 'open')).toHaveLength(0);
    const texts = sendsOf(rig);
    expect(texts[0]?.startsWith(`. '${HOME}/session-env/${FIRST}.sh' && `)).toBe(true);
    expect(rig.written.get(`${HOME}/session-env/${FIRST}.sh`)).toContain('export GH_CONFIG_DIR=');
    expect(texts[0]).not.toContain('ad-env-ok-');
    expect(texts[1]?.startsWith('/bin/sh -c ')).toBe(true);
    expect(harnessSends(rig)[0]?.startsWith("'claude' '--model'")).toBe(true);
    expect(rig.core.labelsOf(FIRST)?.['ad-harness']).toBe('claude');
  });

  it('[ADSE-04] the trust screen of Claude Code at the start gets no key and the start needs a person with the step (invalid)', async () => {
    const rig = dialogRig({ wrap: blockedAtStart(TRUST) });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['needs-person']);
    expect(valueOf(result)?.reports.map((each) => each.why)).toStrictEqual([
      'trust-folder: Claude Code asks to trust this folder. Do the one-time trust step in ai-sdlc/humans-readme/prerequisites.md.',
    ]);
    expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
    const names = rig.log.events.map((event) => event.event);
    expect(names).toContain('start-screen-known');
    expect(names).not.toContain('dialog-answered');
  });

  it('[ADSE-60] a place with a project settings file that sets an API key ends the start needs-person and names the file (invalid)', async () => {
    const file = `${RIG_PLACE.root}/.claude/settings.local.json`;
    const rig = dialogRig({
      seeded: { [file]: '{"env":{"ANTHROPIC_API_KEY":"x"}}' },
      harness: { claude: placeKeys },
    });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['needs-person']);
    expect(valueOf(result)?.reports.map((each) => each.why)).toStrictEqual([
      `the place sets an API key in ${file}`,
    ]);
    expect(harnessSends(rig)).toStrictEqual([]);
    expect(rig.cell.get().holds).toMatchObject([
      { scope: `slot:${FIRST}`, cause: 'start-screen', evidence: 'settings file' },
    ]);
  });

  it('[ADSE-61] a project settings file with only hooks and a place with no settings file both start (valid)', async () => {
    const file = `${RIG_PLACE.root}/.claude/settings.json`;
    const hooked = dialogRig({
      seeded: { [file]: '{"hooks":{}}' },
      harness: { claude: placeKeys },
    });
    const first = await ensureStarted(hooked, answerOf(1));
    expect(valueOf(first)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    const bare = dialogRig({ harness: { claude: placeKeys } });
    const second = await ensureStarted(bare, answerOf(1));
    expect(valueOf(second)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
  });

  it('[ADSE-62] an unreadable project settings file ends the start needs-person with cannot be read (exceptional)', async () => {
    const file = `${RIG_PLACE.root}/.claude/settings.json`;
    const rig = dialogRig({ seeded: { [file]: 'not json' }, harness: { claude: placeKeys } });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports.map((each) => each.why)).toStrictEqual([
      `the project settings ${file} cannot be read`,
    ]);
  });

  it('[ADSE-05] a changed model with no run ends the harness in the same terminal and starts none (valid)', async () => {
    const rig = existing();
    const result = await ensure(rig, answerOf(1, 'claude-opus-5-5'));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(callsOf(rig.core, 'open')).toHaveLength(0);
    expect(harnessSends(rig)).toHaveLength(0);
    expect(callsOf(rig.core, 'label')).toContainEqual([
      FIRST,
      { where: `${FIRST} claude-opus-5-5` },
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
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(report?.pendingChange.get(FIRST)).toStrictEqual({
      harness: 'claude',
      model: 'claude-opus-5-5',
      vendor: 'claude',
    });
  });

  it('[ADSE-07] a harness of another life of the core is ended in the same terminal and none is started (valid)', async () => {
    const slot = sampleSlot({
      session: { state: 'cleared', clearedAt: null, startedIn: 's1', lastTryAt: null },
    });
    const rig = existing({ core: { coreId: 's2', agents: [agentOf(FIRST)] } }, slot);
    const result = await ensure(rig, answerOf(1), { coreId: 's2' });
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    expect(firstIndex(rig, 'keys', () => true)).toBeGreaterThanOrEqual(0);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(
      rig.log.events.find((event) => event.event === 'session-restarted')?.detail,
    ).toStrictEqual({ reason: 'environment-unknown' });
    expect(rig.cell.get().slots[0]?.session.startedIn).toBe('s2');
  });

  it('[ADSE-08] herdr-core prints no id and the slot holds a run: the recover decides, no key is sent', async () => {
    const rig = existing({}, sampleSlot({ run: sampleRun(), phase: 'running' }));
    const result = await ensure(rig, answerOf(1), { coreId: undefined });
    const report = valueOf(result)?.reports[0];
    expect(report?.start).toBe('reused');
    expect(report?.why).toContain('the recover decides');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
  });

  it('[ADSE-09] the model is not on the start screen: the harness is ended and the slot is not started', async () => {
    const rig = dialogRig({ harness: { claude: { modelProof: /never-on-screen/u } } });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]).toStrictEqual({
      slot: FIRST,
      harness: 'claude',
      model: SONNET,
      start: 'not-started',
      why: 'model not confirmed',
    });
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(startsOf(rig)).toStrictEqual(['not-started']);
  });

  it('[ADSE-30] a model that is not confirmed leaves an event with the bottom of the start screen, so a person sees what the harness drew', async () => {
    const rig = dialogRig({ harness: { claude: { modelProof: /never-on-screen/u } } });
    await ensureStarted(rig, answerOf(1));
    const event = rig.log.events.find((entry) => entry.event === 'model-not-confirmed');
    expect(event?.slot).toBe(FIRST);
    expect(JSON.stringify(event?.detail)).toContain(`claude model ${SONNET}`);
  });

  it('[ADSE-31] a model that is not confirmed because the screen cannot be read leaves the event with no screen', async () => {
    let typed = false;
    const rig = dialogRig({
      wrap: (base) => ({
        ...base,
        send: (name, text) => {
          typed ||= harnessLine(text);
          return base.send(name, text);
        },
        read: (name, lines) => (typed ? failing('failed') : base.read(name, lines)),
      }),
    });
    await ensureStarted(rig, answerOf(1));
    const event = rig.log.events.find((entry) => entry.event === 'model-not-confirmed');
    expect(event?.detail).toStrictEqual({ screen: '' });
  });

  it('[ADSE-46] a start screen that only echoes the quoted harness line does not confirm the model: the harness is ended and the slot is not started (invalid)', async () => {
    const rig = dialogRig({ core: { coreId: SERVER, echoTyped: true } });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]).toStrictEqual({
      slot: FIRST,
      harness: 'claude',
      model: SONNET,
      start: 'not-started',
      why: 'model not confirmed',
    });
    const event = rig.log.events.find((entry) => entry.event === 'model-not-confirmed');
    expect(JSON.stringify(event?.detail)).toContain(`'--model' '${SONNET}'`);
    expect(startsOf(rig)).toStrictEqual(['not-started']);
  });

  it('[ADSE-10] a harness with no proof pattern is never ready', async () => {
    const rig = dialogRig({ noProof: true });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.why).toBe('model not confirmed');
  });

  it('[ADSE-12] an empty prefix fails before any herdr-core call', async () => {
    const rig = dialogRig();
    const result = await ensure(rig, sampleAnswer({ prefix: '' }));
    expect(result.kind === 'failure' ? result.error.message : 'none').toBe(
      'the prefix is necessary (epic §A1, decision 18)',
    );
    expect(rig.core.calls).toHaveLength(0);
  });

  it('[ADSE-13] one slot whose harness line is refused does not stop the others', async () => {
    const rig = dialogRig({
      wrap: (base) => ({
        ...base,
        send: (name, text) =>
          name === 'mbp-worker-2' && harnessLine(text) ? failing('timeout') : base.send(name, text),
      }),
    });
    const result = await ensureStarted(rig, answerOf(3));
    const reports = valueOf(result)?.reports ?? [];
    expect(reports.map((each) => each.start)).toStrictEqual(['ready', 'not-started', 'ready']);
    expect(reports[1]?.why).toBe('timeout: fake timeout');
  });

  it('[ADSE-14] an unknown dialog at the start gets no key, one warning, and needs a person', async () => {
    const rig = dialogRig({ wrap: blockedAtStart('Choose a theme\n 1. Dark\n 2. Light') });
    const result = await ensureStarted(rig, answerOf(1));
    const report = valueOf(result)?.reports[0];
    expect(report?.start).toBe('needs-person');
    expect(report?.why).toBe('unknown start dialog: 2. Light');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(rig.log.warnings).toStrictEqual([`agent-director: ${FIRST} waits for you: 2. Light`]);
    expect(startsOf(rig)).toStrictEqual(['needs-person']);
    expect(rig.cell.get().holds).toMatchObject([
      { scope: `slot:${FIRST}`, cause: 'start-screen', evidence: '2. Light', probing: false },
    ]);
    expect(callsOf(rig.core, 'label')).toContainEqual([FIRST, { 'ad-summary': 'needs you' }]);
  });

  it('[ADSE-15] a shell that does not answer gives no harness start', async () => {
    const rig = dialogRig({
      wrap: (base) => ({
        ...base,
        send: (name, text) =>
          isEnvSend(text) ? async () => Promise.resolve(ok(undefined)) : base.send(name, text),
      }),
    });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.why).toBe('the shell of the terminal did not answer');
    expect(harnessSends(rig)).toHaveLength(0);
  });

  it('[ADSE-16] a refused open ends nothing, leaves what this call made for the next start and keeps an earlier slot', async () => {
    let opens = 0;
    const rig = existing({
      wrap: (base) => ({
        ...base,
        open: (input) => {
          opens += 1;
          return opens === 2 ? failing('failed') : base.open(input);
        },
      }),
    });
    const result = await ensure(rig, answerOf(3));
    expect(result.kind === 'failure' ? result.error.name : 'none').toBe('CoreError');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(rig.log.events.some((event) => event.event === 'terminal-left')).toBe(true);
    expect(rig.cell.get().slots.map((slot) => slot.slot)).toStrictEqual([FIRST]);
  });

  it('[ADSE-17] a crash that left a terminal with the name of a slot reuses that terminal', async () => {
    const rig = dialogRig({
      core: { coreId: SERVER, terminals: [{ name: FIRST, address: 't7' }] },
    });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(callsOf(rig.core, 'open')).toHaveLength(0);
    expect(envSends(rig)).toHaveLength(1);
    expect(rig.cell.get().slots[0]?.terminal).toStrictEqual({ name: FIRST, address: 't7' });
  });

  it('[ADSE-18] a harness that is running in the terminal is ended before the environment line is typed', async () => {
    const rig = dialogRig({ core: { coreId: SERVER, agents: [agentOf(FIRST)] } });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(firstIndex(rig, 'keys', () => true)).toBeLessThan(firstIndex(rig, 'send', () => true));
  });

  it("[AD-HRC-60] a terminal with the name of a slot that is not the director's blocks the slot: nothing is typed, opened or ended", async () => {
    const rig = dialogRig({
      core: { coreId: SERVER, terminals: [{ name: FIRST, address: 't5', ours: false }] },
    });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]).toStrictEqual({
      slot: FIRST,
      harness: 'claude',
      model: SONNET,
      start: 'needs-person',
      why: `a terminal named ${FIRST} is not the director's; a person renames or ends it`,
    });
    expect(callsOf(rig.core, 'open')).toHaveLength(0);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(rig.cell.get().slots).toStrictEqual([]);
  });

  it('[ADSE-20] a harness that does not exit leaves the terminal to the other program', async () => {
    const rig = dialogRig({
      core: { coreId: SERVER, agents: [agentOf(FIRST, { kind: 'opencode' })] },
    });
    const result = await ensure(rig, answerOf(1, 'openrouter/glm-5', 'opencode'));
    expect(valueOf(result)?.reports[0]?.why).toBe('another program holds the terminal');
    expect(envSends(rig)).toHaveLength(0);
  });

  it('[ADSE-21] a slot that is not in the answer and holds no run leaves the state and keeps its terminal and session open', async () => {
    const gone = sampleSlot({
      slot: 'mbp-worker-9',
      terminal: { name: 'mbp-worker-9', address: 't9' },
    });
    const rig = existing({}, sampleSlot());
    await rig.cell.update((state) => ({ ...state, slots: [...state.slots, gone] }))({});
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.retiring).toStrictEqual([]);
    expect(callsOf(rig.core, 'keys')).toStrictEqual([[FIRST, ['ctrl+c', 'ctrl+c']]]);
    expect(valueOf(result)?.warnings).toStrictEqual([
      'mbp-worker-9: left its terminal mbp-worker-9 open; a person ends it',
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
    expect(callsOf(rig.core, 'keys')).toStrictEqual([[FIRST, ['ctrl+c', 'ctrl+c']]]);
  });

  it('[ADSE-23] retryStart ends an idle harness that sits in the terminal, types nothing and sets the session cleared (valid)', async () => {
    const stuck = sampleSlot({
      session: { state: 'not-started', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    });
    const rig = existing({}, stuck);
    rig.core.setScreen(FIRST, `claude model ${SONNET}`);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(startsOf(rig)).toStrictEqual(['cleared']);
    expect(callsOf(rig.core, 'keys')).toStrictEqual([[FIRST, ['ctrl+c', 'ctrl+c']]]);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
  });

  it('[ADSE-24] retryStart waits for five minutes after the last try', async () => {
    const stuck = sampleSlot({
      session: {
        state: 'not-started',
        clearedAt: null,
        startedIn: null,
        lastTryAt: '2026-12-18T10:00:00Z',
      },
    });
    const rig = existing({}, stuck);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'not-started', why: 'waits' });
    expect(rig.core.calls).toHaveLength(0);
  });

  it('[ADSE-25] retryStart ends a harness that waits at a start dialog and answers no dialog (valid)', async () => {
    const stuck = sampleSlot({
      session: { state: 'not-started', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    });
    const rig = existing({}, stuck);
    rig.core.setStatus(FIRST, 'blocked');
    rig.core.setScreen(FIRST, TRUST);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.core, 'keys')).toStrictEqual([[FIRST, ['ctrl+c', 'ctrl+c']]]);
  });

  it('[ADSE-26] retryStart of a slot whose agent is gone proves the shell and types nothing (valid)', async () => {
    const stuck = sampleSlot({
      session: { state: 'not-started', clearedAt: null, startedIn: null, lastTryAt: null },
    });
    const rig = existing(
      { core: { coreId: SERVER, terminals: [{ name: FIRST, address: 't1' }] } },
      stuck,
    );
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(startsOf(rig)).toStrictEqual(['cleared']);
  });

  it('[ADSE-27] a slot of needs-person with no run starts again at the next go of a person', async () => {
    const waiting = sampleSlot({
      session: { state: 'needs-person', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    });
    const rig = existing({}, waiting);
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(
      rig.log.events.find((event) => event.event === 'session-restarted')?.detail,
    ).toStrictEqual({ reason: 'person-go' });
    expect(startsOf(rig)).toStrictEqual(['cleared']);
  });

  it('[ADSE-28] the state file cannot be written: ensureSlots fails with StateError', async () => {
    const rig = dialogRig();
    rig.files.failNextWrite();
    const result = await ensure(rig, answerOf(1));
    expect(result.kind === 'failure' ? result.error.name : 'none').toBe('StateError');
  });

  it('[ADSE-29] a chosen job gets a slot with its role, and its terminal has the job variables and keeps gh and git push (valid)', async () => {
    const rig = dialogRig();
    const answer = sampleAnswer({
      jobs: [{ job: 'sweep', harness: 'claude', model: SONNET, everyMinutes: 5 }],
    });
    const result = await ensureStarted(rig, answer, { jobs: ['sweep'] });
    expect(valueOf(result)?.reports.map((report) => report.slot)).toStrictEqual([
      'mbp-worker-1',
      'mbp-sweep',
    ]);
    expect(rig.cell.get().slots.map((slot) => slot.role)).toStrictEqual(['worker', 'sweep']);
    const lines = envSends(rig);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('GIT_CONFIG_KEY_0');
    expect(lines[1]).toContain('AGENT_DIRECTOR_JOB');
    expect(lines[1]).not.toContain('GH_CONFIG_DIR');
    expect(lines[1]).not.toContain('GIT_CONFIG_KEY_0');
  });

  it('[ADSE-33] a job slot that the answer no longer names is retired like a worker slot (valid)', async () => {
    const sweep = sampleSlot({ slot: 'mbp-sweep', role: 'sweep', terminal: null });
    const rig = dialogRig({ state: sampleState({ slots: [sweep] }) });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.retiring).toStrictEqual([]);
    expect(rig.cell.get().slots.map((slot) => slot.slot)).toStrictEqual(['mbp-worker-1']);
  });

  it('[ADSE-34] a job slot with a run is not removed and ends its run first (exceptional)', async () => {
    const sweep = sampleSlot({
      slot: 'mbp-sweep',
      role: 'sweep',
      terminal: null,
      run: sampleRun(),
    });
    const rig = dialogRig({ state: sampleState({ slots: [sweep] }) });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.retiring).toStrictEqual(['mbp-sweep']);
    expect(rig.cell.get().slots.map((slot) => slot.slot)).toContain('mbp-sweep');
  });

  it('[ADSE-35] a job whose model has no vendor fails with a CheckFailed that names the job (invalid)', async () => {
    const rig = dialogRig();
    const answer = sampleAnswer({
      lines: [],
      jobs: [{ job: 'watch', harness: 'claude', model: SONNET, everyMinutes: 15 }],
    });
    const result = await drive(
      ensureSlots(
        { ...rig.deps, vendorOf: () => undefined },
        { answer, coreId: SERVER, jobs: ['watch'] },
      )({}),
      rig.clock,
    );
    expect(result.kind === 'failure' ? result.error.message : 'none').toContain(
      'watch cannot start',
    );
  });
});

describe('sessions: a slot whose terminal, session or start is not as expected', () => {
  it('[ADSE-39] a terminal whose foreground is not a shell gets no typed line and the slot is not started', async () => {
    const rig = dialogRig({ core: { coreId: SERVER, terminals: [{ name: FIRST }] } });
    rig.core.setForeground(FIRST, ['vim']);
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]).toStrictEqual({
      slot: FIRST,
      harness: 'claude',
      model: SONNET,
      start: 'not-started',
      why: 'another program runs in the terminal: vim',
    });
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
  });

  it('[ADSE-40] a terminal whose foreground herdr-core cannot tell is not proven idle: nothing is typed', async () => {
    const rig = dialogRig({ core: { coreId: SERVER, terminals: [{ name: FIRST }] } });
    rig.core.setForeground(FIRST, undefined);
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('not-started');
    expect(valueOf(result)?.reports[0]?.why).toBe(
      'the terminal is not proven to hold an idle shell',
    );
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
  });

  it('[ADSE-41] a refused foreground or agent read gives no typed line and names the herdr-core code', async () => {
    const first = dialogRig({ core: { coreId: SERVER, terminals: [{ name: FIRST }] } });
    first.core.failNext('foreground', 'failed');
    expect(valueOf(await ensure(first, answerOf(1)))?.reports[0]?.why).toBe('fake-host: failed');
    expect(callsOf(first.core, 'send')).toHaveLength(0);
    const second = dialogRig({ core: { coreId: SERVER, terminals: [{ name: FIRST }] } });
    second.core.failNext('agent', 'failed');
    expect(valueOf(await ensure(second, answerOf(1)))?.reports[0]?.why).toBe('fake-host: failed');
    expect(callsOf(second.core, 'send')).toHaveLength(0);
  });

  it('[ADSE-42] a login shell and a shell with a path are shells', async () => {
    for (const programs of [['-zsh'], ['/bin/bash'], ['fish', 'zsh'], []]) {
      const rig = dialogRig({ core: { coreId: SERVER, terminals: [{ name: FIRST }] } });
      rig.core.setForeground(FIRST, programs);
      const result = await ensureStarted(rig, answerOf(1));
      expect(valueOf(result)?.reports[0]?.start).toBe('ready');
      expect(envSends(rig)).toHaveLength(1);
    }
  });

  it('[ADSE-43] retryStart never takes an idle agent that this life of the core did not start: it ends it, types no harness line and records this life (valid)', async () => {
    for (const startedIn of [null, 'server-0']) {
      const stuck = sampleSlot({
        session: { state: 'not-started', clearedAt: null, startedIn, lastTryAt: null },
      });
      const rig = existing({}, stuck);
      rig.core.setScreen(FIRST, `claude model ${SONNET}`);
      const result = await drive(
        retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
        rig.clock,
      );
      expect(valueOf(result)).toStrictEqual({ start: 'ready' });
      expect(callsOf(rig.core, 'keys')).toStrictEqual([[FIRST, ['ctrl+c', 'ctrl+c']]]);
      expect(harnessSends(rig)).toHaveLength(0);
      expect(rig.cell.get().slots[0]?.session.startedIn).toBe(SERVER);
    }
  });

  it('[ADSE-44] the core id is read again: a restart between the ensure and the retry makes the agent foreign, it is still ended and the new id is recorded (valid)', async () => {
    let id = SERVER;
    const rig = existing(
      { wrap: (base) => ({ ...base, instanceID: () => async () => Promise.resolve(ok(id)) }) },
      sampleSlot({
        session: { state: 'not-started', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      }),
    );
    rig.core.setScreen(FIRST, `claude model ${SONNET}`);
    id = 'server-2';
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(harnessSends(rig)).toHaveLength(0);
    expect(rig.cell.get().slots[0]?.session.startedIn).toBe('server-2');
  });

  it('[ADSE-45] a herdr-core that prints no id records no id and still ends the agent that it did not start (valid)', async () => {
    const rig = existing(
      { core: { agents: [agentOf(FIRST)] } },
      sampleSlot({
        session: { state: 'not-started', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      }),
    );
    rig.core.setScreen(FIRST, `claude model ${SONNET}`);
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: undefined })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.core, 'keys')[0]).toStrictEqual([FIRST, ['ctrl+c', 'ctrl+c']]);
    expect(rig.cell.get().slots[0]?.session.startedIn).toBeNull();
  });

  it("[AD-HRC-61] a harness at another address than the recorded one is not the slot's: a slot with no run restarts it, a slot with a run waits for the recover (invalid)", async () => {
    const moved = sampleSlot({ terminal: { name: FIRST, address: 't1' } });
    const idle = existing(
      { core: { coreId: SERVER, agents: [agentOf(FIRST, { address: 't5' })] } },
      moved,
    );
    const restarted = await ensure(idle, answerOf(1));
    expect(valueOf(restarted)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    expect(
      idle.log.events.find((event) => event.event === 'session-restarted')?.detail,
    ).toStrictEqual({ reason: 'environment-unknown' });
    const busy = existing(
      { core: { coreId: SERVER, agents: [agentOf(FIRST, { address: 't5' })] } },
      sampleSlot({ terminal: { name: FIRST, address: 't1' }, run: sampleRun(), phase: 'running' }),
    );
    const kept = await ensure(busy, answerOf(1));
    expect(valueOf(kept)?.reports[0]?.start).toBe('reused');
    expect(valueOf(kept)?.reports[0]?.why).toContain('the recover decides');
    expect(callsOf(busy.core, 'keys')).toHaveLength(0);
  });

  it('[ADSE-47] a terminal that herdr-core shows at another address is written to the record, for a restart and for a reuse, and an unchanged address writes nothing (valid, invalid)', async () => {
    const moved = sampleSlot({ terminal: { name: FIRST, address: 't1' } });
    const idle = existing(
      { core: { coreId: SERVER, agents: [agentOf(FIRST, { address: 't5' })] } },
      moved,
    );
    await ensure(idle, answerOf(1));
    expect(idle.cell.get().slots[0]?.terminal).toStrictEqual({ name: FIRST, address: 't5' });
    expect(idle.log.events.find((event) => event.event === 'terminal-moved')?.detail).toStrictEqual(
      { from: 't1', to: 't5' },
    );
    const busy = existing(
      { core: { coreId: SERVER, agents: [agentOf(FIRST, { address: 't5' })] } },
      sampleSlot({ terminal: { name: FIRST, address: 't1' }, run: sampleRun(), phase: 'running' }),
    );
    await ensure(busy, answerOf(1));
    expect(busy.cell.get().slots[0]?.terminal).toStrictEqual({ name: FIRST, address: 't5' });
    expect(busy.cell.get().slots[0]?.run).not.toBeNull();
    const same = existing({}, sampleSlot({ terminal: { name: FIRST, address: 't1' } }));
    await ensure(same, answerOf(1));
    expect(same.cell.get().slots[0]?.terminal).toStrictEqual({ name: FIRST, address: 't1' });
    expect(same.log.events.some((event) => event.event === 'terminal-moved')).toBe(false);
  });

  it('[AD-HRC-62] a slot with no terminal opens one with the labels of the director, and the harness label is set once the harness line is typed (valid)', async () => {
    const rig = dialogRig();
    await ensureStarted(rig, answerOf(1));
    expect(callsOf(rig.core, 'open')).toHaveLength(1);
    expect(rig.core.labelsOf(FIRST)).toStrictEqual({
      ad: 'agent-director',
      'ad-slot': FIRST,
      'ad-summary': 'free',
      where: `${FIRST} ${SONNET}`,
      'ad-harness': 'claude',
    });
  });

  it('[AD-HRC-64] retryStart of a slot with no terminal says so and calls nothing (invalid)', async () => {
    const rig = dialogRig({ state: sampleState({ slots: [sampleSlot({ terminal: null })] }) });
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({
      start: 'not-started',
      why: 'no terminal for the slot',
    });
    expect(rig.core.calls).toHaveLength(0);
  });

  it('[ADSE-48] retryStart of an agent with the status error ends it by its exit keys and types no prompt (valid)', async () => {
    const rig = existing(
      { core: { coreId: SERVER, agents: [agentOf(FIRST, { status: 'error' })] } },
      sampleSlot({
        session: { state: 'not-started', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      }),
    );
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ start: 'ready' });
    expect(callsOf(rig.core, 'keys')).toStrictEqual([[FIRST, ['ctrl+c', 'ctrl+c']]]);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
  });

  it('[ADSE-49] ensureSlots calls checkNames once with the plans and the owner from the state before it lists the terminals (valid)', async () => {
    const rig = dialogRig({ state: sampleState({ slots: [] }), core: { coreId: SERVER } });
    const spied = spiedNames(rig, () => NAMES_OK());
    const result = await drive(
      ensureSlots(spied.deps, { answer: answerOf(1), coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)?.reports.map((report) => report.slot)).toStrictEqual([FIRST]);
    expect(spied.calls).toHaveLength(1);
    expect(spied.calls[0]?.plans.map((plan) => plan.slot)).toStrictEqual([FIRST]);
    expect(spied.calls[0]?.self).toStrictEqual({
      login: rig.cell.get().login,
      machine: rig.cell.get().machine,
    });
    expect(spied.calls[0]?.methodsBefore).toStrictEqual([]);
    expect(methodsOf(rig.core)[0]).toBe('terminals');
  });

  it('[ADSE-50] when checkNames fails with CheckFailed, ensureSlots fails with the same error and starts no session (invalid)', async () => {
    const rig = dialogRig({ state: sampleState({ slots: [] }), core: { coreId: SERVER } });
    const refused = new CheckFailed({
      check: 'slot-taken',
      message: 'mbp-worker-1 is taken by octo on other (start s1)',
      fix: 'choose another prefix: pnpm contribute --setup',
    });
    const spied = spiedNames(rig, () => async () => Promise.resolve(err(refused)));
    const result = await drive(
      ensureSlots(spied.deps, { answer: answerOf(1), coreId: SERVER })({}),
      rig.clock,
    );
    expect(result.kind === 'failure' ? result.error : undefined).toBe(refused);
    expect(rig.core.calls).toHaveLength(0);
    expect(startsOf(rig)).toStrictEqual([]);
  });

  it('[ADSE-51] when checkNames fails with StateError, no terminal is read and the state file keeps no slot (exceptional)', async () => {
    const rig = dialogRig({ state: sampleState({ slots: [] }), core: { coreId: SERVER } });
    const broken = new StateError({ message: 'disk full', file: 'state.json', problems: [] });
    const spied = spiedNames(rig, () => async () => Promise.resolve(err(broken)));
    const result = await drive(
      ensureSlots(spied.deps, { answer: answerOf(1), coreId: SERVER })({}),
      rig.clock,
    );
    expect(result.kind === 'failure' ? result.error : undefined).toBe(broken);
    expect(methodsOf(rig.core)).toStrictEqual([]);
    expect(rig.cell.get().slots).toStrictEqual([]);
  });

  it('[ADSE-52] a slot whose harness is not registered is not-started with the why harness pi is not registered and no command is sent (exceptional)', async () => {
    const slot = sampleSlot({
      harness: 'pi',
      session: { state: 'not-started', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    });
    const rig = dialogRig({
      state: sampleState({ slots: [slot] }),
      core: { coreId: SERVER, agents: [] },
      registered: ['claude', 'codex'],
    });
    const result = await drive(
      retryStart(rig.deps, { slot: FIRST, coreId: SERVER })({}),
      rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({
      start: 'not-started',
      why: 'harness pi is not registered',
    });
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    expect(rig.cell.get().slots[0]?.session.state).toBe('not-started');
  });

  it('[ADSE-53] ensureSlots starts no harness: it opens the terminal, types no env line and no harness line, and the session is free (valid)', async () => {
    const rig = dialogRig();
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports.map((each) => each.start)).toStrictEqual(['ready']);
    expect(callsOf(rig.core, 'open')).toHaveLength(1);
    expect(callsOf(rig.core, 'send')).toStrictEqual([]);
    expect(startsOf(rig)).toStrictEqual(['cleared']);
    expect(rig.core.labelsOf(FIRST)?.['ad-summary']).toBe('free');
  });

  it('[ADSE-54] a stale harness in the main clone of a slot with no run or a run that is not launched is ended at the start, and the harness of a running run is kept (valid, invalid)', async () => {
    const free = existing({}, sampleSlot({ session: sampleSlot().session }));
    const freed = await ensure(free, answerOf(1));
    expect(valueOf(freed)?.reports.map((each) => each.start)).toStrictEqual(['reused']);
    expect(callsOf(free.core, 'keys')).toStrictEqual([[FIRST, ['ctrl+c', 'ctrl+c']]]);
    expect(await free.core.agent(FIRST)({})).toStrictEqual({ kind: 'ok', value: undefined });
    for (const phase of ['ordered', 'claimed'] as const) {
      const waiting = existing({}, sampleSlot({ run: sampleRun(), phase }));
      await ensure(waiting, answerOf(1));
      expect(callsOf(waiting.core, 'keys')).toStrictEqual([[FIRST, ['ctrl+c', 'ctrl+c']]]);
    }
    for (const phase of ['launched', 'running', 'finishing'] as const) {
      const live = existing({}, sampleSlot({ run: sampleRun(), phase }));
      const kept = await ensure(live, answerOf(1));
      expect(valueOf(kept)?.reports.map((each) => each.start)).toStrictEqual(['reused']);
      expect(callsOf(live.core, 'keys')).toStrictEqual([]);
    }
  });

  it('[ADSE-55] a stale harness that does not exit leaves the slot with needs-person and the old state in the report (exceptional)', async () => {
    const rig = existing({
      wrap: (base) => ({ ...base, keys: () => async () => Promise.resolve(ok(undefined)) }),
    });
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]).toMatchObject({
      start: 'needs-person',
      why: 'the old harness did not exit',
    });
    expect(startsOf(rig)).toStrictEqual(['needs-person']);
    expect(rig.cell.get().holds).toMatchObject([
      { scope: `slot:${FIRST}`, cause: 'harness-no-exit' },
    ]);
  });

  it('[ADSE-56] a slot of needs-person with a run keeps needs-person at a restart: its harness is not ended, no key is sent and the state is not set to cleared (invalid, exceptional)', async () => {
    for (const phase of ['ordered', 'claimed', 'launched', 'running'] as const) {
      const waiting = sampleSlot({
        run: sampleRun(),
        phase,
        session: { state: 'needs-person', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      });
      const rig = existing({}, waiting);
      const result = await ensure(rig, answerOf(1));
      expect(valueOf(result)?.reports[0]).toMatchObject({ start: 'needs-person' });
      expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
      expect(startsOf(rig)).toStrictEqual(['needs-person']);
    }
  });

  it('[ADPK-01] a known trust screen at the start parks the slot with the name and the step and sends no key (valid)', async () => {
    const rig = dialogRig({ wrap: blockedAtStart(TRUST) });
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('needs-person');
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    const [record] = rig.cell.get().holds ?? [];
    expect(record).toMatchObject({ scope: `slot:${FIRST}`, cause: 'start-screen' });
    expect(rig.log.events.filter((event) => event.event === 'slot-parked')).toHaveLength(1);
  });

  it('[ADPK-05] a slot of a harness that the checks left out is parked with its own cause and the harness is not started (valid)', async () => {
    const rig = dialogRig();
    const result = await ensure(rig, answerOf(1), { leftOut: ['claude'] });
    expect(valueOf(result)?.reports[0]?.start).toBe('needs-person');
    const [record] = rig.cell.get().holds ?? [];
    expect(record).toMatchObject({ scope: `slot:${FIRST}`, cause: 'harness-left-out' });
    expect(harnessSends(rig)).toStrictEqual([]);
    expect(startsOf(rig)).toStrictEqual(['needs-person']);
  });

  it('[ADPK-06] a harness that is not left out is started as before, and a slot of a left-out harness that works is left alone (invalid)', async () => {
    const rig = dialogRig();
    const result = await ensure(rig, answerOf(1), { leftOut: ['codex'] });
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(rig.cell.get().holds ?? []).toHaveLength(0);
    const busy = existing({}, sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) }));
    const kept = await ensure(busy, answerOf(1), { leftOut: ['claude'] });
    expect(valueOf(kept)?.reports[0]?.start).not.toBe('needs-person');
    expect(busy.cell.get().holds ?? []).toHaveLength(0);
  });

  it('[ADPK-02] a start that is not on a screen parks nothing (invalid)', async () => {
    const rig = dialogRig();
    const result = await ensureStarted(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).toBe('ready');
    expect(rig.cell.get().holds ?? []).toHaveLength(0);
  });

  it('[ADPK-03] a parked slot with no run is not restarted at a go of a person, it waits for its probe (valid)', async () => {
    const parked = sampleSlot({
      session: { state: 'needs-person', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    });
    const rig = existing({}, parked);
    await parkSlot(rig.cell, {
      slot: FIRST,
      cause: 'start-screen',
      evidence: 'seed',
      now: SAMPLE_TIME,
      policy: { baseMs: 900_000, maxMs: 14_400_000 },
    })({});
    const result = await ensure(rig, answerOf(1));
    expect(valueOf(result)?.reports[0]?.start).not.toBe('ready');
    expect(rig.log.events.some((event) => event.event === 'session-restarted')).toBe(false);
    expect(startsOf(rig)).toStrictEqual(['needs-person']);
  });

  it('[ADPK-04] a second park of the same slot and cause with the same evidence keeps one record (exceptional)', async () => {
    const rig = dialogRig({ wrap: blockedAtStart('Choose a theme\n 1. Dark\n 2. Light') });
    await ensureStarted(rig, answerOf(1));
    await ensureStarted(rig, answerOf(1));
    expect(rig.cell.get().holds ?? []).toHaveLength(1);
  });

  it('[CLF-30] a resumed ensure checks no names and leaves a session that is not started to the loop (valid)', async () => {
    const rig = dialogRig({ state: sampleState({ slots: [] }), core: { coreId: SERVER } });
    const spied = spiedNames(rig, () => NAMES_OK());
    const result = await drive(
      ensureSlots(spied.deps, { answer: answerOf(1), coreId: SERVER, resumed: true })({}),
      rig.clock,
    );
    expect(spied.calls).toHaveLength(0);
    expect(valueOf(result)?.reports.map((report) => report.start)).toStrictEqual(['not-started']);
    expect(startsOf(rig)).toStrictEqual(['not-started']);
    expect(callsOf(rig.core, 'send')).toHaveLength(0);
  });

  it('[CLF-31] an ensure that is not resumed still starts the session itself (invalid)', async () => {
    const rig = dialogRig({ state: sampleState({ slots: [] }), core: { coreId: SERVER } });
    const spied = spiedNames(rig, () => NAMES_OK());
    await drive(
      ensureSlots(spied.deps, { answer: answerOf(1), coreId: SERVER, resumed: false })({}),
      rig.clock,
    );
    expect(spied.calls).toHaveLength(1);
    expect(startsOf(rig)).toStrictEqual(['cleared']);
  });
});
