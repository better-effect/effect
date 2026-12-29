import { run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { DirectorState, SlotRecord } from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import { TICK_MS } from '@better-effect/zf-model';
import {
  sampleConfig,
  sampleSlot,
  sampleState,
  SAMPLE_LIMITS_TEXT,
  SAMPLE_MAIN_CLONE,
  realTables,
} from '@better-effect/zf-testkit';
import type { DirectorEnd } from '../../src/loop-context.ts';
import { runDirector } from '../../src/loop.ts';
import type { Steps, WatchMemory, WatchOutcome } from '../../src/steps.ts';
import { testDeps } from './context.ts';
import type { TestDeps, TestOverrides } from './context.ts';
import { done, quietSteps } from './quiet-steps.ts';

const CONFIG = sampleConfig();
export const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: `- \`lease\`: A claim lease is 30 minutes.\n${SAMPLE_LIMITS_TEXT}`,
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});
export const SECOND = 'mbp-worker-2';
const TICKS = 40;
const FLUSHES = 6;

export interface Driven {
  readonly parts: TestDeps;
  readonly end: () => DirectorEnd | undefined;
  readonly failure: () => string | undefined;
  readonly settled: Promise<void>;
  readonly tick: () => Promise<void>;
  readonly until: (condition: () => boolean, limit?: number) => Promise<boolean>;
}

export function build(
  over: Partial<Steps>,
  state?: DirectorState,
  terminals?: TestOverrides['terminals'],
  plan?: TestOverrides['plan'],
): TestDeps {
  return testDeps({
    steps: { ...quietSteps(), ...over },
    texts: TEXTS,
    ...(state === undefined ? {} : { state }),
    ...(terminals === undefined ? {} : { terminals }),
    ...(plan === undefined ? {} : { plan }),
  });
}

export function drive(parts: TestDeps): Driven {
  let end: DirectorEnd | undefined;
  let failure: string | undefined;
  const finished = (async (): Promise<void> => {
    const result: Result<DirectorEnd, unknown> = await run(
      runDirector(parts.plan, parts.deps),
      {},
      { clock: parts.clock },
    );
    if (result.kind === 'ok') end = result.value;
    else failure = result.kind;
  })();
  const flush = async (): Promise<void> => {
    for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
  };
  const tick = async (): Promise<void> => {
    await flush();
    await parts.clock.advance(TICK_MS);
    await flush();
  };
  const until = async (condition: () => boolean, limit = TICKS): Promise<boolean> => {
    for (let count = 0; count < limit && !condition(); count += 1) await tick();
    return condition();
  };
  return { parts, end: () => end, failure: () => failure, settled: finished, tick, until };
}

export function twoSlots(patch: Partial<SlotRecord> = {}): DirectorState {
  return sampleState({
    slots: [
      sampleSlot(patch),
      sampleSlot({ ...patch, slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' }),
    ],
  });
}

export function claimOnce(...claims: readonly Claimed[]): Steps['claimForFreeSlots'] {
  let given = false;
  return () => {
    const claimed = given ? [] : claims;
    given = true;
    return done({ claimed, idle: [], resumed: [], boardFailure: undefined, fatal: undefined });
  };
}

export const WATCH_MEMORY: WatchMemory = Object.freeze({
  screen: undefined,
  screenChangedAt: 0,
  status: undefined,
  statusSince: 0,
  head: undefined,
  progressAt: 0,
  nudgedAt: undefined,
  providerSaid: undefined,
  missedTicks: 0,
  transcriptLines: undefined,
  providerSince: undefined,
  tickAt: undefined,
});

export function endsOnce(): Steps['watchSlot'] {
  let ended = false;
  return () => {
    const outcome: WatchOutcome = ended
      ? { kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 }
      : { kind: 'turn-ended', memory: WATCH_MEMORY };
    ended = true;
    return done(outcome);
  };
}
