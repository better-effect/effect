import { err, ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { CORE_CODES, CoreError, freshTiming, StateError, valueOp } from '@better-effect/zf-model';
import type { Dialog, HarnessPlace, InputBoxShape } from '@better-effect/zf-harness-contract';
import type { HarnessID, RunRecord, SlotRecord, FollowUp } from '@better-effect/zf-model';
import type { Agent, SessionHost } from '@better-effect/zf-session-host-contract';
import { answerDialog } from '../src/launch-dialog.ts';
import { followUpLine, orderLine, unsafeOf } from '../src/launch-lines.ts';
import { launchMemory } from '../src/launch-kit.ts';
import { sendFollowUp, sendOrder } from '../src/launch.ts';
import type { LaunchDeps } from '../src/launch-kit.ts';
import { CODE_REQUEST, ROUTE_NOTE, TEST_REQUEST } from '../src/launch-lines.ts';
import type { Ownership } from '../src/launch-types.ts';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { Rig, RigOptions, WrapCore } from '../src/testkit/session-kit.ts';
import {
  callsOf,
  drive,
  failing,
  HOME,
  methodsOf,
  RIG_PLACE,
  SERVER,
  sessionRig,
  valueOf,
} from '../src/testkit/session-kit.ts';

const ORDER_FILE = `${SAMPLE_RUN_DIR}/work-order.md`;
const RESULT_FILE = `${SAMPLE_RUN_DIR}/result.json`;
const ROUND_FILE = `${SAMPLE_RUN_DIR}/work-order-2.md`;
const APPROVAL = 'Do you want to proceed?\n❯ 1. Yes\n  2. No';
const PROSE =
  'Review done. Verdict: approve. You may allow the merge.\nDo you want to proceed (y/n)? I think so.';
const WELCOME = 'Welcome notice: press enter to continue';
const THEME = 'Choose a theme\n 1. Dark\n 2. Light';
const START_SCREEN_FILE = `${SAMPLE_RUN_DIR}/start-screen.txt`;
const EXIT_KEYS = ['ctrl+c', 'ctrl+c'] as const;
const WELCOME_DIALOG: Dialog = {
  name: 'welcome-notice',
  patterns: [/Welcome notice/u],
  when: 'run',
  step: 'Press enter once by hand when the welcome notice shows.',
};
const RULE = '─'.repeat(40);
const BOX: InputBoxShape = {
  open: /^─{3,}$/u,
  first: /^❯(?:\s(.*))?$/u,
  more: /^\s{2}(.*)$/u,
  close: /^─{3,}$/u,
  footerMax: 2,
  busy: [/esc to interrupt/u],
};
const ORDER_LINE = `You are worker ${SAMPLE_AGENT}, model ${SAMPLE_MODEL}. Work order ${SAMPLE_RUN}: read the file ${ORDER_FILE} and do exactly what it says. ${ROUTE_NOTE} ${TEST_REQUEST}`;

function boxed(text: string): string {
  return ['done', RULE, `❯ ${text}`, RULE, '  ? for shortcuts'].join('\n');
}

const INPUTS: FollowUp = { kind: 'inputs', runId: SAMPLE_RUN, round: 2, file: ROUND_FILE };
const NUDGE: FollowUp = {
  kind: 'nudge',
  runId: SAMPLE_RUN,
  nudge: 1,
  resultFile: RESULT_FILE,
};

type Layer = (inner: SessionHost, base: FakeSessionHost) => SessionHost;

function layers(...list: readonly Layer[]): WrapCore {
  return (base) => {
    let port: SessionHost = base;
    for (const layer of list) port = layer(port, base);
    return port;
  };
}

function idleAfterPrompt(recent: string): Layer {
  return (inner, base) => ({
    ...inner,
    send: (name, text) => async (ctx) => {
      const result = await inner.send(name, text)(ctx);
      base.setStatus(name, 'idle');
      base.setScreen(name, recent);
      return result;
    },
  });
}

function shortTurn(turns: number): Layer {
  return (inner, base) => {
    let sent = false;
    return {
      ...inner,
      send: (name, text) => async (ctx) => {
        const result = await inner.send(name, text)(ctx);
        sent = true;
        base.setStatus(name, 'idle');
        return result;
      },
      agent: (name) => async (ctx) => {
        const found = await inner.agent(name)(ctx);
        if (found.kind !== 'ok' || found.value === undefined || !sent) return found;
        return { ...found, value: { ...found.value, turn: found.value.turn + turns } };
      },
    };
  };
}

const enterStarts: Layer = (inner, base) => ({
  ...inner,
  keys: (name, keys) => async (ctx) => {
    const result = await inner.keys(name, keys)(ctx);
    if (keys.length === 1 && keys[0] === 'enter') base.setStatus(name, 'working');
    return result;
  },
});

const enterAnswers: Layer = (inner, base) => ({
  ...inner,
  keys: (name, keys) => async (ctx) => {
    const result = await inner.keys(name, keys)(ctx);
    base.setStatus(name, 'idle');
    base.setScreen(name, '');
    return result;
  },
});

function stuckOnScreen(screen: string): Layer {
  return (inner, base) => ({
    ...inner,
    send: (name, text) => async (ctx) => {
      const result = await inner.send(name, text)(ctx);
      if (text.startsWith('/bin/sh -c ') && text.includes("'claude'")) {
        base.setStatus(name, 'working');
        base.setScreen(name, screen);
      }
      return result;
    },
  });
}

function screenAfterStart(screen: string): Layer {
  return (inner, base) => ({
    ...inner,
    send: (name, text) => async (ctx) => {
      const result = await inner.send(name, text)(ctx);
      if (text.startsWith('/bin/sh -c ') && text.includes("'claude'")) base.setScreen(name, screen);
      return result;
    },
  });
}

function exitsAfterStart(output: string): Layer {
  return (inner, base) => ({
    ...inner,
    send: (name, text) => async (ctx) => {
      const result = await inner.send(name, text)(ctx);
      if (text.startsWith('/bin/sh -c ') && text.includes("'claude'")) {
        base.exitHarness(name);
        base.setScreen(name, `$ ${text}\n${output}\n$ `);
      }
      return result;
    },
  });
}

const dropAfterPrompt: Layer = (inner, base) => ({
  ...inner,
  send: (name, text) => async (ctx) => {
    const result = await inner.send(name, text)(ctx);
    await base.keys(name, EXIT_KEYS)(ctx);
    return result;
  },
});

const blockOnPrompt: Layer = (inner, base) => ({
  ...inner,
  send: (name, text) => async (ctx) => {
    base.failNext('send', CORE_CODES.blocked);
    const result = await inner.send(name, text)(ctx);
    base.setStatus(name, 'blocked');
    return result;
  },
});

const unreadable: Layer = (inner) => {
  let sent = false;
  return {
    ...inner,
    send: (name, text) => {
      sent = true;
      return inner.send(name, text);
    },
    read: (name, lines) => (sent ? failing('busy') : inner.read(name, lines)),
  };
};

interface Setup {
  readonly slot?: Partial<SlotRecord>;
  readonly run?: Partial<RunRecord>;
  readonly agent?: Partial<Agent> | null;
  readonly files?: readonly string[];
  readonly wrap?: WrapCore;
  readonly dialogs?: readonly Dialog[];
  readonly silenceMs?: number;
  readonly kind?: HarnessID;
  readonly place?: HarnessPlace | null;
  readonly harness?: RigOptions['harness'];
  readonly shell?: RigOptions['shell'];
}
interface Bed {
  readonly rig: Rig;
  readonly deps: LaunchDeps;
  readonly files: Set<string>;
}

function agentOf(patch: Partial<Agent>): Agent {
  return {
    name: SAMPLE_SLOT,
    address: 't1',
    kind: 'claude',
    status: 'idle',
    turn: 0,
    ...patch,
  };
}

function rigExtras(setup: Setup): Partial<RigOptions> {
  return {
    ...(setup.wrap === undefined ? {} : { wrap: setup.wrap }),
    ...(setup.place === undefined ? {} : { place: setup.place }),
    harness: setup.harness ?? { claude: { inputBox: BOX } },
    ...(setup.shell === undefined ? {} : { shell: setup.shell }),
  };
}

function bed(setup: Setup = {}): Bed {
  const slot = sampleSlot({
    phase: 'ordered',
    session: {
      state: 'cleared',
      clearedAt: null,
      startedIn: SERVER,
      lastTryAt: null,
    },
    run: sampleRun(setup.run),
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
    ...rigExtras(setup),
  });
  const files = new Set<string>(setup.files ?? [ORDER_FILE]);
  const deps: LaunchDeps = {
    ...rig.deps,
    exists: (path) => valueOp(files.has(path)),
    memory: launchMemory(),
    silenceMs: setup.silenceMs ?? 900_000,
    ...(setup.dialogs === undefined ? {} : { dialogs: setup.dialogs }),
  };
  return { rig, deps, files };
}

async function order(held: Bed, ownership: Ownership = 'own') {
  return drive(
    sendOrder(held.deps, { slot: SAMPLE_SLOT, ownership, coreId: SERVER })({}),
    held.rig.clock,
  );
}

async function follow(held: Bed, followUp: FollowUp) {
  return drive(
    sendFollowUp(held.deps, { slot: SAMPLE_SLOT, ownership: 'own', coreId: SERVER, followUp })({}),
    held.rig.clock,
  );
}

async function dialog(held: Bed) {
  return drive(answerDialog(held.deps, { slot: SAMPLE_SLOT })({}), held.rig.clock);
}

function harnessStarts(core: FakeSessionHost): readonly (readonly unknown[])[] {
  return callsOf(core, 'send').filter(
    (args) => String(args[1]).startsWith('/bin/sh -c ') && String(args[1]).includes("'claude'"),
  );
}

function needsYou(core: FakeSessionHost): readonly (readonly unknown[])[] {
  return callsOf(core, 'label').filter((args) => JSON.stringify(args).includes('needs you'));
}

function textOf(followUp: FollowUp): string {
  const made = followUpLine(followUp);
  return 'line' in made ? made.line : '';
}

function runOf(held: Bed): RunRecord | undefined {
  return held.rig.cell.get().slots[0]?.run ?? undefined;
}

function slotOf(held: Bed): SlotRecord | undefined {
  return held.rig.cell.get().slots[0];
}

function sourcesEnv(text: string): boolean {
  return text.startsWith(". '") || text.startsWith("source '");
}

function orderPrompts(core: FakeSessionHost): readonly (readonly unknown[])[] {
  return callsOf(core, 'send').filter(
    (args) => String(args[1]).includes(SAMPLE_RUN) && !sourcesEnv(String(args[1])),
  );
}

describe('launch: unit tests generated from this BDD description: Given a slot with a lasting session and a work order, When the order or a follow-up line is sent through herdr-core, Then one exact line goes out after the checks of the agent, the session, the files and the screen, the start of a turn is proven by the status, a very short turn or the run id on the screen, an order or a follow-up is typed again once only when the idle input box of the harness is empty after the send, an enter goes only to the idle input box that holds the exact line, any other screen gets no key and ends the wait as send-unverified, a screen is a dialog only by its chrome and the status blocked and never by the words of the model, no key goes into a dialog that is not on the closed list, and a harness that exits at once with text on the screen ends the order as start-exited with its first line, with no second start and the slot free, while an exit with no text uses the second try (ADLA-46 to ADLA-48). Given a send, Then the text of an earlier order on the screen proves nothing (ADLA-58), a not_found answer writes nothing and waits (ADLA-59), and a blocked answer goes to the dialog path with no key (ADLA-60). Given an order of a code stage with a real worktree, Then the line says that the files of the worktree are edited with the file tools and that the director commits, and it holds no unsafe character (ADLA-63), and an order of another stage or of a scratch worktree keeps the text only line (ADLA-64)', () => {
  it('[ADLA-01] an idle, cleared session gets the order and the turn starts', async () => {
    const held = bed();
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(orderPrompts(held.rig.core)).toStrictEqual([
      [
        SAMPLE_SLOT,
        `You are worker ${SAMPLE_AGENT}, model ${SAMPLE_MODEL}. Work order ${SAMPLE_RUN}: read the file ${ORDER_FILE} and do exactly what it says. ${ROUTE_NOTE} ${TEST_REQUEST}`,
      ],
    ]);
    expect(slotOf(held)?.phase).toBe('running');
    expect(slotOf(held)?.session.state).toBe('used');
    expect(runOf(held)?.promptAttempts).toBe(1);
    expect(runOf(held)?.promptSentAt?.startsWith('2026-12-18T10:00:')).toBe(true);
    expect(runOf(held)?.lastActivityAt).not.toBeNull();
    expect(callsOf(held.rig.core, 'label')).toStrictEqual([
      [SAMPLE_SLOT, { 'ad-summary': '#3562 plan sent' }],
    ]);
  });

  it('[ADLA-02] the order line is the exact text with no character that a terminal changes', () => {
    const made = orderLine({
      agentId: SAMPLE_AGENT,
      model: SAMPLE_MODEL,
      runId: SAMPLE_RUN,
      workOrder: ORDER_FILE,
    });
    expect(made).toStrictEqual({
      line: `You are worker ${SAMPLE_AGENT}, model ${SAMPLE_MODEL}. Work order ${SAMPLE_RUN}: read the file ${ORDER_FILE} and do exactly what it says. ${ROUTE_NOTE} ${TEST_REQUEST}`,
      proof: SAMPLE_RUN,
    });
    expect('line' in made && unsafeOf(made.line)).toStrictEqual([]);
    expect(unsafeOf('a`b\'c"d$e\\f\ng')).toStrictEqual(['`', "'", '"', '$', '\\', '\n']);
    expect(unsafeOf('x'.repeat(2_001))).toStrictEqual(['length']);
  });

  it('[ADLA-03] a line that arrived but was not submitted, seen in the idle input box, gets one enter and no second prompt', async () => {
    const held = bed({ wrap: layers(idleAfterPrompt(boxed(ORDER_LINE)), enterStarts) });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([[SAMPLE_SLOT, ['enter']]]);
    expect(held.rig.clock.now() - SAMPLE_TIME).toBeGreaterThanOrEqual(30_000);
  });

  it('[ADLA-04] a very short turn with the result file there is a started run with no enter', async () => {
    const held = bed({ wrap: layers(idleAfterPrompt('')), files: [ORDER_FILE, RESULT_FILE] });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(slotOf(held)?.phase).toBe('running');
  });

  it('[ADLA-05] a known run dialog before the send gets no key, the person is told once and the send waits (invalid)', async () => {
    const held = bed({
      agent: { status: 'blocked' },
      dialogs: [WELCOME_DIALOG],
      wrap: layers(enterAnswers),
    });
    held.rig.core.setScreen(SAMPLE_SLOT, WELCOME);
    const first = await order(held);
    expect(valueOf(first)).toMatchObject({ kind: 'blocked', dialog: { kind: 'waiting-person' } });
    expect(orderPrompts(held.rig.core)).toHaveLength(0);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(needsYou(held.rig.core)).toHaveLength(1);
    expect(runOf(held)?.dialogAnswers).toBe(0);
    const second = await order(held);
    expect(valueOf(second)).toMatchObject({ kind: 'blocked', dialog: { kind: 'waiting-person' } });
    expect(needsYou(held.rig.core)).toHaveLength(1);
  });

  it('[ADLA-56] a line that arrived but was not submitted with an approval screen below it gets no enter and the person is told (invalid)', async () => {
    const screen = `> Work order ${SAMPLE_RUN}: read the file\n${APPROVAL}`;
    const held = bed({ wrap: layers(idleAfterPrompt(screen), enterStarts) });
    const result = await order(held);
    expect(valueOf(result)).toMatchObject({ kind: 'blocked', dialog: { kind: 'waiting-person' } });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(needsYou(held.rig.core)).toHaveLength(1);
  });

  it('[ADLA-57] a line on a plain screen that is not the input box of the harness gets no enter, and the send waits as send-unverified (invalid)', async () => {
    const held = bed({
      wrap: layers(
        idleAfterPrompt(`> Work order ${SAMPLE_RUN}: read the file\nready`),
        enterStarts,
      ),
    });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
  });

  it('[ADLA-06] an agent that is gone is started in the place of the run and the same call sends the line (valid)', async () => {
    const held = bed({ agent: null });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'started', beat: true });
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
    expect(held.rig.core.cwdOf(SAMPLE_SLOT)).toBe(RIG_PLACE.root);
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    const sends = callsOf(held.rig.core, 'send').map((args) => String(args[1]));
    expect(sends.findIndex((text) => text.startsWith('/bin/sh -c '))).toBeLessThan(
      sends.findIndex((text) => text.includes(SAMPLE_RUN) && !sourcesEnv(text)),
    );
  });

  it('[ADLA-07] the three follow-up lines have their texts and a proof before the first colon', () => {
    expect(followUpLine(INPUTS)).toStrictEqual({
      line: `Work order ${SAMPLE_RUN}, round 2: the inputs that you asked for are ready. Read the file ${ROUND_FILE} and go on.`,
      proof: `Work order ${SAMPLE_RUN}, round 2`,
    });
    expect(followUpLine({ ...INPUTS, kind: 'gate' })).toStrictEqual({
      line: `Work order ${SAMPLE_RUN}, round 2: a gate failed. Read the file ${ROUND_FILE}, repair it and write the result file again.`,
      proof: `Work order ${SAMPLE_RUN}, round 2`,
    });
    expect(followUpLine(NUDGE)).toStrictEqual({
      line: `Work order ${SAMPLE_RUN}, nudge 1: you ended the turn and the result file is missing. Write ${RESULT_FILE} as the work order says, then end the turn.`,
      proof: `Work order ${SAMPLE_RUN}, nudge 1`,
    });
    expect(followUpLine({ ...INPUTS, file: `${SAMPLE_RUN_DIR}/it's.md` })).toStrictEqual({
      unsafe: ["'"],
    });
  });

  it('[ADLA-08] a follow-up after needs-input is one prompt with the round line', async () => {
    const held = bed({
      slot: {
        phase: 'running',
        session: {
          state: 'used',
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      },
      files: [ROUND_FILE],
    });
    const result = await follow(held, INPUTS);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([[SAMPLE_SLOT, textOf(INPUTS)]]);
    expect(slotOf(held)?.phase).toBe('running');
    expect(runOf(held)?.lastActivityAt).not.toBeNull();
  });

  it('[ADLA-09] a used session before the first send is ended by its exit keys, started again in the place and gets the order line in the same call (valid)', async () => {
    const held = bed({
      slot: {
        session: {
          state: 'used',
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      },
    });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(held.rig.core, 'keys')[0]).toStrictEqual([SAMPLE_SLOT, [...EXIT_KEYS]]);
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
    expect(
      callsOf(held.rig.core, 'send').filter((args) => ['/clear', '/new'].includes(String(args[1]))),
    ).toHaveLength(0);
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
  });

  it('[ADLA-10] a blocked send with an unknown dialog sends no key, tells the person once and keeps the phase ordered', async () => {
    const held = bed({ wrap: layers(blockOnPrompt) });
    held.rig.core.setScreen(SAMPLE_SLOT, 'Something unexpected here');
    const result = await order(held);
    expect(valueOf(result)).toMatchObject({
      kind: 'blocked',
      dialog: { kind: 'waiting-person' },
    });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(callsOf(held.rig.core, 'label')).toStrictEqual([
      [SAMPLE_SLOT, { 'ad-summary': '#3562 needs you' }],
    ]);
    expect(held.rig.log.warnings).toStrictEqual([
      `agent-director: ${SAMPLE_SLOT} is blocked: Something unexpected here`,
    ]);
    expect(slotOf(held)?.phase).toBe('ordered');
  });

  it('[ADLA-11] an idle status on an approval screen gets no prompt and no key', async () => {
    const held = bed();
    held.rig.core.setScreen(SAMPLE_SLOT, APPROVAL);
    const result = await order(held);
    expect(valueOf(result)).toMatchObject({ kind: 'blocked', dialog: { kind: 'waiting-person' } });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(0);
    expect(callsOf(held.rig.core, 'keys')).toHaveLength(0);
    expect(needsYou(held.rig.core)).toHaveLength(1);
  });

  it('[ADLA-28] the words of the model on an idle screen are no dialog: the order and a follow-up are sent', async () => {
    const held = bed();
    held.rig.core.setScreen(SAMPLE_SLOT, PROSE);
    expect(valueOf(await order(held))).toStrictEqual({ kind: 'started', beat: true });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    const running = bed({
      slot: {
        phase: 'running',
        session: {
          state: 'used',
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      },
      files: [ROUND_FILE],
    });
    running.rig.core.setScreen(SAMPLE_SLOT, PROSE);
    expect(valueOf(await follow(running, INPUTS))).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(running.rig.core, 'keys')).toHaveLength(0);
  });

  it('[ADLA-29] answerDialog on an idle screen with the words of the model releases and sends no key', async () => {
    const held = bed();
    held.rig.core.setScreen(SAMPLE_SLOT, PROSE);
    expect(valueOf(await dialog(held))).toStrictEqual({ kind: 'released' });
    expect(callsOf(held.rig.core, 'keys')).toHaveLength(0);
    expect(needsYou(held.rig.core)).toHaveLength(0);
  });

  it('[ADLA-30] a text that herdr-core accepts, a status that stays idle for 30 seconds and no run id on the screen send exactly one prompt', async () => {
    const held = bed({ wrap: layers(idleAfterPrompt('the last lines hold something else')) });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(slotOf(held)?.phase).toBe('launched');
    expect(slotOf(held)?.session.state).toBe('used');
    const second = await order(held);
    expect(valueOf(second)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    await held.rig.clock.advance(300_000);
    const third = await order(held);
    expect(valueOf(third)).toStrictEqual({ kind: 'failed', cause: 'send-unverified' });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(runOf(held)?.promptAttempts).toBe(1);
  });

  it('[ADLA-31] a prompt that herdr-core refuses because the agent is not idle wrote nothing: the order waits and is sent at the next call', async () => {
    const held = bed();
    held.rig.core.failNext('send', CORE_CODES.statusMismatch);
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'waiting', why: 'fake-host: status_mismatch' });
    expect(slotOf(held)?.phase).toBe('ordered');
    const second = await order(held);
    expect(valueOf(second)).toStrictEqual({ kind: 'started', beat: true });
    expect(orderPrompts(held.rig.core)).toHaveLength(2);
  });

  it('[ADLA-12] a run folder with a quote fails before any send', async () => {
    const held = bed({ run: { runDir: "/work/it's/run" } });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'failed', cause: 'unsafe-line' });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(0);
    expect(callsOf(held.rig.core, 'agent')).toHaveLength(0);
  });

  it('[ADLA-13] ownership lost fails and ownership unknown waits, both before any herdr-core call', async () => {
    const held = bed();
    const lost = await order(held, 'lost');
    const unknown = await order(held, 'unknown');
    expect(valueOf(lost)).toStrictEqual({ kind: 'failed', cause: 'ownership-lost' });
    expect(valueOf(unknown)).toStrictEqual({ kind: 'waiting', why: 'ownership unknown' });
    expect(held.rig.core.calls).toHaveLength(0);
  });

  it('[ADLA-14] a missing work order waits and turns into session-not-ready after 5 minutes', async () => {
    const held = bed({ files: [] });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'waiting', why: 'no work order' });
    await held.rig.clock.advance(300_000);
    const later = await order(held);
    expect(valueOf(later)).toStrictEqual({ kind: 'failed', cause: 'session-not-ready' });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(0);
  });

  it('[ADLA-15] a prompt that gives no answer and a run id on a screen that is not the input box sends no second prompt and no key', async () => {
    const held = bed();
    held.rig.core.failNext('send', 'no-answer');
    held.rig.core.setScreen(SAMPLE_SLOT, `> Work order ${SAMPLE_RUN}: read`);
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(slotOf(held)?.session.state).toBe('used');
  });

  it('[ADLA-16] a prompt that gives no answer and no run id on the screen sends no second order, it waits and then fails', async () => {
    const held = bed();
    held.rig.core.failNext('send', 'no-answer');
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(slotOf(held)?.phase).toBe('launched');
    expect(runOf(held)?.promptAttempts).toBe(1);
    expect(runOf(held)?.promptSentAt).not.toBeNull();
    const second = await order(held);
    expect(valueOf(second)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    await held.rig.clock.advance(300_000);
    const third = await order(held);
    expect(valueOf(third)).toStrictEqual({ kind: 'failed', cause: 'send-unverified' });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
  });

  it('[ADLA-17] a crash after intent reads the empty idle input box and sends once after 30 seconds', async () => {
    const held = bed({
      slot: {
        phase: 'launched',
        session: {
          state: 'used',
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      },
      run: { promptAttempts: 1 },
    });
    held.rig.core.setScreen(SAMPLE_SLOT, boxed(''));
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(methodsOf(held.rig.core)[0]).not.toBe('send');
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(held.rig.clock.now() - SAMPLE_TIME).toBeGreaterThanOrEqual(30_000);
    expect(runOf(held)?.promptAttempts).toBe(2);
  });

  it('[ADLA-18] an unknown dialog for 15 minutes gets one notification and no key, then fails and the session needs a person', async () => {
    const held = bed({
      agent: { status: 'blocked' },
      slot: {
        phase: 'running',
        session: {
          state: 'used',
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      },
    });
    held.rig.core.setScreen(SAMPLE_SLOT, 'Some dialog that nobody knows');
    const first = await dialog(held);
    expect(valueOf(first)).toMatchObject({ kind: 'waiting-person' });
    await held.rig.clock.advance(900_000);
    const second = await dialog(held);
    expect(valueOf(second)).toStrictEqual({ kind: 'failed', cause: 'blocked-dialog' });
    expect(needsYou(held.rig.core)).toHaveLength(1);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(slotOf(held)?.session.state).toBe('needs-person');
    expect(
      held.rig.log.events.find((event) => event.event === 'blocked-unknown')?.detail,
    ).toStrictEqual({ screen: 'Some dialog that nobody knows' });
    const third = await dialog(held);
    expect(valueOf(third)).toStrictEqual({ kind: 'failed', cause: 'blocked-dialog' });
    expect(callsOf(held.rig.core, 'keys')).toHaveLength(0);
  });

  it('[ADLA-19] a session that ends during the proof is a failed run with session-lost', async () => {
    const held = bed({ wrap: layers(dropAfterPrompt) });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'failed', cause: 'session-lost' });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
  });

  it('[ADLA-20] a known run dialog that comes back four times gets no key and ends blocked-dialog after the silence (exceptional)', async () => {
    const held = bed({ agent: { status: 'blocked' }, dialogs: [WELCOME_DIALOG] });
    held.rig.core.setScreen(SAMPLE_SLOT, WELCOME);
    const outcomes = [];
    for (let at = 0; at < 4; at += 1) outcomes.push(valueOf(await dialog(held))?.kind);
    expect(outcomes).toStrictEqual([
      'waiting-person',
      'waiting-person',
      'waiting-person',
      'waiting-person',
    ]);
    await held.rig.clock.advance(900_000);
    expect(valueOf(await dialog(held))).toStrictEqual({ kind: 'failed', cause: 'blocked-dialog' });
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(needsYou(held.rig.core)).toHaveLength(1);
    expect(runOf(held)?.dialogAnswers).toBe(0);
  });

  it('[ADLA-21] a screen that cannot be read after the window gives no key and no second prompt: the send waits as send-unverified (exceptional)', async () => {
    const stayed = bed({ wrap: layers(idleAfterPrompt(''), unreadable) });
    const waits = await order(stayed);
    expect(valueOf(waits)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(orderPrompts(stayed.rig.core)).toHaveLength(1);
    expect(callsOf(stayed.rig.core, 'keys')).toStrictEqual([]);
    expect(slotOf(stayed)?.phase).toBe('launched');
  });

  it('[ADLA-22] a state file that cannot be written before the send fails and sends no prompt', async () => {
    const held = bed();
    held.rig.files.failNextWrite();
    const result = await order(held);
    expect(result.kind).toBe('failure');
    expect(callsOf(held.rig.core, 'send')).toHaveLength(0);
  });

  it('[ADLA-23] a nudge that a screen with no input box does not show is not typed again: it waits as send-unverified, and the next call reads the screen again with no second send', async () => {
    const held = bed({
      wrap: layers(idleAfterPrompt('')),
      slot: {
        phase: 'running',
        session: {
          state: 'used',
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      },
    });
    const result = await follow(held, NUDGE);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([[SAMPLE_SLOT, textOf(NUDGE)]]);
    const key = `${SAMPLE_RUN}|Work order ${SAMPLE_RUN}, nudge 1`;
    expect(held.deps.memory.followSends.get(key)).toBe(1);
    expect(held.deps.memory.unproven.has(key)).toBe(true);
    const again = await follow(held, NUDGE);
    expect(valueOf(again)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(1);
    await held.rig.clock.advance(300_000);
    expect(valueOf(await follow(held, NUDGE))).toStrictEqual({
      kind: 'failed',
      cause: 'send-unverified',
    });
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
  });

  it('[ADLA-24] a follow-up waits for the phase running, the used session and the follow-up file', async () => {
    const early = bed({ files: [ROUND_FILE] });
    expect(valueOf(await follow(early, INPUTS))).toStrictEqual({
      kind: 'waiting',
      why: 'phase ordered',
    });
    const fresh = bed({ slot: { phase: 'running' }, files: [ROUND_FILE] });
    expect(valueOf(await follow(fresh, INPUTS))).toStrictEqual({
      kind: 'waiting',
      why: 'session cleared',
    });
    const missing = bed({
      slot: {
        phase: 'running',
        session: {
          state: 'used',
          clearedAt: null,
          startedIn: SERVER,
          lastTryAt: null,
        },
      },
      files: [],
    });
    expect(valueOf(await follow(missing, INPUTS))).toStrictEqual({
      kind: 'waiting',
      why: 'no follow-up file',
    });
    expect(callsOf(missing.rig.core, 'send')).toHaveLength(0);
  });

  it('[ADLA-25] a working agent, an agent with the status error, another harness in the terminal and a herdr-core error all wait with no prompt', async () => {
    const working = bed({ agent: { status: 'working' } });
    expect(valueOf(await order(working))).toStrictEqual({ kind: 'waiting', why: 'status working' });
    const erroring = bed({ agent: { status: 'error' } });
    expect(valueOf(await order(erroring))).toStrictEqual({ kind: 'waiting', why: 'status error' });
    const other = bed({ agent: { kind: 'codex' } });
    expect(valueOf(await order(other))).toStrictEqual({
      kind: 'waiting',
      why: 'another harness holds the terminal',
    });
    const down = bed();
    down.rig.core.failNext('agent', 'no-answer');
    expect(valueOf(await order(down))).toStrictEqual({
      kind: 'waiting',
      why: 'fake-host: no-answer',
    });
    for (const held of [working, erroring, other, down]) {
      expect(callsOf(held.rig.core, 'send')).toHaveLength(0);
    }
  });

  it('[ADLA-26] a slot with no run and a phase that is not ordered wait with no herdr-core call', async () => {
    const idle = bed({ slot: { run: null } });
    expect(valueOf(await order(idle))).toStrictEqual({ kind: 'waiting', why: 'no run' });
    const running = bed({ slot: { phase: 'running' } });
    expect(valueOf(await order(running))).toStrictEqual({ kind: 'waiting', why: 'phase running' });
    expect(idle.rig.core.calls).toHaveLength(0);
    expect(running.rig.core.calls).toHaveLength(0);
  });

  it('[ADLA-27] a released dialog clears the memory of the episode and the notice', async () => {
    const held = bed({ agent: { status: 'blocked' } });
    held.rig.core.setScreen(SAMPLE_SLOT, 'Some dialog that nobody knows');
    await dialog(held);
    expect(held.deps.notices.has(`block:${SAMPLE_SLOT}`)).toBe(true);
    expect(held.deps.memory.blockedSince.has(SAMPLE_RUN)).toBe(true);
    held.rig.core.setStatus(SAMPLE_SLOT, 'idle');
    held.rig.core.setScreen(SAMPLE_SLOT, 'ready');
    const result = await dialog(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'released' });
    expect(held.deps.notices.has(`block:${SAMPLE_SLOT}`)).toBe(false);
    expect(held.deps.memory.blockedSince.has(SAMPLE_RUN)).toBe(false);
  });

  it('[ADLA-30] a delivered follow-up of inputs or a gate starts a new round: the prompt time is new and the nudges start again; a delivered nudge sets the prompt time and keeps its count', async () => {
    const used = {
      phase: 'running',
      session: {
        state: 'used',
        clearedAt: null,
        startedIn: SERVER,
        lastTryAt: null,
      },
    } as const;
    const run = { nudges: 2, promptSentAt: '2026-12-18T09:00:00Z' };
    const rounded = bed({ slot: used, run, files: [ROUND_FILE] });
    expect(valueOf(await follow(rounded, INPUTS))).toStrictEqual({ kind: 'started', beat: true });
    expect(runOf(rounded)?.nudges).toBe(0);
    expect(runOf(rounded)?.promptSentAt).not.toBe('2026-12-18T09:00:00Z');
    const nudged = bed({
      slot: used,
      run: { ...run, nudges: 1 },
      files: [ORDER_FILE, RESULT_FILE],
    });
    await follow(nudged, NUDGE);
    expect(runOf(nudged)?.nudges).toBe(1);
    expect(runOf(nudged)?.promptSentAt).not.toBe('2026-12-18T09:00:00Z');
  });

  it('[ADLA-32] an idle agent of another life of the server is never used: it is ended, started again in the place, and the order goes out in the same call (valid)', async () => {
    const held = bed({
      slot: {
        session: {
          state: 'cleared',
          clearedAt: null,
          startedIn: 'server-0',
          lastTryAt: null,
        },
      },
    });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(held.rig.core, 'keys')[0]).toStrictEqual([SAMPLE_SLOT, [...EXIT_KEYS]]);
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
    expect(slotOf(held)?.session.startedIn).toBe(SERVER);
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
  });
});

describe('launch recovery: Given an existing session, When the agent or server changes, Then verify the occupant before sending the order', () => {
  it('[ADLA-33] a server that restarted between the setup and the send is seen: the id is read again and the agent is foreign', async () => {
    let id = SERVER;
    const held = bed({
      wrap: (base) => ({ ...base, instanceID: () => async () => Promise.resolve(ok(id)) }),
    });
    id = 'server-2';
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(held.rig.core, 'keys')[0]).toStrictEqual([SAMPLE_SLOT, [...EXIT_KEYS]]);
    expect(slotOf(held)?.session.startedIn).toBe('server-2');
    const gone = bed({
      wrap: (base) => ({ ...base, instanceID: () => async () => Promise.resolve(ok(undefined)) }),
    });
    expect(valueOf(await order(gone))).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(gone.rig.core, 'keys')[0]).toStrictEqual([SAMPLE_SLOT, [...EXIT_KEYS]]);
  });

  it('[ADLA-35] an order with no place for the run starts no harness, types nothing and waits with the reason (invalid)', async () => {
    const held = bed({ agent: null, place: null });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'no folder for the run' });
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
  });

  it('[ADLA-36] a follow-up with no harness in the terminal starts none and waits with the reason (invalid)', async () => {
    const held = bed({
      agent: null,
      slot: {
        phase: 'running',
        session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      },
      files: [ROUND_FILE],
    });
    const result = await follow(held, INPUTS);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'no harness for the follow-up' });
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
    expect(harnessStarts(held.rig.core)).toHaveLength(0);
  });

  it('[ADLA-37] a used session that already had its order sent once keeps its process: no key and no start, the order is sent again (exceptional)', async () => {
    const held = bed({
      slot: {
        session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      },
      run: { promptAttempts: 1 },
    });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(harnessStarts(held.rig.core)).toHaveLength(0);
  });

  it('[ADLA-38] a process that the old end could not stop keeps the order back: nothing is typed (exceptional)', async () => {
    const held = bed({
      slot: {
        session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      },
      wrap: (base) => ({ ...base, keys: () => async () => Promise.resolve(ok(undefined)) }),
    });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'the old harness did not end' });
    expect(orderPrompts(held.rig.core)).toHaveLength(0);
    expect(slotOf(held)?.session.state).toBe('needs-person');
  });

  it('[ADLA-34] a missing agent is started at most twice for one order, however often the gate runs, and the third call fails at once with the last reason, with no wait for the five minutes (exceptional)', async () => {
    const held = bed({ agent: null });
    held.rig.core.failNext('send', 'timeout');
    held.rig.core.failNext('send', 'timeout');
    const first = await order(held);
    expect(valueOf(first)).toMatchObject({ kind: 'waiting' });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(1);
    const second = await order(held);
    expect(valueOf(second)).toMatchObject({ kind: 'waiting' });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(2);
    const waited = valueOf(second);
    const why = waited?.kind === 'waiting' ? waited.why : '';
    expect(why).not.toBe('');
    const third = await order(held);
    expect(valueOf(third)).toStrictEqual({
      kind: 'failed',
      cause: 'session-not-ready',
      reason: why,
    });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(2);
  });

  it('[ADLA-39] a new order on the same slot starts its harness at once, with no wait for the five minutes of the old order (valid)', async () => {
    const held = bed({ agent: null });
    held.rig.core.failNext('send', 'timeout');
    held.rig.core.failNext('send', 'timeout');
    await order(held);
    await order(held);
    const next = bed({ agent: null, run: { runId: 'run-next' } });
    const again: Bed = { ...next, deps: { ...next.deps, memory: held.deps.memory } };
    const result = await order(again);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(harnessStarts(again.rig.core)).toHaveLength(1);
  });

  it('[ADLA-40] a start that ends on an unknown screen holds the slot in needs-person, saves the screen in the run folder and fails the order once with no second start (invalid)', async () => {
    const held = bed({ agent: null, wrap: layers(stuckOnScreen(THEME)) });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'failed', cause: 'start-needs-person' });
    expect(slotOf(held)?.session.state).toBe('needs-person');
    expect(held.rig.cell.get().holds).toMatchObject([
      { scope: `slot:${SAMPLE_SLOT}`, cause: 'start-screen' },
    ]);
    expect(held.rig.written.get(START_SCREEN_FILE)).toBe(THEME);
    expect(needsYou(held.rig.core).length).toBeGreaterThanOrEqual(1);
    expect(held.rig.deps.notices.has(`hold:${SAMPLE_SLOT}`)).toBe(true);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
    expect(orderPrompts(held.rig.core)).toHaveLength(0);
  });

  it('[ADLA-41] a start that does not confirm the model gets the same hold with the screen saved, and the harness is ended (invalid)', async () => {
    const held = bed({
      agent: null,
      harness: { claude: { modelProof: /never-on-screen/u } },
    });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'failed', cause: 'start-needs-person' });
    expect(slotOf(held)?.session.state).toBe('needs-person');
    expect(held.rig.written.has(START_SCREEN_FILE)).toBe(true);
    expect(orderPrompts(held.rig.core)).toHaveLength(0);
  });

  it('[ADLA-43] a start whose proof read gives a blank screen uses the second start try and holds no person (invalid)', async () => {
    const held = bed({
      agent: null,
      harness: { claude: { modelProof: /never-on-screen/u } },
      wrap: layers(screenAfterStart('')),
    });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'waiting', why: 'session: model not confirmed' });
    expect(slotOf(held)?.session.state).not.toBe('needs-person');
    expect(held.rig.written.has(START_SCREEN_FILE)).toBe(false);
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
    const second = await order(held);
    expect(valueOf(second)).toStrictEqual({ kind: 'waiting', why: 'session: model not confirmed' });
    expect(harnessStarts(held.rig.core)).toHaveLength(2);
    expect(held.rig.deps.notices.has(`hold:${SAMPLE_SLOT}`)).toBe(false);
  });

  it('[ADLA-44] a start that does not confirm the model on a screen with text holds the slot once, saves the screen and tries no second start (invalid)', async () => {
    const held = bed({
      agent: null,
      harness: { claude: { modelProof: /never-on-screen/u } },
      wrap: layers(screenAfterStart('Some text that nobody knows')),
    });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'failed', cause: 'start-needs-person' });
    expect(held.rig.written.get(START_SCREEN_FILE)).toBe('Some text that nobody knows');
    expect(slotOf(held)?.session.state).toBe('needs-person');
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
  });

  it('[ADLA-45] two starts with a blank proof screen end the order as session-not-ready at the third call (exceptional)', async () => {
    const held = bed({
      agent: null,
      harness: { claude: { modelProof: /never-on-screen/u } },
      wrap: layers(screenAfterStart('  \n ')),
    });
    await order(held);
    await order(held);
    const third = await order(held);
    expect(valueOf(third)).toMatchObject({ kind: 'failed', cause: 'session-not-ready' });
    expect(harnessStarts(held.rig.core)).toHaveLength(2);
    expect(held.rig.written.has(START_SCREEN_FILE)).toBe(false);
  });

  it('[ADLA-46] a harness that exits at once with error lines ends the order as start-exited with the first non-blank line, saves the screen, tries no second start, holds no person and keeps the slot free (invalid)', async () => {
    const screen = 'Error: --add-dir /x: sandbox profile does not let the session write there';
    const held = bed({
      agent: null,
      wrap: layers(exitsAfterStart(`\n  ${screen}  \nsecond line`)),
    });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({
      kind: 'failed',
      cause: 'start-exited',
      reason: screen,
    });
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
    expect(held.rig.written.get(START_SCREEN_FILE)).toContain(screen);
    expect(held.rig.written.get(START_SCREEN_FILE)).toContain('second line');
    expect(slotOf(held)?.session.state).toBe('not-started');
    expect(held.rig.deps.notices.has(`hold:${SAMPLE_SLOT}`)).toBe(false);
    expect(needsYou(held.rig.core)).toStrictEqual([]);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(await held.rig.core.foreground(SAMPLE_SLOT)({})).toStrictEqual({
      kind: 'ok',
      value: ['zsh'],
    });
    const next = bed({
      agent: null,
      run: { runId: 'run-next' },
      wrap: layers(exitsAfterStart('')),
    });
    const again: Bed = { ...next, deps: { ...next.deps, memory: held.deps.memory } };
    const retried = await order(again);
    expect(valueOf(retried)).toMatchObject({ kind: 'waiting' });
    expect(harnessStarts(again.rig.core)).toHaveLength(1);
  });

  it('[ADLA-47] the reason of start-exited is trimmed and has at most 300 characters (exceptional)', async () => {
    const held = bed({ agent: null, wrap: layers(exitsAfterStart(`   ${'e'.repeat(400)}   `)) });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({
      kind: 'failed',
      cause: 'start-exited',
      reason: 'e'.repeat(300),
    });
  });

  it('[ADLA-48] a harness that exits at once with no text keeps the second start try and ends as session-not-ready at the third call with the reason of the last try (invalid)', async () => {
    const held = bed({ agent: null, wrap: layers(exitsAfterStart('')) });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({
      kind: 'waiting',
      why: 'session: the harness exited at start',
    });
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
    const second = await order(held);
    expect(valueOf(second)).toStrictEqual({
      kind: 'waiting',
      why: 'session: the harness exited at start',
    });
    expect(harnessStarts(held.rig.core)).toHaveLength(2);
    const late = await order(held);
    expect(valueOf(late)).toStrictEqual({
      kind: 'failed',
      cause: 'session-not-ready',
      reason: 'session: the harness exited at start',
    });
    expect(harnessStarts(held.rig.core)).toHaveLength(2);
    expect(held.rig.written.has(START_SCREEN_FILE)).toBe(false);
  });

  it('[ADLA-49] a harness that keeps running after the start line is not read as exited, and the order goes out as before (valid)', async () => {
    const held = bed({ agent: null });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'started', beat: true });
    expect(harnessStarts(held.rig.core)).toHaveLength(1);
    expect(held.rig.written.has(START_SCREEN_FILE)).toBe(false);
  });

  it('[ADLA-42] a screen that cannot be saved still holds the slot and fails the order, with the failure in the log (exceptional)', async () => {
    const held = bed({ agent: null, wrap: layers(stuckOnScreen(THEME)) });
    const refused: Bed = {
      ...held,
      deps: {
        ...held.deps,
        writeText: (path) => async () =>
          Promise.resolve(err(new StateError({ message: 'disk full', file: path, problems: [] }))),
      },
    };
    const first = await order(refused);
    expect(valueOf(first)).toStrictEqual({ kind: 'failed', cause: 'start-needs-person' });
    expect(slotOf(refused)?.session.state).toBe('needs-person');
    expect(held.rig.log.events.some((entry) => entry.event === 'start-screen-not-saved')).toBe(
      true,
    );
  });

  it('[AD-HRC-63] a send that timed out may have written: it is not sent again at once, and the proof decides (exceptional)', async () => {
    const held = bed();
    held.rig.core.failNext('send', CORE_CODES.noAnswer);
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
    expect(slotOf(held)?.phase).toBe('launched');
    expect(runOf(held)?.promptAttempts).toBe(1);
    const second = await order(held);
    expect(valueOf(second)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
  });
  it('[ADLA-50] a start writes the environment into the session-env folder of the director home and types one short line that sources it (valid)', async () => {
    const held = bed({ agent: null });
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'started', beat: true });
    const file = `${HOME}/session-env/${SAMPLE_SLOT}.sh`;
    const text = held.rig.written.get(file) ?? '';
    expect(text).toContain("GH_CONFIG_DIR='");
    expect(text).toContain("GIT_CONFIG_VALUE_0='no-push://agent-director'");
    expect(text).toContain("NX_NO_CLOUD='true'");
    expect(text).toContain(' &&\nunset ');
    expect(text.trimEnd().split('\n').at(-1)).toBe(
      'test "$GIT_CONFIG_VALUE_0" = no-push://agent-director',
    );
    const sends = callsOf(held.rig.core, 'send').map((args) => String(args[1]));
    const typed = sends.filter(sourcesEnv);
    expect(typed).toHaveLength(1);
    expect(typed[0]?.startsWith(`. '${file}' && printf 'ad-env-%s-%s\\n' ok `)).toBe(true);
    expect(sends.some((line) => line.includes('export '))).toBe(false);
  });

  it('[ADLA-51] an env file that cannot be written falls back to the long line, with the failure in the log (invalid)', async () => {
    const held = bed({ agent: null });
    const refused: Bed = {
      ...held,
      deps: {
        ...held.deps,
        writeText: (path) => async () =>
          Promise.resolve(err(new StateError({ message: 'disk full', file: path, problems: [] }))),
      },
    };
    await order(refused);
    const sends = callsOf(held.rig.core, 'send').map((args) => String(args[1]));
    expect(sends.filter(sourcesEnv)).toHaveLength(0);
    expect(sends.filter((text) => text.startsWith('export GH_CONFIG_DIR='))).toHaveLength(1);
    const logged = held.rig.log.events.find((entry) => entry.event === 'session-env-file-failed');
    expect(logged?.detail).toStrictEqual({
      file: `${HOME}/session-env/${SAMPLE_SLOT}.sh`,
      why: 'disk full',
    });
  });

  it('[ADLA-52] a start of a fish terminal writes the fish file with the push guard last and sources it (exceptional)', async () => {
    const held = bed({ agent: null, shell: 'fish' });
    await order(held);
    const file = `${HOME}/session-env/${SAMPLE_SLOT}.fish`;
    const text = held.rig.written.get(file) ?? '';
    expect(text.trimEnd().split('\n').at(-1)).toBe(
      'test "$GIT_CONFIG_VALUE_0" = no-push://agent-director',
    );
    const typed = callsOf(held.rig.core, 'send')
      .map((args) => String(args[1]))
      .filter(sourcesEnv);
    expect(typed[0]?.startsWith(`source '${file}'; and printf `)).toBe(true);
  });

  it('[ADLA-54] a delivered order opens the round: the timing holds the time of the prompt, and a run with no timing stays without (valid)', async () => {
    const timed = bed({ run: { timing: freshTiming('claim-an-item', '2026-12-18T09:59:00Z') } });
    await order(timed);
    const sent = runOf(timed)?.promptSentAt;
    expect(sent?.startsWith('2026-12-18T10:00:')).toBe(true);
    expect(runOf(timed)?.timing).toStrictEqual({
      ...freshTiming('claim-an-item', '2026-12-18T09:59:00Z'),
      roundSentAt: sent,
    });
    const bare = bed();
    await order(bare);
    expect(runOf(bare)).not.toHaveProperty('timing');
  });

  it('[ADLA-55] a delivered nudge keeps the open round, a delivered follow-up of inputs opens a round that was closed, and a refused order opens none (exceptional)', async () => {
    const used = {
      phase: 'running',
      session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
    } as const;
    const open = {
      ...freshTiming('claim-an-item', '2026-12-18T09:00:00Z'),
      roundSentAt: '2026-12-18T09:30:00Z',
    };
    const nudged = bed({
      slot: used,
      run: { nudges: 1, promptSentAt: '2026-12-18T09:30:00Z', timing: open },
      files: [ORDER_FILE, RESULT_FILE],
    });
    await follow(nudged, NUDGE);
    expect(runOf(nudged)?.timing?.roundSentAt).toBe('2026-12-18T09:30:00Z');
    const closed = { ...open, roundSentAt: null };
    const rounded = bed({
      slot: used,
      run: { nudges: 2, promptSentAt: '2026-12-18T09:30:00Z', timing: closed },
      files: [ROUND_FILE],
    });
    await follow(rounded, INPUTS);
    expect(runOf(rounded)?.timing?.roundSentAt).toBe(runOf(rounded)?.promptSentAt);
    expect(runOf(rounded)?.timing?.roundSentAt).not.toBe('2026-12-18T09:30:00Z');
    const refused = bed({ agent: { status: 'blocked' }, run: { timing: closed } });
    await order(refused);
    expect(runOf(refused)?.timing?.roundSentAt).toBeNull();
  });
  it('[ADLA-58] the text of an earlier order on the screen is no proof of this order: no enter is pressed and the order waits (invalid)', async () => {
    const held = bed();
    held.rig.core.failNext('send', 'no-answer');
    held.rig.core.setScreen(SAMPLE_SLOT, '> Work order octo/other-slot@20261201T000000Z: read');
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(slotOf(held)?.session.state).not.toBe('cleared');
  });

  it('[ADLA-59] herdr-core answers not_found to the send: nothing was written, the order waits with the code and is sent at the next call (exceptional)', async () => {
    const held = bed();
    held.rig.core.failNext('send', CORE_CODES.notFound);
    const first = await order(held);
    expect(valueOf(first)).toStrictEqual({ kind: 'waiting', why: 'fake-host: not_found' });
    expect(slotOf(held)?.phase).toBe('ordered');
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    const second = await order(held);
    expect(valueOf(second)).toStrictEqual({ kind: 'started', beat: true });
  });

  it('[ADLA-60] herdr-core answers blocked to the send: the dialog path decides, the phase stays ordered and no key is sent (exceptional)', async () => {
    const held = bed();
    held.rig.core.failNext('send', CORE_CODES.blocked);
    const first = await order(held);
    expect(valueOf(first)).toMatchObject({ kind: 'blocked' });
    expect(slotOf(held)?.phase).toBe('ordered');
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
  });

  it('[ADLA-61] a deps value of 3 start tries starts a missing agent three times and the fourth call ends the order as session-not-ready (valid)', async () => {
    const base = bed({ agent: null });
    const held = {
      ...base,
      deps: { ...base.deps, times: { ...base.deps.times, startTries: 3, notReadySeconds: 60 } },
    };
    for (let at = 0; at < 3; at += 1) held.rig.core.failNext('send', 'timeout');
    for (let at = 1; at <= 3; at += 1) {
      const result = await order(held);
      expect(valueOf(result)).toMatchObject({ kind: 'waiting' });
      expect(callsOf(held.rig.core, 'send')).toHaveLength(at);
    }
    const fourth = await order(held);
    expect(valueOf(fourth)).toMatchObject({ kind: 'failed', cause: 'session-not-ready' });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(3);
  });

  it('[ADLA-62] a missing work order is still waiting before the not-ready time of the deps and failed at it (exceptional)', async () => {
    const base = bed({ files: [] });
    const held = {
      ...base,
      deps: { ...base.deps, times: { ...base.deps.times, notReadySeconds: 60 } },
    };
    expect(valueOf(await order(held))).toStrictEqual({ kind: 'waiting', why: 'no work order' });
    await held.rig.clock.advance(55_000);
    expect(valueOf(await order(held))).toStrictEqual({ kind: 'waiting', why: 'no work order' });
    await held.rig.clock.advance(6000);
    expect(valueOf(await order(held))).toStrictEqual({
      kind: 'failed',
      cause: 'session-not-ready',
    });
  });

  it('[ADLA-63] an order of a code stage with a real worktree gets the line that lets the model edit the worktree, with no unsafe character (valid)', async () => {
    const tree = {
      path: '/main/.worktrees/issue-3562',
      name: 'issue-3562',
      branch: 'issue-3562',
      detached: false,
      scratch: false,
      madeByThisRun: true,
    } as const;
    const held = bed({ run: { state: 'green', worktree: tree } });
    expect(valueOf(await order(held))).toStrictEqual({ kind: 'started', beat: true });
    const line = String(orderPrompts(held.rig.core)[0]?.[1]);
    expect(line.endsWith(CODE_REQUEST)).toBe(true);
    expect(line).not.toContain('return text only');
    expect(unsafeOf(CODE_REQUEST)).toStrictEqual([]);
    const made = orderLine({
      agentId: SAMPLE_AGENT,
      model: SAMPLE_MODEL,
      runId: SAMPLE_RUN,
      workOrder: ORDER_FILE,
      editsTree: true,
    });
    expect('line' in made && made.line.endsWith(CODE_REQUEST)).toBe(true);
  });

  it('[ADLA-64] an order of a plan stage, of a code stage with a scratch worktree or with no worktree keeps the text only line (invalid, exceptional)', async () => {
    const tree = {
      path: '/main/.worktrees/issue-3562',
      name: 'issue-3562',
      branch: 'issue-3562',
      detached: false,
      scratch: false,
      madeByThisRun: true,
    } as const;
    for (const run of [
      { state: 'plan', worktree: tree },
      { state: 'green', worktree: { ...tree, scratch: true } },
      { state: 'green', worktree: null },
    ] as const) {
      const held = bed({ run });
      expect(valueOf(await order(held))).toStrictEqual({ kind: 'started', beat: true });
      expect(String(orderPrompts(held.rig.core)[0]?.[1]).endsWith(TEST_REQUEST)).toBe(true);
    }
  });

  it('[ADLA-65] a turn that ends before the first look still proves the prompt: the turn counter of the session host is above its value at the send (valid)', async () => {
    const held = bed({ wrap: layers(shortTurn(1)) });
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(orderPrompts(held.rig.core)).toHaveLength(1);
  });

  it('[ADLA-66] a follow-up whose short turn ends before the first look is accepted, and no second Enter is sent (valid)', async () => {
    const held = bed({
      slot: {
        phase: 'running',
        session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
      },
      files: [ROUND_FILE],
      wrap: layers(shortTurn(1)),
    });
    const result = await follow(held, INPUTS);
    expect(valueOf(result)?.kind).toBe('started');
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
  });

  it('[ADLA-67] an idle harness whose turn counter did not move after the send is no proof, and on a screen that is not the input box no key goes in and the send waits unverified (invalid)', async () => {
    const held = bed({ wrap: layers(shortTurn(0)) });
    held.rig.core.setScreen(SAMPLE_SLOT, `> Work order ${SAMPLE_RUN}: read`);
    const result = await order(held);
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
  });

  it('[ADLA-68] a session host that cannot name the agent before the send gives no base, so only a working status proves the turn (exceptional)', async () => {
    const held = bed({ wrap: layers(shortTurn(1)) });
    held.rig.core.failNext('agent', 'no-answer');
    held.rig.core.setScreen(SAMPLE_SLOT, `> Work order ${SAMPLE_RUN}: read`);
    const result = await order(held);
    expect(valueOf(result)?.kind).not.toBe('started');
  });

  it('[ADLA-69] both order lines allow a shell command that only reads and forbid builds, tests and a command that changes a file, so a harness with no file tool can read its work order (valid, invalid)', () => {
    for (const line of [CODE_REQUEST, TEST_REQUEST]) {
      expect(line).toContain('a shell command that only reads');
      expect(line).toContain('Do not run builds, tests or a command that changes a file');
      expect(line).not.toContain('any commands');
    }
  });

  it('[ADLA-70] an order that has no folder for the run uses the two start tries, then fails at once with that reason and types nothing (exceptional)', async () => {
    const held = bed({ agent: null, place: null });
    expect(valueOf(await order(held))).toStrictEqual({
      kind: 'waiting',
      why: 'no folder for the run',
    });
    expect(valueOf(await order(held))).toStrictEqual({
      kind: 'waiting',
      why: 'no folder for the run',
    });
    expect(valueOf(await order(held))).toStrictEqual({
      kind: 'failed',
      cause: 'session-not-ready',
      reason: 'no folder for the run',
    });
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
  });

  it('[ADLA-71] the start tries used by one order do not count for the next order of the same slot, which has its own run id (valid)', async () => {
    const held = bed({ agent: null, place: null });
    await order(held);
    await order(held);
    expect(valueOf(await order(held))).toMatchObject({
      kind: 'failed',
      cause: 'session-not-ready',
    });
    const next = bed({ agent: null, place: null, run: { runId: 'octo/other@20261218T110000Z' } });
    const shared = { ...next, deps: { ...next.deps, memory: held.deps.memory } };
    expect(valueOf(await order(shared))).toStrictEqual({
      kind: 'waiting',
      why: 'no folder for the run',
    });
  });

  it('[ADLA-72] two sends that the host proves unwritten give the count back, so the third call still sends the order and the turn starts (exceptional)', async () => {
    const held = bed();
    held.rig.core.failNext('send', CORE_CODES.notFound);
    held.rig.core.failNext('send', CORE_CODES.notFound);
    expect(valueOf(await order(held))).toMatchObject({ kind: 'waiting' });
    expect(runOf(held)?.promptAttempts).toBe(0);
    expect(valueOf(await order(held))).toMatchObject({ kind: 'waiting' });
    expect(runOf(held)?.promptAttempts).toBe(0);
    expect(valueOf(await order(held))).toStrictEqual({ kind: 'started', beat: true });
    expect(runOf(held)?.promptAttempts).toBe(1);
  });

  it('[ADLA-73] a guard failure marked unwritten gives the count back too (valid)', async () => {
    const held = bed({
      wrap: (base) => ({
        ...base,
        send: (name, text) =>
          text.includes(SAMPLE_RUN)
            ? async () =>
                Promise.resolve(
                  err(new CoreError({ message: 'guard', code: 'no-answer', unwritten: true })),
                )
            : base.send(name, text),
      }),
    });
    expect(valueOf(await order(held))).toMatchObject({ kind: 'waiting' });
    expect(runOf(held)?.promptAttempts).toBe(0);
    expect(slotOf(held)?.phase).toBe('ordered');
  });

  it('[ADLA-74] the refunds are bounded: after three, a host that keeps refusing ends the order as prompt-not-delivered (invalid)', async () => {
    const held = bed();
    for (let at = 0; at < 6; at += 1) held.rig.core.failNext('send', CORE_CODES.notFound);
    const outcomes: (string | undefined)[] = [];
    for (let at = 0; at < 6; at += 1) {
      const result = valueOf(await order(held));
      outcomes.push(result?.kind === 'failed' ? result.cause : result?.kind);
    }
    expect(outcomes.slice(0, 3)).toStrictEqual(['waiting', 'waiting', 'waiting']);
    expect(outcomes).toContain('prompt-not-delivered');
    expect(runOf(held)?.promptAttempts).toBeGreaterThanOrEqual(2);
  });

  it('[ADLA-75] a send that may have been written keeps its count, and a follow-up keeps its own counter (exceptional)', async () => {
    const held = bed();
    held.rig.core.failNext('send', CORE_CODES.noAnswer);
    await order(held);
    expect(runOf(held)?.promptAttempts).toBe(1);
    expect(held.deps.memory.refunds.size).toBe(0);
  });

  it('[ADLA-76] the gate drops the memory of a run that no slot holds any more, and keeps the memory of the run it works on (valid)', async () => {
    const held = bed();
    held.deps.memory.starts.set('octo/gone@20261201T100000Z', 2);
    held.deps.memory.firstTry.set('octo/gone@20261201T100000Z|proof', 1);
    await order(held);
    expect([...held.deps.memory.starts.keys()]).not.toContain('octo/gone@20261201T100000Z');
    expect([...held.deps.memory.firstTry.keys()]).not.toContain('octo/gone@20261201T100000Z|proof');
  });
});
