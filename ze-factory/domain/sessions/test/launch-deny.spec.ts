import { describe, expect, it } from '@rstest/core';
import { CORE_CODES, valueOp } from '@better-effect/zf-model';
import type { HarnessID, RunRecord, SlotRecord } from '@better-effect/zf-model';
import type { DenyPrompt } from '@better-effect/zf-harness-contract';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import {
  SAMPLE_RUN,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { answerDialog } from '../src/launch-dialog.ts';
import { launchMemory } from '../src/launch-kit.ts';
import type { LaunchDeps } from '../src/launch-kit.ts';
import { MAX_DENIALS, STILL_MS } from '../src/launch-dialog.ts';
import { callsOf, drive, sessionRig, valueOf } from '../src/testkit/session-kit.ts';
import type { Rig, WrapCore } from '../src/testkit/session-kit.ts';
import { TRUST_DIALOGS } from './support/dialog-rig.ts';

const CHROME: DenyPrompt = Object.freeze({
  name: 'claude-in-chrome',
  patterns: Object.freeze([/Claude in Chrome wants to use the browser/u]),
  allow: Object.freeze(/^Allow$/u),
  deny: Object.freeze(/^Deny$/u),
  footer: Object.freeze(/^enter to confirm · esc to cancel$/u),
  after: Object.freeze(['enter']),
});
const TITLE =
  ' Claude in Chrome wants to use the browser                                  ctrl+x r to report unwanted prompt';
const FOOTER = ' enter to confirm · esc to cancel';
const CHROME_SCREEN = [
  'Claude in Chrome[browser_batch]',
  '─'.repeat(60),
  TITLE,
  '',
  ' ❯ 1. Allow',
  '   2. Deny',
  '',
  FOOTER,
].join('\n');
const SWAPPED_SCREEN = [TITLE, '', '   1. Deny', ' ❯ 2. Allow', '', FOOTER].join('\n');
const DENY_MARKED_SCREEN = [TITLE, '', '   1. Allow', ' ❯ 2. Deny', '', FOOTER].join('\n');
const THREE_SCREEN = [TITLE, '', ' ❯ 1. Allow', '   2. Allow always', '   3. Deny', FOOTER].join(
  '\n',
);
const TWO_DENY_SCREEN = [TITLE, ' ❯ 1. Allow', '   2. Deny', '   3. Deny', FOOTER].join('\n');
const NO_DENY_SCREEN = [TITLE, ' ❯ 1. Allow', '   2. Allow always', FOOTER].join('\n');
const TRUST_SCREEN = 'Welcome\nDo you trust the files in this folder?\n ❯ 1. Yes\n   2. No\n';
const BYPASS_SCREEN = 'WARNING: Bypass Permissions mode\n ❯ 1. No, exit\n   2. Yes, I accept\n';
const UNKNOWN_SCREEN = 'Some dialog that nobody knows\n ❯ 1. Allow\n   2. Deny';
const TRANSCRIPT_SCREEN = [CHROME_SCREEN, 'a', 'b', 'c', 'd'].join('\n');
const SILENCE_MS = 900_000;
const SECOND_MS = 1000;
const TICK_MS = 15_000;

interface Setup {
  readonly screen?: string;
  readonly graceMs?: number;
  readonly answers?: number;
  readonly harness?: HarnessID;
  readonly run?: Partial<RunRecord> | null;
  readonly denyPrompts?: readonly DenyPrompt[];
  readonly wrap?: WrapCore;
}
interface Bed {
  readonly rig: Rig;
  readonly deps: LaunchDeps;
}

function slotOf(setup: Setup): SlotRecord {
  const harness = setup.harness ?? 'claude';
  return sampleSlot({
    harness,
    phase: 'running',
    session: { state: 'used', clearedAt: null, startedIn: 'server-1', lastTryAt: null },
    run: setup.run === null ? null : sampleRun({ dialogAnswers: setup.answers ?? 0, ...setup.run }),
  });
}

function bed(setup: Setup = {}): Bed {
  const harness = setup.harness ?? 'claude';
  const rig = sessionRig({
    state: sampleState({ slots: [slotOf(setup)] }),
    core: {
      coreId: 'server-1',
      agents: [{ name: SAMPLE_SLOT, address: 't1', kind: harness, status: 'blocked', turn: 0 }],
    },
    harness: {
      [harness]: { dialogs: TRUST_DIALOGS, denyPrompts: setup.denyPrompts ?? [CHROME] },
    },
    ...(setup.wrap === undefined ? {} : { wrap: setup.wrap }),
  });
  rig.core.setScreen(SAMPLE_SLOT, setup.screen ?? CHROME_SCREEN);
  const deps: LaunchDeps = {
    ...rig.deps,
    exists: () => valueOp(true),
    memory: launchMemory(),
    silenceMs: SILENCE_MS,
    ...(setup.graceMs === undefined ? {} : { denyGraceMs: setup.graceMs }),
  };
  return { rig, deps };
}

async function look(held: Bed) {
  return valueOf(await drive(answerDialog(held.deps, { slot: SAMPLE_SLOT })({}), held.rig.clock));
}

function keysOf(core: FakeSessionHost): readonly (readonly unknown[])[] {
  return callsOf(core, 'keys');
}

function eventsOf(held: Bed, name: string) {
  return held.rig.log.events.filter((event) => event.event === name);
}

function answersOf(held: Bed): number | undefined {
  return held.rig.cell.get().slots[0]?.run?.dialogAnswers;
}

function needsYou(core: FakeSessionHost): readonly (readonly unknown[])[] {
  return callsOf(core, 'label').filter((args) => JSON.stringify(args).includes('needs you'));
}

function answered(): WrapCore {
  return (base) => ({
    ...base,
    keys: (name, keys) => async (ctx) => {
      const result = await base.keys(name, keys)(ctx);
      base.setStatus(name, 'idle');
      base.setScreen(name, 'ready');
      return result;
    },
  });
}

describe('launch deny: unit tests generated from this BDD description: Given a running session of a harness that declares a permission prompt that the director may deny, When the screen shows exactly that prompt at its bottom, Then the director sends the deny keys that it reads from the screen once, writes one event prompt-denied, counts the denial in the run and the run goes on (ADLD-01, ADLD-02); a start screen, the trust screen, the bypass warning, an unknown running screen, a prompt higher up in the transcript, a prompt where the deny option is not found exactly once, a harness with no declared prompt and a slot with no run get no key and keep the path of today (ADLD-03 to ADLD-08); the sixth denial in one run, a prompt that stays after the keys and keys that fail fall back to the path of today (ADLD-09 to ADLD-11); with a grace of N seconds the person is told first, the keys go only after N seconds and a prompt that a person answered inside the grace gets no key (ADLD-12 to ADLD-16); the enter is sent only when the screen just read shows the marker on Deny, a select step is followed by a confirm step at the next look, and no enter is sent when the prompt is gone, another screen shows or the same select step repeats (ADLD-17 to ADLD-23)', () => {
  it('[ADLD-01] the Chrome prompt is denied once with the number from the screen and no enter, and the run goes on (valid)', async () => {
    const held = bed({ wrap: answered() });
    expect(await look(held)).toStrictEqual({ kind: 'denied', prompt: 'claude-in-chrome' });
    expect(keysOf(held.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['2']]]);
    const events = eventsOf(held, 'prompt-denied');
    expect(events).toHaveLength(1);
    expect(events[0]).toStrictEqual({
      slot: SAMPLE_SLOT,
      runId: SAMPLE_RUN,
      event: 'prompt-denied',
      detail: {
        prompt: 'claude-in-chrome',
        what: 'Claude in Chrome wants to use the browser ctrl+x r to report unwanted prompt',
        keys: '2',
      },
    });
    expect(answersOf(held)).toBe(1);
    expect(needsYou(held.rig.core)).toHaveLength(0);
    expect(held.rig.log.events.find((event) => event.event === 'blocked-unknown')).toBeUndefined();
  });

  it('[ADLD-02] another order or numbering is read from the screen: the deny number is the one before Deny (valid)', async () => {
    const swapped = bed({ screen: SWAPPED_SCREEN });
    expect(await look(swapped)).toMatchObject({ kind: 'denied' });
    expect(keysOf(swapped.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['1']]]);
    const three = bed({ screen: THREE_SCREEN });
    expect(await look(three)).toMatchObject({ kind: 'denied' });
    expect(keysOf(three.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['3']]]);
  });

  it('[ADLD-03] a start screen, the trust screen, the bypass warning and an unknown running screen get no key (invalid)', async () => {
    for (const screen of [TRUST_SCREEN, BYPASS_SCREEN, UNKNOWN_SCREEN]) {
      const held = bed({ screen });
      expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
      expect(keysOf(held.rig.core)).toStrictEqual([]);
      expect(eventsOf(held, 'prompt-denied')).toStrictEqual([]);
      expect(answersOf(held)).toBe(0);
      expect(needsYou(held.rig.core)).toHaveLength(1);
    }
  });

  it('[ADLD-04] the Chrome prompt higher up in the transcript, with other lines below it, gets no key (invalid)', async () => {
    const held = bed({ screen: TRANSCRIPT_SCREEN });
    held.rig.core.setStatus(SAMPLE_SLOT, 'blocked');
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toStrictEqual([]);
  });

  it('[ADLD-05] the words of a model that look like the prompt, with no marked option, get no key (invalid)', async () => {
    const prose = ['I would ask:', '1. Allow', '2. Deny', FOOTER].join('\n');
    const held = bed({ screen: prose });
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toStrictEqual([]);
  });

  it('[ADLD-06] a deny option that is not found exactly once gets no key (exceptional)', async () => {
    for (const screen of [TWO_DENY_SCREEN, NO_DENY_SCREEN]) {
      const held = bed({ screen });
      expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
      expect(keysOf(held.rig.core)).toStrictEqual([]);
    }
  });

  it('[ADLD-07] a harness with no declared prompt gets no key on the same screen (invalid)', async () => {
    const held = bed({ harness: 'codex', denyPrompts: [] });
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toStrictEqual([]);
    expect(answersOf(held)).toBe(0);
  });

  it('[ADLD-08] a slot with no run gets no key (invalid)', async () => {
    const held = bed({ run: null });
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toStrictEqual([]);
  });

  it('[ADLD-09] the sixth denial in one run falls back to the give-up path (exceptional)', async () => {
    const held = bed();
    for (let at = 0; at < MAX_DENIALS; at += 1) {
      held.rig.core.setStatus(SAMPLE_SLOT, 'blocked');
      held.rig.core.setScreen(SAMPLE_SLOT, CHROME_SCREEN);
      expect(await look(held)).toMatchObject({ kind: 'denied' });
      await held.rig.clock.advance(STILL_MS * 2);
    }
    expect(keysOf(held.rig.core)).toHaveLength(MAX_DENIALS);
    expect(answersOf(held)).toBe(MAX_DENIALS);
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toHaveLength(MAX_DENIALS);
    await held.rig.clock.advance(SILENCE_MS);
    expect(await look(held)).toStrictEqual({ kind: 'failed', cause: 'blocked-dialog' });
    expect(eventsOf(held, 'prompt-denied')).toHaveLength(MAX_DENIALS);
  });

  it('[ADLD-10] a prompt that is still there after the keys waits one look and then takes the path of today, with no second key (exceptional)', async () => {
    const held = bed();
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toStrictEqual({ kind: 'still-blocked' });
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toHaveLength(1);
    expect(needsYou(held.rig.core)).toHaveLength(1);
    let last = await look(held);
    for (let at = 0; at < SILENCE_MS / TICK_MS; at += 1) {
      await held.rig.clock.advance(TICK_MS);
      last = await look(held);
    }
    expect(last).toStrictEqual({ kind: 'failed', cause: 'blocked-dialog' });
    expect(keysOf(held.rig.core)).toHaveLength(1);
  });

  it('[ADLD-11] keys that fail fall back to the path of today and count no denial (exceptional)', async () => {
    const held = bed();
    held.rig.core.failNext('keys', CORE_CODES.notFound);
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(answersOf(held)).toBe(0);
    expect(eventsOf(held, 'prompt-denied')).toStrictEqual([]);
  });

  it('[ADLD-12] with a grace the person is told first and no key goes before the grace has passed (valid)', async () => {
    const held = bed({ graceMs: 30 * SECOND_MS });
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toStrictEqual([]);
    expect(needsYou(held.rig.core)).toHaveLength(1);
  });

  it('[ADLD-13] with a grace the keys go once the prompt is still there after the grace, and the notice is cleared (valid)', async () => {
    const held = bed({ graceMs: 30 * SECOND_MS });
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    await held.rig.clock.advance(30 * SECOND_MS);
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    expect(keysOf(held.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['2']]]);
    expect(held.deps.notices.has(`block:${SAMPLE_SLOT}`)).toBe(false);
    expect(held.deps.memory.blockedSince.has(SAMPLE_RUN)).toBe(false);
  });

  it('[ADLD-14] a prompt that a person answered inside the grace gets no key and the memory is cleared (valid)', async () => {
    const held = bed({ graceMs: 30 * SECOND_MS });
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    held.rig.core.setStatus(SAMPLE_SLOT, 'working');
    held.rig.core.setScreen(SAMPLE_SLOT, 'working on it');
    await held.rig.clock.advance(31 * SECOND_MS);
    expect(await look(held)).toStrictEqual({ kind: 'released' });
    expect(keysOf(held.rig.core)).toStrictEqual([]);
    expect(eventsOf(held, 'prompt-denied')).toStrictEqual([]);
    expect(held.deps.memory.blockedSince.has(SAMPLE_RUN)).toBe(false);
  });

  it('[ADLD-15] a graceSeconds of 0 denies at the first look, as the default does (valid)', async () => {
    const held = bed({ graceMs: 0 });
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    expect(keysOf(held.rig.core)).toHaveLength(1);
  });

  it('[ADLD-16] a new prompt after the window of the first denial is denied again with its own grace memory (valid)', async () => {
    const held = bed({ wrap: answered() });
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    held.rig.core.setStatus(SAMPLE_SLOT, 'blocked');
    held.rig.core.setScreen(SAMPLE_SLOT, CHROME_SCREEN);
    await held.rig.clock.advance(STILL_MS);
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    expect(keysOf(held.rig.core)).toHaveLength(2);
    expect(answersOf(held)).toBe(2);
  });

  it('[ADLD-17] a prompt with the marker on Allow gets only the deny number, never enter (valid)', async () => {
    const held = bed();
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    expect(keysOf(held.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['2']]]);
  });

  it('[ADLD-18] a prompt with the marker on Deny gets only enter, with one count and the event prompt-denied (valid)', async () => {
    const held = bed({ screen: DENY_MARKED_SCREEN });
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    expect(keysOf(held.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['enter']]]);
    expect(answersOf(held)).toBe(1);
    expect(eventsOf(held, 'prompt-denied')).toHaveLength(1);
    expect(eventsOf(held, 'prompt-deny-confirmed')).toStrictEqual([]);
  });

  it('[ADLD-19] a select step after which the prompt is gone sends no enter at any time (invalid)', async () => {
    const held = bed();
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    held.rig.core.setStatus(SAMPLE_SLOT, 'working');
    held.rig.core.setScreen(SAMPLE_SLOT, 'working on it');
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toStrictEqual({ kind: 'released' });
    held.rig.core.setStatus(SAMPLE_SLOT, 'blocked');
    held.rig.core.setScreen(SAMPLE_SLOT, UNKNOWN_SCREEN);
    await held.rig.clock.advance(TICK_MS);
    await look(held);
    expect(keysOf(held.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['2']]]);
  });

  it('[ADLD-20] a select step followed by the same prompt with the marker on Deny sends enter at once, counts one denial and writes prompt-deny-confirmed (valid)', async () => {
    const held = bed();
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    held.rig.core.setScreen(SAMPLE_SLOT, DENY_MARKED_SCREEN);
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toStrictEqual({ kind: 'denied', prompt: 'claude-in-chrome' });
    expect(keysOf(held.rig.core)).toStrictEqual([
      [SAMPLE_SLOT, ['2']],
      [SAMPLE_SLOT, ['enter']],
    ]);
    expect(answersOf(held)).toBe(1);
    expect(eventsOf(held, 'prompt-denied')).toHaveLength(1);
    const confirmed = eventsOf(held, 'prompt-deny-confirmed');
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]?.detail).toMatchObject({ prompt: 'claude-in-chrome', keys: 'enter' });
  });

  it('[ADLD-21] a select step followed by a different screen that is no deny prompt sends no key (invalid)', async () => {
    const held = bed();
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    held.rig.core.setScreen(SAMPLE_SLOT, UNKNOWN_SCREEN);
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    held.rig.core.setScreen(SAMPLE_SLOT, TRUST_SCREEN);
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['2']]]);
  });

  it('[ADLD-22] a select step that repeats with the marker still on Allow waits one look and then falls back, with no enter (exceptional)', async () => {
    const held = bed();
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toStrictEqual({ kind: 'still-blocked' });
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    expect(keysOf(held.rig.core)).toStrictEqual([[SAMPLE_SLOT, ['2']]]);
    expect(answersOf(held)).toBe(1);
  });

  it('[ADLD-23] the grace applies before the select step only: the confirm step needs no new grace (valid)', async () => {
    const held = bed({ graceMs: 30 * SECOND_MS });
    expect(await look(held)).toMatchObject({ kind: 'waiting-person' });
    await held.rig.clock.advance(30 * SECOND_MS);
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    held.rig.core.setScreen(SAMPLE_SLOT, DENY_MARKED_SCREEN);
    await held.rig.clock.advance(TICK_MS);
    expect(await look(held)).toMatchObject({ kind: 'denied' });
    expect(keysOf(held.rig.core)).toStrictEqual([
      [SAMPLE_SLOT, ['2']],
      [SAMPLE_SLOT, ['enter']],
    ]);
  });
});
