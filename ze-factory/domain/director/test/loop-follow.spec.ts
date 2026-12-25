import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { TICK_MS } from '@better-effect/zf-model';
import type { DirectorState, FollowUp } from '@better-effect/zf-model';
import type { SendOutcome } from '@better-effect/zf-sessions';
import {
  fakeLog,
  realTables,
  sampleConfig,
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import { heldFollow, keepFollow } from '../src/loop-follow.ts';
import { runDirector } from '../src/loop.ts';
import type { Steps, WatchMemory, WatchOutcome } from '../src/steps.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { done, quietSteps } from './support/quiet-steps.ts';

const CONFIG = sampleConfig();
const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: '- `lease`: A claim lease is 30 minutes.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});
const FLUSHES = 6;
const SLOT = 'mbp-worker-1';
const INPUTS: FollowUp = { kind: 'inputs', runId: SAMPLE_RUN, round: 2, file: 'work-order-2.md' };
const WAITING: SendOutcome = { kind: 'waiting', why: 'ownership unknown' };
const STARTED: SendOutcome = { kind: 'started', beat: true };
const WATCH_MEMORY: WatchMemory = Object.freeze({
  screen: undefined,
  screenChangedAt: 0,
  status: undefined,
  statusSince: 0,
  head: undefined,
  progressAt: 0,
  nudgedAt: undefined,
  providerSaid: undefined,
  providerSince: undefined,
  tickAt: undefined,
  missedTicks: 0,
  transcriptLines: undefined,
});

function build(over: Partial<Steps>, state: DirectorState): TestDeps {
  return testDeps({ steps: { ...quietSteps(), ...over }, texts: TEXTS, state });
}

async function ticks(parts: TestDeps, rounds: number): Promise<void> {
  for (let at = 0; at < rounds; at += 1) {
    for (let flush = 0; flush < FLUSHES; flush += 1) await parts.clock.advance(0);
    await parts.clock.advance(TICK_MS);
  }
}

function endsOnce(): Steps['watchSlot'] {
  let ended = false;
  return () => {
    const outcome: WatchOutcome = ended
      ? { kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 }
      : { kind: 'turn-ended', memory: WATCH_MEMORY };
    ended = true;
    return done(outcome);
  };
}

function count(parts: TestDeps, name: string): number {
  return parts.steps.calls.filter((call) => call === name).length;
}

describe('held follow-up: unit tests generated from this BDD description: Given a follow-up of a run whose send waits, When the slot runs, Then the director keeps the follow-up of that run and logs follow-up-held once (ADFH-01), drops it when the send started or failed (ADFH-02), never hands a follow-up of another run to a slot (ADFH-03), and in the loop sends the held follow-up again at the next tick instead of watching the session, so a turn that never started is never watched into a run with no result, and watches again once the follow-up started (ADFH-04)', () => {
  it('[ADFH-01] a waiting send keeps the follow-up and logs follow-up-held once with the reason and no text (valid)', () => {
    const memory = newMemory();
    const log = fakeLog();
    keepFollow(log, memory, { slot: SLOT, followUp: INPUTS, outcome: WAITING });
    keepFollow(log, memory, { slot: SLOT, followUp: INPUTS, outcome: WAITING });
    expect(memory.follows.get(SLOT)).toBe(INPUTS);
    expect(log.events).toStrictEqual([
      {
        slot: SLOT,
        runId: SAMPLE_RUN,
        event: 'follow-up-held',
        detail: { kind: 'inputs', why: 'ownership unknown' },
      },
    ]);
  });

  it('[ADFH-02] a send that started, failed or met a dialog drops the held follow-up (valid, invalid)', () => {
    const outcomes: readonly SendOutcome[] = [
      STARTED,
      { kind: 'failed', cause: 'send-unverified' },
      { kind: 'blocked', dialog: { kind: 'still-blocked' } },
    ];
    for (const outcome of outcomes) {
      const memory = newMemory();
      keepFollow(fakeLog(), memory, { slot: SLOT, followUp: INPUTS, outcome: WAITING });
      keepFollow(fakeLog(), memory, { slot: SLOT, followUp: INPUTS, outcome });
      expect(memory.follows.has(SLOT)).toBe(false);
    }
  });

  it('[ADFH-03] a held follow-up of another run is dropped and not handed to the slot (exceptional)', () => {
    const memory = newMemory();
    memory.follows.set(SLOT, INPUTS);
    expect(heldFollow(memory, SLOT, SAMPLE_RUN)).toBe(INPUTS);
    expect(heldFollow(memory, SLOT, 'octo/other@20261224T000000Z')).toBeUndefined();
    expect(memory.follows.has(SLOT)).toBe(false);
    expect(heldFollow(memory, SLOT, undefined)).toBeUndefined();
  });

  it('[ADFH-04] a follow-up whose send waits is sent again at the next tick and the session is not watched until the follow-up started (valid)', async () => {
    const outcomes = [WAITING, WAITING, STARTED];
    const causes: (string | undefined)[] = [];
    const watchesAtSend: number[] = [];
    let finishes = 0;
    const parts: TestDeps = build(
      {
        watchSlot: endsOnce(),
        finishRun: (input) => {
          causes.push(input.cause);
          finishes += 1;
          return done(
            finishes === 1
              ? { kind: 'needs-input', requests: [], pickPosted: false }
              : { kind: 'wait', why: 'test' },
          );
        },
        answerRequests: () =>
          done({
            kind: 'follow-up',
            k: INPUTS.round,
            path: INPUTS.file,
            cause: { kind: 'inputs', asked: [], files: [], failed: [], scratch: undefined },
          }),
        sendFollowUp: () => {
          watchesAtSend.push(count(parts, 'watchSlot'));
          return done(outcomes.shift() ?? STARTED);
        },
      },
      sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun() })] }),
    );
    const finished = run(runDirector(parts.plan, parts.deps), {}, { clock: parts.clock });
    await ticks(parts, 12);
    expect(watchesAtSend).toStrictEqual([1, 1, 1]);
    expect(count(parts, 'watchSlot')).toBeGreaterThan(1);
    expect(causes).not.toContain('no-result');
    expect(parts.log.events.filter((entry) => entry.event === 'follow-up-held')).toHaveLength(1);
    parts.signals.send('SIGINT');
    await ticks(parts, 20);
    await finished;
  });
});
