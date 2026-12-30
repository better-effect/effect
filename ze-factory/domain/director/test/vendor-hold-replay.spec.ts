import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { probeAllowance, slotHeld } from '@better-effect/zf-claims';
import { DEFAULT_TUNING, TICK_MS } from '@better-effect/zf-model';
import type { AgentStatus, DirectorState, StateError } from '@better-effect/zf-model';
import { limitsOf } from '@better-effect/zf-process-rules';
import { holdsOf, patchSlot } from '@better-effect/zf-state';
import {
  SAMPLE_TIME,
  sampleConfig,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FinishRequest, Steps, WatchOutcome } from '../src/steps.ts';
import { memoryOf, observe, runViewOf } from '../src/watch.ts';
import type { ResultState } from '../src/watch.ts';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const MINUTE = 60_000;
const VENDOR = 'Anthropic';
const DEAD = 'w144';
const FREE = 120;
const LIMITS = limitsOf('').limits;

interface Seen {
  readonly status: AgentStatus;
  readonly result: ResultState;
}
type Screens = Map<string, Seen>;

const WORKING: Seen = Object.freeze({ status: 'working', result: 'none' });
const ERROR: Seen = Object.freeze({ status: 'error', result: 'none' });
const TURN_OVER: Seen = Object.freeze({ status: 'idle', result: 'this-run' });

function running(slot: string) {
  const at = new Date(SAMPLE_TIME).toISOString();
  return sampleSlot({
    slot,
    agentId: `octo/mbp/${slot}`,
    vendor: VENDOR,
    phase: 'running',
    run: sampleRun({
      runId: `octo/mbp/${slot}@20261218T100000Z`,
      promptSentAt: at,
      lastActivityAt: at,
    }),
  });
}

function world(working: readonly string[]): DirectorState {
  const free = Array.from({ length: FREE }, (_, index) => {
    const slot = `free-${String(index)}`;
    return sampleSlot({ slot, agentId: `octo/mbp/${slot}`, vendor: VENDOR });
  });
  return sampleState({ slots: [...working.map(running), ...free] });
}

interface Replay {
  readonly driven: Driven;
  readonly claimable: () => number;
  readonly ends: FinishRequest[];
  readonly holds: () => readonly string[];
  readonly events: (name: string) => number;
}

function replay(state: DirectorState, screens: Screens, vendorAgentErrorSlots = 3): Replay {
  const ends: FinishRequest[] = [];
  const watchSlot: Steps['watchSlot'] = (input) => {
    const run = parts.cell.get().slots.find((each) => each.slot === input.slot)?.run;
    if (run === undefined || run === null) {
      return done<WatchOutcome>({ kind: 'end', cause: 'session-lost', stopped: false });
    }
    const view = runViewOf(run);
    const { status, result } = screens.get(input.slot) ?? WORKING;
    const { decision, memory } = observe(
      view,
      {
        now: input.now,
        agent: { kind: 'agent', status },
        screen: status,
        result,
        telemetry: 'no-data',
        head: undefined,
        runFolderChangedAt: undefined,
      },
      LIMITS,
      input.memory ?? memoryOf(view, input.now),
    );
    if (decision.kind === 'stuck') {
      return done<WatchOutcome>({ kind: 'end', cause: decision.cause, stopped: true });
    }
    return done<WatchOutcome>(
      decision.kind === 'turn-ended'
        ? { kind: 'turn-ended', memory }
        : { kind: 'keep', memory, lastActivityAt: memory.screenChangedAt },
    );
  };
  const finishRun: Steps['finishRun'] = (request) =>
    op<{ errors: StateError }>('replay-finish')(async (ctx) => {
      ends.push(request);
      await ctx.use(
        patchSlot(parts.cell, request.slot, (slot) => ({ ...slot, phase: 'free', run: null })),
      );
      return { kind: 'no-run' as const };
    });
  const parts = build({ watchSlot, finishRun }, state, undefined, {
    config: {
      ...sampleConfig(),
      breakers: { ...DEFAULT_TUNING.breakers, vendorAgentErrorSlots },
    },
  });
  return {
    driven: drive(parts),
    ends,
    claimable: () => {
      const now = parts.cell.get();
      const allowed = probeAllowance(now);
      return now.slots.filter((slot) => slot.run === null && !slotHeld(now, slot) && allowed(slot))
        .length;
    },
    holds: () => holdsOf(parts.cell.get()).map((record) => `${record.scope} ${record.evidence}`),
    events: (name) => parts.log.events.filter((event) => event.event === name).length,
  };
}

async function ticks(replayed: Replay, count: number): Promise<void> {
  await replayed.driven.until(() => false, count);
}

async function stopped({ driven }: Replay): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

describe('vendor hold replay: unit tests generated from this BDD description: Given one Claude session that lost its connection and 120 free slots of the same vendor, When the runner watches it, restarts with its run and waits past the limit, Then no vendor hold starts, the free slots may claim and the run ends once with the cause agent-error, and three distinct dead sessions hold the vendor until one good turn elsewhere', () => {
  it('[ADVR-01] one dead session holds nothing, and every free slot of the vendor may claim (valid)', async () => {
    const live = replay(world([DEAD]), new Map([[DEAD, ERROR]]));
    await ticks(live, 8);
    expect(live.holds()).toStrictEqual([]);
    expect(live.claimable()).toBe(FREE);
    expect(live.events('hold-start')).toBe(0);
    const [dead] = live.driven.parts.cell.get().slots;
    expect(dead?.run?.lastWorkingAt).not.toBeNull();
    await stopped(live);
  });

  it('[ADVR-02] a restart that recovers the dead run starts no hold and keeps the time of the error (valid)', async () => {
    const screens: Screens = new Map([[DEAD, ERROR]]);
    const first = replay(world([DEAD]), screens);
    await ticks(first, 8);
    const saved = first.driven.parts.cell.get();
    await stopped(first);
    const second = replay(saved, screens);
    await ticks(second, 8);
    expect(second.holds()).toStrictEqual([]);
    expect(second.claimable()).toBe(FREE);
    expect(second.driven.parts.cell.get().slots[0]?.run?.lastWorkingAt).toBe(
      saved.slots[0]?.run?.lastWorkingAt,
    );
    expect(second.ends).toHaveLength(0);
    await stopped(second);
  });

  it('[ADVR-03] a recovered run whose session died more than 120 minutes ago ends at the first look with the cause agent-error, and the old vendor hold is gone (exceptional)', async () => {
    const dead = running(DEAD);
    const old = new Date(SAMPLE_TIME - 158 * MINUTE).toISOString();
    const runId = `octo/mbp/${DEAD}@20261218T060000Z`;
    const run = sampleRun({ ...dead.run, runId, promptSentAt: old, lastActivityAt: old });
    const base = world([]);
    const live = replay(
      {
        ...base,
        slots: [{ ...dead, run }, ...base.slots],
        holds: [
          {
            scope: 'vendor:anthropic',
            cause: 'provider-limited',
            since: old,
            attempt: 1,
            nextProbeAt: old,
            probing: true,
            evidence: 'agent-error',
            escalatedAt: null,
          },
        ],
      },
      new Map([[DEAD, ERROR]]),
    );
    expect(await live.driven.until(() => live.ends.length > 0, 8)).toBe(true);
    expect(live.ends[0]).toMatchObject({ slot: DEAD, outcome: 'failed', cause: 'agent-error' });
    expect(live.holds()).toStrictEqual([]);
    expect(live.claimable()).toBe(FREE + 1);
    await stopped(live);
  });

  it('[ADVR-04] three distinct dead sessions hold the vendor, and one good turn of another slot lifts the hold at once (valid)', async () => {
    const screens: Screens = new Map([
      ['w1', ERROR],
      ['w2', ERROR],
    ]);
    const live = replay(world(['w1', 'w2', 'w3', 'w4']), screens);
    await ticks(live, 6);
    expect(live.holds()).toStrictEqual([]);
    screens.set('w3', ERROR);
    expect(await live.driven.until(() => live.holds().length > 0, 6)).toBe(true);
    expect(live.holds()).toStrictEqual(['vendor:anthropic agent-error on 3 slots in 10 minutes']);
    expect(live.claimable()).toBe(0);
    screens.set('w4', TURN_OVER);
    expect(await live.driven.until(() => live.holds().length === 0, 6)).toBe(true);
    expect(live.claimable()).toBeGreaterThanOrEqual(FREE);
    await ticks(live, 6);
    expect(live.events('hold-start')).toBe(1);
    await stopped(live);
  });

  it('[ADVR-05] a good turn between the errors, or errors further apart than the window, hold nothing (invalid)', async () => {
    const between: Screens = new Map([
      ['w1', ERROR],
      ['w2', ERROR],
    ]);
    const live = replay(world(['w1', 'w2', 'w3', 'w4']), between);
    await ticks(live, 4);
    between.set('w4', TURN_OVER);
    await ticks(live, 4);
    between.set('w3', ERROR);
    await ticks(live, 6);
    expect(live.holds()).toStrictEqual([]);
    await stopped(live);
    const apart: Screens = new Map([
      ['w1', ERROR],
      ['w2', ERROR],
    ]);
    const slow = replay(world(['w1', 'w2', 'w3']), apart);
    await ticks(slow, Math.ceil((11 * MINUTE) / TICK_MS));
    apart.set('w3', ERROR);
    await ticks(slow, 6);
    expect(slow.holds()).toStrictEqual([]);
    await stopped(slow);
  });

  it('[ADVR-06] with the key vendorAgentErrorSlots at 1 one dead session holds the vendor, as the earlier runner did (exceptional)', async () => {
    const live = replay(world([DEAD]), new Map([[DEAD, ERROR]]), 1);
    expect(await live.driven.until(() => live.holds().length > 0, 6)).toBe(true);
    expect(live.claimable()).toBe(0);
    await stopped(live);
  });
});
