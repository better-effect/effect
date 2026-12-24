import { describe, expect, it } from '@rstest/core';
import { fakeClock, panic, run } from '@better-effect/kernel';
import type { FakeClock, Op, Result } from '@better-effect/kernel';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { memoryOf } from '../src/watch.ts';
import type { RunView } from '../src/watch.ts';
import {
  readWatchFacts,
  resultStateOf,
  STOP_WAIT_MS,
  stopStuck,
  TAIL_LINES,
  watchSlot,
} from '../src/watch-slot.ts';
import type { SlotView, WatchContext, WatchOutcome } from '../src/watch-slot.ts';
import { limitsOf } from '@better-effect/zf-process-rules';
import { TRANSCRIPT_CAP } from '@better-effect/zf-sessions';
import { fakeGit, FAKE_SHA, fakeLog, SAMPLE_RUN, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeLog } from '@better-effect/zf-testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';

const START = Date.UTC(2026, 11, 18, 10);
const MINUTE = 60_000;
const NAME = 'octo/mbp/mbp-worker-1';
const ADDRESS = 't1';
const WORKTREE = '/fake/main/.worktrees/red-12';
const RESULT = `${SAMPLE_RUN_DIR}/result.json`;
const LIMITS = limitsOf('').limits;
const AGENT: Agent = {
  name: NAME,
  address: ADDRESS,
  kind: 'claude',
  status: 'working',
  turn: 0,
};

const RUN: RunView = {
  runId: SAMPLE_RUN,
  issue: 12,
  state: 'red',
  startedAt: START,
  promptSentAt: START,
  nudges: 0,
  lastActivityAt: undefined,
};

interface Parts {
  readonly core: FakeSessionHost;
  readonly files: MemoryFolder;
  readonly log: FakeLog;
  readonly context: WatchContext;
  readonly clock: FakeClock;
}

function build(agents: readonly Agent[] = [AGENT], keys?: (count: number) => void): Parts {
  const core = fakeSessionHost({ agents });
  const files = memoryFolder();
  const log = fakeLog();
  let sent = 0;
  const wrapped = {
    ...core,
    keys: (name: string, pressed: readonly string[]): ReturnType<FakeSessionHost['keys']> => {
      sent += 1;
      keys?.(sent);
      return core.keys(name, pressed);
    },
  };
  const context: WatchContext = {
    core: wrapped,
    git: fakeGit(),
    files,
    limits: LIMITS,
    vendor: 'claude',
    log,
  };
  return { core, files, log, context, clock: fakeClock({ now: START, sleep: 'virtual' }) };
}

function slotOf(patch: Partial<SlotView> = {}): SlotView {
  return {
    agentName: NAME,
    run: RUN,
    worktree: WORKTREE,
    runDir: SAMPLE_RUN_DIR,
    telemetry: 'no-data',
    ...patch,
  };
}

async function driven<A>(clock: FakeClock, operation: Op<A, unknown>): Promise<A> {
  const box: { result: Result<A, unknown> | undefined } = { result: undefined };
  const finished = (async (): Promise<void> => {
    box.result = await run(operation, {}, { clock });
  })();
  for (let count = 0; count < 8; count += 1) {
    await clock.advance(0);
    await clock.advance(STOP_WAIT_MS);
  }
  await finished;
  return box.result?.kind === 'ok'
    ? box.result.value
    : panic(new Error(`op ended as ${box.result?.kind ?? 'nothing'}`));
}

function hungTool(): SlotView {
  return slotOf({
    telemetry: {
      state: 'tool',
      verdict: 'hung-tool',
      tokensIn: 0,
      tokensCached: 0,
      tokensOut: 0,
      cost: 0,
      unpriced: [],
      lastEventAt: 0,
      sessions: 1,
      pricesChecked: undefined,
    },
  });
}

describe('watch-slot: unit tests generated from this BDD description: Given a slot with a running agent, a run folder and fake herdr-core, git and files, When watchSlot runs one tick, Then a working slot keeps its token and activity time, a stuck slot gets two escapes and at most one ctrl+c and an event with the screen tail, a lost session or a silent herdr-core is told apart, and a failed read of the run folder ends the run', () => {
  it('[ADSL-01] a working slot gets the summary token and a new activity time', async () => {
    const parts = build();
    parts.core.setScreen(NAME, 'first screen');
    const memory = memoryOf(RUN, START);
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memory, START + 3 * MINUTE),
    );
    const label = parts.core.calls.find((call) => call.method === 'label');
    expect(label?.args).toStrictEqual([NAME, { 'ad-summary': '#12 red working 3m' }]);
    expect(outcome).toMatchObject({ kind: 'keep', lastActivityAt: START });
    parts.core.setScreen(NAME, 'second screen');
    const next = outcome.kind === 'keep' ? outcome.memory : memory;
    const again = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), next, START + 4 * MINUTE),
    );
    expect(again).toMatchObject({ kind: 'keep', lastActivityAt: START + 4 * MINUTE });
  });

  it('[ADSL-02] an idle slot with the result file of this run is the end of the turn', async () => {
    const parts = build([{ ...AGENT, status: 'idle' }]);
    parts.files.texts.set(RESULT, JSON.stringify({ runId: SAMPLE_RUN, outcome: 'completed' }));
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(outcome.kind).toBe('turn-ended');
  });

  it('[ADSL-03] a needs-input result is the end of the turn too', async () => {
    const parts = build([{ ...AGENT, status: 'done' }]);
    parts.files.texts.set(RESULT, JSON.stringify({ runId: SAMPLE_RUN, outcome: 'needs-input' }));
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(outcome.kind).toBe('turn-ended');
  });

  it('[ADSL-04] resultStateOf tells none, this run and another run', () => {
    expect(resultStateOf(undefined, 'a@1')).toBe('none');
    expect(resultStateOf('{"runId":"a@1"}', 'a@1')).toBe('this-run');
    expect(resultStateOf('{"runId":"b"}', 'a@1')).toBe('other-run');
  });

  it('[ADSL-05] a stuck run gets esc, 10 seconds, esc, 10 seconds, and then no ctrl+c', async () => {
    const parts = build([AGENT], (count) => {
      if (count === 2) parts.core.setStatus(NAME, 'idle');
    });
    const screen = Array.from({ length: 60 }, (_, at) => `line ${String(at + 1)}`).join('\n');
    parts.core.setScreen(NAME, screen);
    const stopped = await driven(
      parts.clock,
      stopStuck(parts.context, slotOf(), 'hung-model', START + 12 * MINUTE),
    );
    const keys = parts.core.calls.filter((call) => call.method === 'keys');
    expect(keys.map((call) => call.args)).toStrictEqual([
      [NAME, ['esc']],
      [NAME, ['esc']],
    ]);
    expect(stopped).toBe(true);
    const event = parts.log.events.find((entry) => entry.event === 'stuck-stopped');
    expect(event?.detail?.['cause']).toBe('hung-model');
    expect(event?.detail?.['ageMinutes']).toBe(12);
    const tail = event?.detail?.['tail'];
    const shown = typeof tail === 'string' ? tail : '';
    expect(shown.split('\n')).toHaveLength(TAIL_LINES);
    expect(shown).toContain('line 60');
  });

  it('[ADSL-06] resultStateOf with a broken or non-object text is unreadable', () => {
    expect(resultStateOf('{', 'a@1')).toBe('unreadable');
    expect(resultStateOf('[]', 'a@1')).toBe('unreadable');
    expect(resultStateOf('{"runId":5}', 'a@1')).toBe('unreadable');
  });

  it('[ADSL-07] a provider wait twice gives one event', async () => {
    const parts = build();
    const slot = slotOf({
      telemetry: {
        state: 'model',
        verdict: 'provider-errors',
        tokensIn: 0,
        tokensCached: 0,
        tokensOut: 0,
        cost: 0,
        unpriced: [],
        lastEventAt: 0,
        sessions: 1,
        pricesChecked: undefined,
      },
    });
    const first = await driven(
      parts.clock,
      watchSlot(parts.context, slot, memoryOf(RUN, START), START + MINUTE),
    );
    const memory = first.kind === 'keep' ? first.memory : memoryOf(RUN, START);
    await driven(parts.clock, watchSlot(parts.context, slot, memory, START + 2 * MINUTE));
    const events = parts.log.events.filter((entry) => entry.event === 'provider-wait');
    expect(events).toHaveLength(1);
    expect(events[0]?.detail).toMatchObject({ vendor: 'claude', verdict: 'provider-errors' });
  });

  it('[ADSL-08] a status that stays working gets esc, esc and ctrl+c once, and the run still ends', async () => {
    const parts = build();
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, hungTool(), memoryOf(RUN, START), START + 25 * MINUTE),
    );
    const keys = parts.core.calls.filter((call) => call.method === 'keys');
    expect(keys.map((call) => call.args)).toStrictEqual([
      [NAME, ['esc']],
      [NAME, ['esc']],
      [NAME, ['ctrl+c']],
    ]);
    expect(outcome).toStrictEqual({ kind: 'end', cause: 'hung-tool', stopped: false });
  });

  it('[ADSL-09] when the agent read fails the tick keeps the run, counts the miss and stops nothing', async () => {
    const parts = build();
    parts.core.failNext('agent', 'failed');
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(outcome.kind).toBe('keep');
    expect(outcome.kind === 'keep' ? outcome.memory.missedTicks : -1).toBe(1);
    expect(parts.core.calls.some((call) => call.method === 'keys')).toBe(false);
  });

  it('[ADSL-10] a failed read of the run folder ends the run as run-folder-unreadable', async () => {
    const parts = build();
    parts.files.failNext('newestChange');
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(outcome).toStrictEqual({ kind: 'end', cause: 'run-folder-unreadable', stopped: false });
  });

  it('[ADSL-11] a failed label still keeps the run', async () => {
    const parts = build();
    parts.core.failNext('label', 'failed');
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(outcome.kind).toBe('keep');
  });

  it('[ADSL-12] an agent that herdr-core does not know ends the run as session-lost with an event', async () => {
    const parts = build([]);
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(outcome).toStrictEqual({ kind: 'end', cause: 'session-lost', stopped: false });
    expect(parts.log.events.some((entry) => entry.event === 'session-lost')).toBe(true);
  });

  it('[ADSL-13] an idle slot with no result is nudged after 60 seconds and a blocked slot is returned as blocked', async () => {
    const idle = build([{ ...AGENT, status: 'idle' }]);
    const first = await driven(
      idle.clock,
      watchSlot(idle.context, slotOf(), memoryOf(RUN, START), START + 15_000),
    );
    const memory = first.kind === 'keep' ? first.memory : memoryOf(RUN, START);
    const second = await driven(
      idle.clock,
      watchSlot(idle.context, slotOf(), memory, START + 75_000),
    );
    expect(second).toMatchObject({ kind: 'nudge', count: 1 });
    const blocked = build([{ ...AGENT, status: 'blocked' }]);
    const dialog = await driven(
      blocked.clock,
      watchSlot(blocked.context, slotOf(), memoryOf(RUN, START), START + 15_000),
    );
    expect(dialog.kind).toBe('blocked');
  });

  it('[ADSL-40] the watch reads result.json through readSafe: a file of this run is this-run, an oversize file is unreadable and nothing reads it as plain text (valid, invalid)', async () => {
    const parts = build();
    parts.files.texts.set(RESULT, JSON.stringify({ runId: RUN.runId }));
    const valid = await driven(parts.clock, readWatchFacts(parts.context, slotOf(), START));
    expect(valid.result).toBe('this-run');
    parts.files.texts.set(RESULT, JSON.stringify({ runId: RUN.runId, pad: 'x'.repeat(1_048_577) }));
    const big = await driven(parts.clock, readWatchFacts(parts.context, slotOf(), START));
    expect(big.result).toBe('unreadable');
    expect(parts.files.calls.filter((call) => call === `readText ${RESULT}`)).toStrictEqual([]);
    expect(parts.files.calls.filter((call) => call === `readSafe ${RESULT}`)).toHaveLength(2);
  });

  it('[ADSL-41] [regression] an unreadable result file comes with a stamp of its size and its time of change, the stamp changes while the file grows, and a readable result has no stamp (valid, boundary)', async () => {
    const parts = build();
    parts.files.texts.set(RESULT, '{"runId":');
    parts.files.times.set(RESULT, 5);
    const half = await driven(parts.clock, readWatchFacts(parts.context, slotOf(), START));
    expect([half.result, half.resultStamp]).toStrictEqual(['unreadable', '9:5']);
    parts.files.texts.set(RESULT, '{"runId": "x", ');
    parts.files.times.set(RESULT, 6);
    const more = await driven(parts.clock, readWatchFacts(parts.context, slotOf(), START));
    expect(more.resultStamp).toBe('15:6');
    parts.files.texts.set(RESULT, JSON.stringify({ runId: RUN.runId }));
    const whole = await driven(parts.clock, readWatchFacts(parts.context, slotOf(), START));
    expect([whole.result, whole.resultStamp]).toStrictEqual(['this-run', undefined]);
  });

  it('[ADSL-14] readWatchFacts gives the head, the newest change of the run folder and the screen', async () => {
    const parts = build();
    parts.core.setScreen(NAME, 'on screen');
    parts.files.texts.set(`${SAMPLE_RUN_DIR}/logs/prepare-1.log`, 'x');
    parts.files.times.set(`${SAMPLE_RUN_DIR}/logs/prepare-1.log`, 7);
    const facts = await driven(parts.clock, readWatchFacts(parts.context, slotOf(), START));
    expect(facts).toMatchObject({
      now: START,
      screen: 'on screen',
      head: FAKE_SHA,
      runFolderChangedAt: 7,
      result: 'none',
      agent: { kind: 'agent', status: 'working' },
    });
    const noTree = await driven(
      parts.clock,
      readWatchFacts(parts.context, slotOf({ worktree: undefined }), START),
    );
    expect(noTree.head).toBeUndefined();
  });
  it('[ADSL-15] each tick appends only the lines that are new since the last screen to the transcript file, with one read per tick (valid)', async () => {
    const parts = build();
    const file = `${SAMPLE_RUN_DIR}/transcript.txt`;
    const lines = (from: number, to: number): string[] =>
      Array.from({ length: to - from + 1 }, (_, index) => `row ${String(from + index)}`);
    parts.core.setScreen(NAME, lines(1, 40).join('\n'));
    const first = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(parts.files.texts.get(file)).toBe(`${lines(1, 40).join('\n')}\n`);
    parts.core.setScreen(NAME, lines(4, 43).join('\n'));
    const memory = first.kind === 'keep' ? first.memory : memoryOf(RUN, START);
    const second = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memory, START + 2 * MINUTE),
    );
    expect(parts.files.texts.get(file)).toBe(`${lines(1, 43).join('\n')}\n`);
    const again = second.kind === 'keep' ? second.memory : memory;
    await driven(parts.clock, watchSlot(parts.context, slotOf(), again, START + 3 * MINUTE));
    expect(parts.files.texts.get(file)).toBe(`${lines(1, 43).join('\n')}\n`);
    expect(parts.core.calls.filter((call) => call.method === 'read')).toHaveLength(3);
  });

  it('[ADSL-16] a director that starts again has no screen in memory and does not repeat the lines that the file already holds (valid)', async () => {
    const parts = build();
    const file = `${SAMPLE_RUN_DIR}/transcript.txt`;
    parts.files.texts.set(file, 'a\nb\nc\n');
    parts.core.setScreen(NAME, 'b\nc\nd');
    await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(parts.files.texts.get(file)).toBe('a\nb\nc\nd\n');
  });

  it('[ADSL-17] a screen that cannot be read adds nothing and a refused append still keeps the run (invalid)', async () => {
    const parts = build();
    const file = `${SAMPLE_RUN_DIR}/transcript.txt`;
    parts.core.failNext('read', 'no-answer');
    const quiet = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(quiet.kind).toBe('keep');
    expect(parts.files.texts.has(file)).toBe(false);
    parts.core.setScreen(NAME, 'one line');
    parts.files.failNext('appendText');
    const refused = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(refused.kind).toBe('keep');
    expect(parts.files.texts.has(file)).toBe(false);
  });

  it('[ADSL-18] an empty screen adds nothing to the transcript (exceptional)', async () => {
    const parts = build();
    parts.core.setScreen(NAME, '\n\n');
    await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(parts.files.texts.has(`${SAMPLE_RUN_DIR}/transcript.txt`)).toBe(false);
  });

  it('[ADSL-19] a model that only prints new screen lines for longer than the active-run limit ends as active-run, because the transcript the director writes is not progress (invalid)', async () => {
    const parts = build();
    const file = `${SAMPLE_RUN_DIR}/transcript.txt`;
    let memory = memoryOf(RUN, START);
    let outcome: WatchOutcome = { kind: 'keep', memory, lastActivityAt: START };
    for (
      let at = START + MINUTE, count = 1;
      at <= START + LIMITS.activeRun + 10 * MINUTE;
      at += 5 * MINUTE, count += 1
    ) {
      parts.core.setScreen(NAME, `printed line ${String(count)}`);
      outcome = await driven(parts.clock, watchSlot(parts.context, slotOf(), memory, at));
      parts.files.times.set(file, at);
      if (outcome.kind !== 'keep') break;
      memory = { ...outcome.memory, tickAt: at + 5 * MINUTE - 15_000 };
    }
    expect(outcome).toStrictEqual({ kind: 'end', cause: 'active-run', stopped: false });
  });

  it('[ADSL-20] a change of another file in the run folder is still progress, so the same long run is kept (valid)', async () => {
    const parts = build();
    const note = `${SAMPLE_RUN_DIR}/inputs/notes.md`;
    let memory = memoryOf(RUN, START);
    let last: WatchOutcome = { kind: 'keep', memory, lastActivityAt: START };
    for (
      let at = START + MINUTE, count = 1;
      at <= START + LIMITS.activeRun + 10 * MINUTE;
      at += 5 * MINUTE, count += 1
    ) {
      parts.core.setScreen(NAME, `printed line ${String(count)}`);
      last = await driven(parts.clock, watchSlot(parts.context, slotOf(), memory, at));
      parts.files.texts.set(note, String(count));
      parts.files.times.set(note, at);
      if (last.kind !== 'keep') break;
      memory = last.memory;
    }
    expect(last.kind).toBe('keep');
  });

  it('[ADSL-21] the facts of a tick ask for the newest change with the director files left out (exceptional)', async () => {
    const parts = build();
    await driven(parts.clock, readWatchFacts(parts.context, slotOf(), START + MINUTE));
    expect(parts.files.calls).toContain(`newestChange ${SAMPLE_RUN_DIR}`);
    expect(parts.files.ignored).toStrictEqual([['transcript.txt', 'start-screen.txt']]);
  });

  it('[ADSL-22] a transcript file that reaches the cap takes only the lines that fit, then no more lines, and the screen still keeps the run (valid, exceptional)', async () => {
    const parts = build();
    const file = `${SAMPLE_RUN_DIR}/transcript.txt`;
    const seeded = Array.from({ length: TRANSCRIPT_CAP - 3 }, (_, index) => `old ${String(index)}`);
    parts.files.texts.set(file, `${seeded.join('\n')}\n`);
    parts.core.setScreen(NAME, 'new 1\nnew 2\nnew 3\nnew 4\nnew 5');
    const first = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    const lines = (parts.files.texts.get(file) ?? '').trimEnd().split('\n');
    expect(lines).toHaveLength(TRANSCRIPT_CAP);
    expect(lines.slice(-3)).toStrictEqual(['new 1', 'new 2', 'new 3']);
    parts.core.setScreen(NAME, 'new 4\nnew 5\nnew 6');
    const memory = first.kind === 'keep' ? first.memory : memoryOf(RUN, START);
    const second = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memory, START + 2 * MINUTE),
    );
    expect(second.kind).toBe('keep');
    expect((parts.files.texts.get(file) ?? '').trimEnd().split('\n')).toHaveLength(TRANSCRIPT_CAP);
  });

  it('[ADSL-23] a director that starts again counts the lines that the file holds, so a full file stays full (invalid)', async () => {
    const parts = build();
    const file = `${SAMPLE_RUN_DIR}/transcript.txt`;
    const full = Array.from({ length: TRANSCRIPT_CAP }, (_, index) => `old ${String(index)}`);
    parts.files.texts.set(file, `${full.join('\n')}\n`);
    parts.core.setScreen(NAME, 'brand new line');
    await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(parts.files.texts.get(file)).toBe(`${full.join('\n')}\n`);
    expect(parts.files.calls.filter((call) => call.startsWith('appendText'))).toHaveLength(0);
  });
  it('[ADSL-24] a provider verdict held for the provider-wait limit stops the harness by its exit keys and ends the run with the cause provider-wait (valid)', async () => {
    const parts = build();
    const slot = slotOf({
      telemetry: {
        state: 'model',
        verdict: 'usage-limit',
        tokensIn: 0,
        tokensCached: 0,
        tokensOut: 0,
        cost: 0,
        unpriced: [],
        lastEventAt: 0,
        sessions: 1,
        pricesChecked: undefined,
      },
    });
    const now = START + 120 * MINUTE;
    const memory = {
      ...memoryOf(RUN, START),
      providerSaid: 'usage-limit',
      providerSince: START,
      tickAt: now - 15_000,
    };
    const outcome = await driven(parts.clock, watchSlot(parts.context, slot, memory, now));
    expect(outcome).toStrictEqual({ kind: 'end', cause: 'provider-wait', stopped: false });
    const keys = parts.core.calls.filter((call) => call.method === 'keys');
    expect(keys.map((call) => call.args)).toStrictEqual([
      [NAME, ['esc']],
      [NAME, ['esc']],
      [NAME, ['ctrl+c']],
    ]);
    const stopped = parts.log.events.filter((entry) => entry.event === 'stuck-stopped');
    expect(stopped).toHaveLength(1);
    expect(stopped[0]?.detail).toMatchObject({ cause: 'provider-wait' });
  });

  it('[ADSL-25] a clock jump between two ticks writes one watch-clock-jump event and the next tick writes none (exceptional)', async () => {
    const parts = build();
    const first = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + 15_000),
    );
    const memory = first.kind === 'keep' ? first.memory : memoryOf(RUN, START);
    const later = START + 3 * 60 * MINUTE;
    const second = await driven(parts.clock, watchSlot(parts.context, slotOf(), memory, later));
    expect(second.kind).toBe('keep');
    const afterJump = second.kind === 'keep' ? second.memory : memoryOf(RUN, START);
    await driven(parts.clock, watchSlot(parts.context, slotOf(), afterJump, later + 15_000));
    const events = parts.log.events.filter((entry) => entry.event === 'watch-clock-jump');
    expect(events).toHaveLength(1);
    expect(events[0]?.detail).toMatchObject({ shiftMs: 3 * 60 * MINUTE - 30_000 });
  });

  it('[ADSL-26] readWatchFacts carries the monotonic reading when the context has one, and none when it has not (valid)', async () => {
    const parts = build();
    const without = await driven(parts.clock, readWatchFacts(parts.context, slotOf(), START));
    expect(without.mono).toBeUndefined();
    const withMono = await driven(
      parts.clock,
      readWatchFacts({ ...parts.context, mono: () => 4242 }, slotOf(), START),
    );
    expect(withMono.mono).toBe(4242);
  });
});
