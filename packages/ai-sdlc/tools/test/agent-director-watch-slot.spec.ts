import { describe, expect, it } from '@rstest/core';
import { fakeClock, panic, run } from '@better-effect/kernel';
import type { FakeClock, Op, Result } from '@better-effect/kernel';
import type { Agent } from '../agent-director/src/ports.ts';
import { memoryOf } from '../agent-director/src/watch.ts';
import type { RunView } from '../agent-director/src/watch.ts';
import {
  readWatchFacts,
  resultStateOf,
  STOP_WAIT_MS,
  stopStuck,
  TAIL_LINES,
  watchSlot,
} from '../agent-director/src/watch-slot.ts';
import type { SlotView, WatchContext } from '../agent-director/src/watch-slot.ts';
import { limitsOf } from '../agent-director/src/limits.ts';
import { fakeGit, FAKE_SHA } from './support/agent-director/fake-git.ts';
import { fakeHerdr } from './support/agent-director/fake-herdr.ts';
import type { FakeHerdr } from './support/agent-director/fake-herdr.ts';
import { fakeLog } from './support/agent-director/fake-runtime.ts';
import type { FakeLog } from './support/agent-director/fake-runtime.ts';
import { SAMPLE_RUN, SAMPLE_RUN_DIR } from './support/agent-director/fixtures.ts';
import { memoryFolder } from './support/agent-director/run-folder-fake.ts';
import type { MemoryFolder } from './support/agent-director/run-folder-fake.ts';

const START = Date.UTC(2026, 11, 18, 10);
const MINUTE = 60_000;
const NAME = 'octo/mbp/mbp-worker-1';
const PANE = 'pane-1';
const WORKTREE = '/fake/main/.worktrees/red-12';
const RESULT = `${SAMPLE_RUN_DIR}/result.json`;
const LIMITS = limitsOf('').limits;
const AGENT: Agent = {
  name: NAME,
  paneId: PANE,
  kind: 'claude',
  status: 'working',
  sessionRef: undefined,
  completionSeq: undefined,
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
  readonly herdr: FakeHerdr;
  readonly files: MemoryFolder;
  readonly log: FakeLog;
  readonly context: WatchContext;
  readonly clock: FakeClock;
}

function build(agents: readonly Agent[] = [AGENT], keys?: (count: number) => void): Parts {
  const herdr = fakeHerdr({ agents });
  const files = memoryFolder();
  const log = fakeLog();
  let sent = 0;
  const wrapped = {
    ...herdr,
    sendKeys: (name: string, pressed: readonly string[]): ReturnType<FakeHerdr['sendKeys']> => {
      sent += 1;
      keys?.(sent);
      return herdr.sendKeys(name, pressed);
    },
  };
  const context: WatchContext = {
    herdr: wrapped,
    git: fakeGit(),
    files,
    limits: LIMITS,
    vendor: 'claude',
    log,
  };
  return { herdr, files, log, context, clock: fakeClock({ now: START, sleep: 'virtual' }) };
}

function slotOf(patch: Partial<SlotView> = {}): SlotView {
  return {
    agentName: NAME,
    paneId: PANE,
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
      tokensOut: 0,
      cost: 0,
      lastEventAt: 0,
      sessions: 1,
    },
  });
}

describe('watch-slot: unit tests generated from this BDD description: Given a slot with a running agent, a run folder and fake Herdr, git and files, When watchSlot runs one tick, Then a working slot keeps its token and activity time, a stuck slot gets two escapes and at most one ctrl+c and an event with the screen tail, a lost session or a silent Herdr is told apart, and a failed read of the run folder ends the run', () => {
  it('[ADSL-01] a working slot gets the summary token and a new activity time', async () => {
    const parts = build();
    parts.herdr.setScreen(NAME, 'visible', 'first screen');
    const memory = memoryOf(RUN, START);
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memory, START + 3 * MINUTE),
    );
    const token = parts.herdr.calls.find((call) => call.method === 'setToken');
    expect(token?.args).toStrictEqual([PANE, 'summary', '#12 red working 3m']);
    expect(outcome).toMatchObject({ kind: 'keep', lastActivityAt: START });
    parts.herdr.setScreen(NAME, 'visible', 'second screen');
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
      if (count === 2) parts.herdr.setStatus(NAME, 'idle');
    });
    const screen = Array.from({ length: 60 }, (_, at) => `line ${String(at + 1)}`).join('\n');
    parts.herdr.setScreen(NAME, 'recent-unwrapped', screen);
    const stopped = await driven(
      parts.clock,
      stopStuck(parts.context, slotOf(), 'hung-model', START + 12 * MINUTE),
    );
    const keys = parts.herdr.calls.filter((call) => call.method === 'sendKeys');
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
        tokensOut: 0,
        cost: 0,
        lastEventAt: 0,
        sessions: 1,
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
    const keys = parts.herdr.calls.filter((call) => call.method === 'sendKeys');
    expect(keys.map((call) => call.args)).toStrictEqual([
      [NAME, ['esc']],
      [NAME, ['esc']],
      [NAME, ['ctrl+c']],
    ]);
    expect(outcome).toStrictEqual({ kind: 'end', cause: 'hung-tool', stopped: false });
  });

  it('[ADSL-09] when the agent read fails the tick keeps the run, counts the miss and stops nothing', async () => {
    const parts = build();
    parts.herdr.failNext('agent', 'failed');
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(outcome.kind).toBe('keep');
    expect(outcome.kind === 'keep' ? outcome.memory.missedTicks : -1).toBe(1);
    expect(parts.herdr.calls.some((call) => call.method === 'sendKeys')).toBe(false);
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

  it('[ADSL-11] a failed setToken still keeps the run', async () => {
    const parts = build();
    parts.herdr.failNext('setToken', 'failed');
    const outcome = await driven(
      parts.clock,
      watchSlot(parts.context, slotOf(), memoryOf(RUN, START), START + MINUTE),
    );
    expect(outcome.kind).toBe('keep');
  });

  it('[ADSL-12] an agent that Herdr does not know ends the run as session-lost with an event', async () => {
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

  it('[ADSL-14] readWatchFacts gives the head, the newest change of the run folder and the screen', async () => {
    const parts = build();
    parts.herdr.setScreen(NAME, 'visible', 'on screen');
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
});
