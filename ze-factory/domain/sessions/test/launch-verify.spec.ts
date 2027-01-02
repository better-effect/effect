import { describe, expect, it } from '@rstest/core';
import { CORE_CODES, DEFAULT_TUNING, valueOp } from '@better-effect/zf-model';
import type { InputBoxShape } from '@better-effect/zf-harness-contract';
import type { AgentStatus, FollowUp, SlotRecord } from '@better-effect/zf-model';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { followUpLine, orderLine } from '../src/launch-lines.ts';
import { launchMemory } from '../src/launch-kit.ts';
import { sendFollowUp, sendOrder } from '../src/launch.ts';
import type { LaunchDeps } from '../src/launch-kit.ts';
import type { FollowSend, Ownership } from '../src/launch-types.ts';
import { lineMark } from '../src/launch-box.ts';
import type { Rig, WrapCore } from '../src/testkit/session-kit.ts';
import {
  callsOf,
  drive,
  failure,
  SERVER,
  sessionRig,
  valueOf,
} from '../src/testkit/session-kit.ts';

const ORDER_FILE = `${SAMPLE_RUN_DIR}/work-order.md`;
const ROUND_FILE = `${SAMPLE_RUN_DIR}/work-order-2.md`;
const RULE = '─'.repeat(40);
const BOX: InputBoxShape = {
  open: /^─{3,}(?:\s\S.*─)?$/u,
  first: /^❯(?:\s(.*))?$/u,
  more: /^\s{2}(.*)$/u,
  close: /^─{3,}$/u,
  footerMax: 2,
  busy: [/esc to interrupt/u],
};
const INPUTS: FollowUp = { kind: 'inputs', runId: SAMPLE_RUN, round: 2, file: ROUND_FILE };
const FOLLOW_LINE = lineText(followUpLine(INPUTS));
const ORDER_LINE = lineText(
  orderLine({
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    runId: SAMPLE_RUN,
    workOrder: ORDER_FILE,
  }),
);
const SUGGESTION = 'the test reports are in inputs, continue the work order';
const USED = { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null } as const;

type Look = { readonly status: AgentStatus; readonly screen: string } | 'works';

interface Bed {
  readonly rig: Rig;
  readonly deps: LaunchDeps;
}
interface Setup {
  readonly result?: boolean;
  readonly slot?: Partial<SlotRecord>;
  readonly before?: string;
  readonly afterSends?: readonly Look[];
  readonly afterKeys?: readonly Look[];
  readonly submitTries?: number;
  readonly loseAck?: boolean;
  readonly failKeys?: boolean;
  readonly replaceAfterKey?: boolean;
}

function lineText(made: ReturnType<typeof followUpLine>): string {
  return 'line' in made ? made.line : '';
}

function boxed(text: string, footer = '  ? for shortcuts'): string {
  return ['⏺ Done.', '', `${RULE} hd-worker-16 ─`, `❯ ${text}`, RULE, footer].join('\n');
}

function wrapped(text: string): string {
  const cut = text.indexOf(' ', 60);
  return boxed(`${text.slice(0, cut)}\n  ${text.slice(cut + 1)}`);
}

function show(base: FakeSessionHost, name: string, look: Look | undefined): void {
  if (look === undefined) return;
  if (look === 'works') {
    base.setStatus(name, 'working');
    return;
  }
  base.setStatus(name, look.status);
  base.setScreen(name, look.screen);
}

function scripted(setup: Setup): WrapCore {
  return (base) => {
    const inner: SessionHost = base;
    let sends = 0;
    let keys = 0;
    return {
      ...inner,
      send: (name, text) => async (ctx) => {
        const result = await inner.send(name, text)(ctx);
        show(base, name, setup.afterSends?.[sends]);
        sends += 1;
        if (setup.loseAck === true && result.kind === 'ok') return failure(CORE_CODES.noAnswer);
        return result;
      },
      keys: (name, pressed) => async (ctx) => {
        if (setup.failKeys === true) base.failNext('keys', CORE_CODES.noAnswer);
        const result = await inner.keys(name, pressed)(ctx);
        show(base, name, setup.afterKeys?.[keys]);
        if (setup.replaceAfterKey === true) base.setInstanceID('replacement');
        keys += 1;
        return result;
      },
    };
  };
}

function bed(setup: Setup = {}): Bed {
  const slot = sampleSlot({
    phase: 'running',
    session: USED,
    run: sampleRun({}),
    ...setup.slot,
  });
  const rig = sessionRig({
    state: sampleState({ slots: [slot] }),
    core: {
      coreId: SERVER,
      agents: [{ name: SAMPLE_SLOT, address: 't1', kind: 'claude', status: 'idle', turn: 0 }],
    },
    harness: { claude: { inputBox: BOX } },
    wrap: scripted(setup),
  });
  rig.core.setScreen(SAMPLE_SLOT, setup.before ?? boxed(''));
  const files = new Set<string>([
    ORDER_FILE,
    ROUND_FILE,
    ...(setup.result === true ? [`${SAMPLE_RUN_DIR}/result.json`] : []),
  ]);
  const deps: LaunchDeps = {
    ...rig.deps,
    exists: (path) => valueOp(files.has(path)),
    memory: launchMemory(),
    silenceMs: 900_000,
    times: { ...DEFAULT_TUNING.sessions, submitTries: setup.submitTries ?? 2 },
  };
  return { rig, deps };
}

async function follow(held: Bed, over: FollowSend & { readonly ownership?: Ownership } = {}) {
  return drive(
    sendFollowUp(held.deps, {
      slot: SAMPLE_SLOT,
      ownership: 'own',
      coreId: SERVER,
      followUp: INPUTS,
      ...over,
    })({}),
    held.rig.clock,
  );
}

async function order(held: Bed) {
  return drive(
    sendOrder(held.deps, { slot: SAMPLE_SLOT, ownership: 'own', coreId: SERVER })({}),
    held.rig.clock,
  );
}

function eventsOf(held: Bed, name: string): readonly unknown[] {
  return held.rig.log.events.filter((entry) => entry.event === name).map((entry) => entry.detail);
}

function keysOf(held: Bed): readonly (readonly unknown[])[] {
  return callsOf(held.rig.core, 'keys');
}

function idleWith(screen: string): Look {
  return { status: 'idle', screen };
}

describe('verified send: unit tests generated from this BDD description: Given a session of a run and a line that the director types with herdr-core, When no turn starts in the proof window, Then the director reads the agent and the screen and decides: a turn that started at once gets no key (SVF-01), the exact line in the input box of the idle input screen gets one more Enter and then runs, with send-unsubmitted and send-resubmitted events that hold the length and a short hash and never the text (SVF-02), an empty box or a box that still holds the text it held before the send is typed again once (SVF-03), and a second empty box ends the send as prompt-not-delivered (SVF-04), a dialog with the text gets no key and goes to the dialog path, and a screen with no input box or a busy footer gets no key and waits as send-unverified (SVF-05), the tries of the config are used up with the text still in the box and the send ends as prompt-not-accepted, with any number of tries (SVF-06), a status that is not idle or a box with another text gets no key (SVF-07), a follow-up that waits unverified is read again at the next call with no second typing, and its line in the box then gets the Enter (SVF-08), the send-unverified wait ends as a failed send-unverified after the not-ready time, so a turn that never started is never a run with no result (SVF-09), and a key that herdr-core refuses ends the step unverified (SVF-10); Given a follow-up whose send began before a restart, Then the session is asked first and the line is typed again only when the session did not get it (RSM-67, RSM-68), and the mark of the send is written before the line is typed (RSM-69)', () => {
  it('[RSM-67] a follow-up whose send began before a restart is not typed again when the session took the turn or wrote its result, and the send time is stored (valid)', async () => {
    const old = bed().rig.cell.get().slots.at(0)?.run?.promptSentAt;
    const beds = [
      { held: bed(), turn: -1 },
      { held: bed({ result: true }), turn: undefined },
    ];
    for (const { held, turn } of beds) {
      expect(valueOf(await follow(held, { begun: { turn } }))?.kind).toBe('started');
      expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
      const sentAt = held.rig.cell.get().slots.at(0)?.run?.promptSentAt;
      expect(sentAt).not.toBe(old);
    }
  });

  it('[RSM-68] a begun send that the session did not get is typed one time, and a session of unknown ownership gets nothing (valid, invalid)', async () => {
    const held = bed({ afterSends: ['works'] });
    expect(valueOf(await follow(held, { begun: { turn: 0 } }))?.kind).toBe('started');
    expect(callsOf(held.rig.core, 'send')).toHaveLength(1);
    const unknown = bed();
    const waited = await follow(unknown, { begun: { turn: 0 }, ownership: 'unknown' });
    expect(valueOf(waited)).toStrictEqual({ kind: 'waiting', why: 'ownership unknown' });
    expect(callsOf(unknown.rig.core, 'send')).toStrictEqual([]);
  });

  it('[RSM-69] the mark is written before the line is typed and holds the turn of that moment, and a gate that refuses writes no mark (valid, invalid)', async () => {
    const held = bed({ afterSends: ['works'] });
    const seen: { readonly turn: number | undefined; readonly sends: number }[] = [];
    const onSend: NonNullable<FollowSend['onSend']> = (turn) => {
      seen.push({ turn, sends: callsOf(held.rig.core, 'send').length });
      return valueOp(undefined);
    };
    await follow(held, { onSend });
    expect(seen).toStrictEqual([{ turn: 0, sends: 0 }]);
    await follow(bed(), { onSend, ownership: 'unknown' });
    expect(seen).toHaveLength(1);
  });

  it('[SVF-11] a lost acknowledgement after acceptance survives a restart without another send (exceptional)', async () => {
    const held = bed({ loseAck: true, afterSends: ['works'] });
    const begun: { turn: number | undefined } = { turn: undefined };
    const accepted = await follow(held, {
      onSend: (turn) => {
        begun.turn = turn;
        return valueOp(undefined);
      },
    });
    expect(valueOf(accepted)?.kind).toBe('started');
    expect(begun.turn).toBe(0);
    const restart = { ...held, deps: { ...held.deps, memory: launchMemory() } };
    expect(valueOf(await follow(restart, { begun }))?.kind).toBe('started');
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([[SAMPLE_SLOT, FOLLOW_LINE]]);
    expect(keysOf(held)).toStrictEqual([]);
  });

  it('[SVF-15] a completed turn after a lost acknowledgement cannot authorize replay without the old turn counter (exceptional)', async () => {
    for (const mode of ['order', 'follow']) {
      const held = bed({
        loseAck: true,
        afterSends: [idleWith('loading')],
        slot: mode === 'order' ? { phase: 'ordered', session: { ...USED, state: 'cleared' } } : {},
      });
      const first = mode === 'order' ? await order(held) : await follow(held);
      expect(valueOf(first)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
      held.rig.core.setStatus(SAMPLE_SLOT, 'done');
      held.rig.core.setScreen(SAMPLE_SLOT, boxed(''));
      const restart = { ...held, deps: { ...held.deps, memory: launchMemory() } };
      const recovered =
        mode === 'order'
          ? await order(restart)
          : await follow(restart, { begun: { turn: undefined } });
      expect(valueOf(recovered)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
      expect(callsOf(held.rig.core, 'send')).toStrictEqual([
        [SAMPLE_SLOT, mode === 'order' ? ORDER_LINE : FOLLOW_LINE],
      ]);
      expect(keysOf(held)).toStrictEqual([]);
    }
  });

  it('[SVF-16] a host replacement during submit wait gets no more Enter keys (invalid)', async () => {
    const held = bed({
      before: boxed(FOLLOW_LINE),
      afterKeys: [idleWith(boxed(FOLLOW_LINE))],
      replaceAfterKey: true,
    });
    expect(valueOf(await follow(held, { begun: { turn: 0 } }))?.kind).toBe('failed');
    expect(keysOf(held)).toStrictEqual([[SAMPLE_SLOT, ['enter']]]);
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
  });

  it('[SVF-17] a same-name agent at another address cannot receive the order (invalid)', async () => {
    const held = bed({
      slot: { terminal: { name: SAMPLE_SLOT, address: 'another' } },
    });
    expect(valueOf(await follow(held))?.kind).toBe('waiting');
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
    expect(keysOf(held)).toStrictEqual([]);
  });

  it('[SVF-18] an occupant replaced between the gate and the turn counter read gets neither mark nor send (invalid)', async () => {
    const held = bed();
    const inner = held.deps.core;
    let reads = 0;
    let marks = 0;
    const core: SessionHost = {
      ...inner,
      agent: (name) => async (ctx) => {
        const result = await inner.agent(name)(ctx);
        reads += 1;
        if (reads === 1 || result.kind !== 'ok' || result.value === undefined) return result;
        return { ...result, value: { ...result.value, address: 'replacement' } };
      },
    };
    const outcome = await follow(
      { ...held, deps: { ...held.deps, core } },
      {
        onSend: () => {
          marks += 1;
          return valueOp(undefined);
        },
      },
    );
    expect(valueOf(outcome)).toStrictEqual({ kind: 'failed', cause: 'session-lost' });
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
    expect(marks).toBe(0);
  });

  it('[SVF-12] neither a different run, a reused terminal nor another host instance can prove or resubmit a follow-up (invalid)', async () => {
    const changed = bed({ before: boxed(FOLLOW_LINE) });
    changed.rig.core.setInstanceID('replacement');
    const moved = bed({
      slot: { terminal: { name: SAMPLE_SLOT, address: 'another' } },
      before: boxed(FOLLOW_LINE),
    });
    const stale = bed({ slot: { run: sampleRun({ runId: 'replacement' }) }, result: true });
    for (const held of [changed, moved, stale]) {
      expect(valueOf(await follow(held, { begun: { turn: 0 } }))?.kind).toBe('failed');
      expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
      expect(keysOf(held)).toStrictEqual([]);
    }
  });

  it('[SVF-13] a restart with an ambiguous screen or a different round in the box never blindly replays a send (exceptional)', async () => {
    for (const before of [
      'loading',
      boxed(FOLLOW_LINE.replace('round 2', 'round 1')),
      [FOLLOW_LINE, boxed('')].join('\n'),
    ]) {
      const held = bed({ before });
      const outcome = await follow(held, { begun: { turn: 0 } });
      expect(valueOf(outcome)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
      expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
      expect(keysOf(held)).toStrictEqual([]);
    }
  });

  it('[SVF-14] an unconfirmed order with unknown ownership cannot send Enter or retype (invalid)', async () => {
    const held = bed({
      slot: { phase: 'launched', run: sampleRun({ promptAttempts: 1 }) },
      before: boxed(ORDER_LINE),
    });
    const result = await drive(
      sendOrder(held.deps, { slot: SAMPLE_SLOT, ownership: 'unknown', coreId: SERVER })({}),
      held.rig.clock,
    );
    expect(valueOf(result)).toStrictEqual({ kind: 'waiting', why: 'ownership unknown' });
    expect(keysOf(held)).toStrictEqual([]);
    expect(callsOf(held.rig.core, 'send')).toStrictEqual([]);
  });

  it('[SVF-01] a follow-up whose turn starts at once gets no key and no send event (valid)', async () => {
    const held = bed({ afterSends: ['works'] });
    expect(valueOf(await follow(held))).toStrictEqual({ kind: 'started', beat: true });
    expect(keysOf(held)).toStrictEqual([]);
    expect(eventsOf(held, 'send-unsubmitted')).toStrictEqual([]);
  });

  it('[SVF-02] the exact follow-up in the box of the idle screen gets one more Enter, then runs, and the events hold no text (valid)', async () => {
    const held = bed({ afterSends: [idleWith(wrapped(FOLLOW_LINE))], afterKeys: ['works'] });
    expect(valueOf(await follow(held))).toStrictEqual({ kind: 'started', beat: true });
    expect(keysOf(held)).toStrictEqual([[SAMPLE_SLOT, ['enter']]]);
    expect(callsOf(held.rig.core, 'send')).toHaveLength(1);
    const mark = lineMark(FOLLOW_LINE);
    expect(eventsOf(held, 'send-unsubmitted')).toStrictEqual([
      { mode: 'follow', harness: 'claude', try: 1, left: 1, ...mark },
    ]);
    expect(eventsOf(held, 'send-resubmitted')).toStrictEqual([
      { mode: 'follow', harness: 'claude', try: 1, ...mark },
    ]);
    expect(JSON.stringify(held.rig.log.events)).not.toContain('the inputs that you asked for');
  });

  it('[SVF-03] an empty box, and a box that still shows the suggestion it showed before the send, are typed again once and then run (valid)', async () => {
    const empty = bed({ afterSends: [idleWith(boxed('')), 'works'] });
    expect(valueOf(await follow(empty))).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(empty.rig.core, 'send')).toStrictEqual([
      [SAMPLE_SLOT, FOLLOW_LINE],
      [SAMPLE_SLOT, FOLLOW_LINE],
    ]);
    expect(keysOf(empty)).toStrictEqual([]);
    expect(eventsOf(empty, 'send-lost')).toMatchObject([{ why: 'box-empty' }]);
    const kept = bed({
      before: boxed(SUGGESTION),
      afterSends: [idleWith(boxed(SUGGESTION)), 'works'],
    });
    expect(valueOf(await follow(kept))).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(kept.rig.core, 'send')).toHaveLength(2);
    expect(eventsOf(kept, 'send-lost')).toMatchObject([{ why: 'box-unchanged' }]);
  });

  it('[SVF-04] an order whose box stays empty after the second typing ends as prompt-not-delivered with no key (invalid)', async () => {
    const held = bed({
      slot: { phase: 'ordered', session: { ...USED, state: 'cleared' } },
      afterSends: [idleWith(boxed('')), idleWith(boxed(''))],
    });
    expect(valueOf(await order(held))).toStrictEqual({
      kind: 'failed',
      cause: 'prompt-not-delivered',
    });
    expect(
      callsOf(held.rig.core, 'send').filter((args) => String(args[1]) === ORDER_LINE),
    ).toHaveLength(2);
    expect(keysOf(held)).toStrictEqual([]);
  });

  it('[SVF-05] a dialog with the text gets no key and goes to the dialog path, and a screen with no input box or a busy footer gets no key and waits as send-unverified (invalid)', async () => {
    const dialog = bed({
      afterSends: [idleWith(`${FOLLOW_LINE}\nDo you want to proceed?\n❯ 1. Yes\n  2. No`)],
    });
    expect(valueOf(await follow(dialog))).toMatchObject({ kind: 'blocked' });
    expect(keysOf(dialog)).toStrictEqual([]);
    for (const screen of [`> ${FOLLOW_LINE}`, boxed(FOLLOW_LINE, '  esc to interrupt'), '']) {
      const held = bed({ afterSends: [idleWith(screen)] });
      expect(valueOf(await follow(held))).toStrictEqual({
        kind: 'waiting',
        why: 'send-unverified',
      });
      expect(keysOf(held)).toStrictEqual([]);
      expect(callsOf(held.rig.core, 'send')).toHaveLength(1);
    }
  });

  it('[SVF-06] the text that stays in the box after each Enter uses up the tries of the config and ends as prompt-not-accepted, with any number of tries (exceptional)', async () => {
    const still = idleWith(boxed(FOLLOW_LINE));
    const two = bed({ afterSends: [still], afterKeys: [still, still] });
    expect(valueOf(await follow(two))).toStrictEqual({
      kind: 'failed',
      cause: 'prompt-not-accepted',
    });
    expect(keysOf(two)).toHaveLength(2);
    expect(eventsOf(two, 'send-unsubmitted')).toHaveLength(3);
    const many = bed({
      afterSends: [still],
      afterKeys: [still, still, still, still],
      submitTries: 5,
    });
    expect(valueOf(await follow(many))).toStrictEqual({
      kind: 'failed',
      cause: 'prompt-not-accepted',
    });
    expect(keysOf(many)).toHaveLength(5);
  });

  it('[SVF-07] the text in the box with a status that is not idle, and a box with a text that was not there before, get no key (invalid)', async () => {
    const unknown = bed({ afterSends: [{ status: 'unknown', screen: boxed(FOLLOW_LINE) }] });
    expect(valueOf(await follow(unknown))).toStrictEqual({
      kind: 'waiting',
      why: 'send-unverified',
    });
    expect(keysOf(unknown)).toStrictEqual([]);
    expect(eventsOf(unknown, 'send-unverified')).toMatchObject([{ why: 'status unknown' }]);
    const other = bed({ afterSends: [idleWith(boxed(SUGGESTION))] });
    expect(valueOf(await follow(other))).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(keysOf(other)).toStrictEqual([]);
    expect(callsOf(other.rig.core, 'send')).toHaveLength(1);
    expect(eventsOf(other, 'send-unverified')).toMatchObject([{ why: 'box-other' }]);
  });

  it('[SVF-08] a follow-up that waits unverified is read again at the next call with no second typing, and its line in the box then gets the Enter (valid)', async () => {
    const held = bed({ afterSends: [idleWith('')], afterKeys: ['works'] });
    expect(valueOf(await follow(held))).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    held.rig.core.setScreen(SAMPLE_SLOT, boxed(FOLLOW_LINE));
    expect(valueOf(await follow(held))).toStrictEqual({ kind: 'started', beat: true });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(1);
    expect(keysOf(held)).toStrictEqual([[SAMPLE_SLOT, ['enter']]]);
    expect(held.deps.memory.unproven.size).toBe(0);
  });

  it('[SVF-09] a follow-up that stays unverified ends as a failed send-unverified after the not-ready time, never as a run with no result (exceptional)', async () => {
    const held = bed({ afterSends: [idleWith('')] });
    expect(valueOf(await follow(held))).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    await held.rig.clock.advance(DEFAULT_TUNING.sessions.notReadySeconds * 1000);
    expect(valueOf(await follow(held))).toStrictEqual({ kind: 'failed', cause: 'send-unverified' });
    expect(callsOf(held.rig.core, 'send')).toHaveLength(1);
    expect(eventsOf(held, 'send-unverified')).toMatchObject([{ final: false }, { final: true }]);
  });

  it('[SVF-10] an Enter that herdr-core refuses ends the step as send-unverified (exceptional)', async () => {
    const held = bed({ afterSends: [idleWith(boxed(FOLLOW_LINE))], failKeys: true });
    expect(valueOf(await follow(held))).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(eventsOf(held, 'send-unverified')).toMatchObject([{ why: 'keys no-answer' }]);
  });
});
