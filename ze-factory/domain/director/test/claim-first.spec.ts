import { describe, expect, it } from '@rstest/core';
import { err, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_START, HOME_FILES, LEASE_MS, StateError } from '@better-effect/zf-model';
import type { DirectorState, SlotRecord, StartConfig } from '@better-effect/zf-model';
import { slotReady } from '@better-effect/zf-claims';
import { patchSlot } from '@better-effect/zf-state';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import {
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import { claimSoon } from '../src/loop-work.ts';
import type { Steps } from '../src/steps.ts';
import type { TestDeps } from './support/context.ts';
import { SECOND, build, drive } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';

const HOME = '/home/octo/.better-effect/agent-director';
const EMPTY = { claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined };
const COST = Object.freeze({ hold: 3000, slots: 3000, recover: 5000, line: 6000, stop: 4000 });

type ClaimInput = Parameters<Steps['claimForFreeSlots']>[0];

interface Walk extends ClaimInput {
  readonly mayClaim?: readonly string[];
}

interface Seen {
  readonly order: string[];
  readonly claims: Walk[];
  readonly ensured: Parameters<Steps['ensureSlots']>[0][];
  readonly recovered: Parameters<Steps['recoverAll']>[0][];
  readonly holds: unknown[];
}

function mayClaimOf(walk: Walk): readonly string[] {
  return walk.mayClaim ?? [];
}

function newSeen(): Seen {
  return { order: [], claims: [], ensured: [], recovered: [], holds: [] };
}

function stateWith(patch: Partial<DirectorState> = {}): DirectorState {
  return sampleState({
    slots: [
      sampleSlot({ phase: 'running', run: sampleRun() }),
      sampleSlot({ slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' }),
    ],
    ...patch,
  });
}

function world(
  seen: Seen,
  over: Partial<Steps> = {},
  start: StartConfig | 'none' = { ...DEFAULT_START, claimFirst: true },
  state: DirectorState = stateWith(),
): TestDeps {
  const cell: { parts?: TestDeps } = {};
  const slow = <A, E>(name: string, ms: number, value: () => Op<A, E>): Op<A, E> =>
    op<{ errors: E }>(name)(async (task) => {
      seen.order.push(name);
      await cell.parts?.clock.sleep(ms, { signal: task.signal });
      seen.order.push(`${name}-end`);
      return task.use(value());
    });
  const quiet = quietSteps();
  const config = sampleConfig();
  const parts = build(
    {
      holdAll: (input) => {
        seen.holds.push(input);
        return slow('hold', COST.hold, () => done(new Set(['mbp-worker-1'])));
      },
      ensureSlots: (input) => {
        seen.ensured.push(input);
        const ready = quiet.ensureSlots(input);
        return slow('slots', COST.slots, () => ready);
      },
      readTeamStop: () => slow('team-stop', COST.stop, () => done(undefined)),
      postStartLine: () => slow('start-line', COST.line, () => done(1)),
      recoverAll: (input) => {
        seen.recovered.push(input);
        return slow('recover', COST.recover, () => done([]));
      },
      claimForFreeSlots: (input) => {
        seen.claims.push(input);
        seen.order.push('claim');
        return done(EMPTY);
      },
      ...over,
    },
    state,
    undefined,
    { config: start === 'none' ? config : { ...config, start }, restart: true },
  );
  cell.parts = parts;
  return parts;
}

async function resumed(parts: TestDeps, patch: Record<string, unknown> = {}): Promise<void> {
  const data = {
    startId: stateWith().startId,
    at: SAMPLE_TIME - 4000,
    pausedUntil: {},
    queue: [],
    ...patch,
  };
  await run(parts.files.runs.write(HOME, HOME_FILES.resume, JSON.stringify(data)));
}

async function seconds(parts: TestDeps, count: number): Promise<void> {
  for (let at = 0; at < count * 4; at += 1) await parts.clock.advance(250);
}

function claimedAt(seen: Seen): number {
  const first = seen.claims[0];
  return first === undefined ? Number.POSITIVE_INFINITY : first.now - SAMPLE_TIME;
}

const START_MS = 16_000;
const TICK_WAIT_MS = 40_000;
const ON_READY: StartConfig = { ...DEFAULT_START, claimFirst: true, claimOnReady: true };

function notStarted(slot: string): SlotRecord {
  const plain = sampleSlot({ slot, agentId: `octo/mbp/${slot}` });
  return { ...plain, session: { ...plain.session, state: 'not-started' } };
}

function claimAttempt(given: {
  readonly start: StartConfig;
  readonly state: DirectorState;
  readonly ending?: boolean;
  readonly resuming?: boolean;
}): { readonly claim: () => void; readonly spawned: () => number } {
  const { start, state, ending = false, resuming = false } = given;
  const parts = world(newSeen(), {}, start, state);
  const memory = newMemory();
  Object.assign(memory, { ending, resuming });
  let spawned = 0;
  memory.spawn = () => {
    spawned += 1;
    return panic(new Error('spawned'));
  };
  const { plan, core, tracker, git, cell, steps, deps } = parts;
  const knowledge = sampleKnowledge();
  const context = { deps, plan, core, tracker, git, cell, steps, knowledge };
  return {
    claim: () => {
      claimSoon(context, memory);
    },
    spawned: () => spawned,
  };
}

function readyWorld(
  seen: Seen,
  start: StartConfig,
  given: {
    readonly state?: DirectorState;
    readonly claimMs?: number;
    readonly starts?: boolean;
    readonly onPrepare?: (at: number) => void;
  } = {},
): TestDeps {
  const cell: { parts?: TestDeps } = {};
  const slots = [sampleSlot({ phase: 'running', run: sampleRun() }), notStarted(SECOND)];
  const parts = world(
    { ...seen, claims: [] },
    {
      readTeamStop: () =>
        op('slow-tick')(async (task) => {
          await cell.parts?.clock.sleep(TICK_WAIT_MS, { signal: task.signal });
          return undefined;
        }),
      retryStart: ({ slot }) =>
        op<{ errors: StateError }>('session')(async (task) => {
          seen.order.push('session');
          await cell.parts?.clock.sleep(START_MS, { signal: task.signal });
          seen.order.push('session-end');
          if (given.starts === false || cell.parts === undefined) {
            return { start: 'not-started' as const, why: 'no answer' };
          }
          await task.use(
            patchSlot(cell.parts.cell, slot, (record) => ({
              ...record,
              session: { ...record.session, state: 'cleared' },
            })),
          );
          return { start: 'ready' as const };
        }),
      prepareOrder: () => {
        given.onPrepare?.(cell.parts?.clock.now() ?? 0);
        return done({ kind: 'stopped' as const, worktree: undefined });
      },
      claimForFreeSlots: (input) =>
        op('claim')(async (task) => {
          const free = cell.parts?.cell.get().slots.filter(slotReady) ?? [];
          const mayClaim = free
            .map((record) => record.slot)
            .filter((slot) => !input.exclude.includes(slot));
          seen.claims.push({ ...input, mayClaim });
          if (mayClaim.length > 0 && given.claimMs !== undefined) {
            await cell.parts?.clock.sleep(given.claimMs, { signal: task.signal });
          }
          return EMPTY;
        }),
    },
    start,
    given.state ?? stateWith({ slots }),
  );
  cell.parts = parts;
  return parts;
}

describe('claim first after a resume: unit tests generated from this BDD description: Given start.claimFirst and a resume restart, When the runner starts, Then the holds, the slots and the read of the held items run at the same time and the free slots claim as soon as the slots are open, beside the recovery of the runs (CLF-01); the start line and the read of the team stop never come before the first claim (CLF-02); the first claim may use an old board, the names are not checked again and the recovery gets only the slots that had a run (CLF-03); When the key is off, the start is no resume, a hold stands, the stop was a drain or the pause was longer than a lease, Then the start goes step by step as before (CLF-04); When a start line fails, Then a later tick posts it (CLF-05); When the slots cannot be written, Then nothing is claimed (CLF-06); and a replay of the measured step times gives a first claim in seconds and not after the sum of all steps (CLF-07); Given start.claimOnReady too, When the session of a free slot must start and a tick waits for a slow read, Then the session starts as soon as the slots are open and the slot claims at the moment its session is ready, with the old board, and with the key off it claims only at a tick after the slow read (CLF-08); a slot that gets ready while a claim runs claims right after that claim (CLF-09); a session that does not start, a stop and a hold claim nothing (CLF-10); and a run that enters the finish pool lets a ready slot claim at once (CLF-11); and a recovered slot that waited for the end of that claim goes on right after it (CLF-12)', () => {
  it('[CLF-01] the claim starts while the recovery still runs, and the holds and the slots start together (valid)', async () => {
    const seen = newSeen();
    const parts = world(seen);
    await resumed(parts);
    void drive(parts);
    await seconds(parts, 9);
    expect(seen.order.slice(0, 2).toSorted()).toStrictEqual(['hold', 'slots']);
    expect(seen.order.indexOf('claim')).toBeLessThan(seen.order.indexOf('recover-end'));
    expect(seen.order.indexOf('claim')).toBeGreaterThan(seen.order.indexOf('slots'));
    expect(
      parts.log.events.find((event) => event.event === 'resume-started')?.detail?.['claimFirst'],
    ).toBe(true);
  });

  it('[CLF-02] the start line comes after the first claim, and the setup reads no team stop (valid)', async () => {
    const seen = newSeen();
    const parts = world(seen);
    await resumed(parts);
    void drive(parts);
    await seconds(parts, 60);
    expect(seen.order.indexOf('start-line')).toBeGreaterThan(seen.order.indexOf('claim'));
    expect(seen.order.filter((name) => name === 'start-line')).toHaveLength(1);
    expect(seen.order.slice(0, seen.order.indexOf('claim'))).not.toContain('team-stop');
  });

  it('[CLF-03] only the first claim may use an old board; the names and the free slots are left alone (valid)', async () => {
    const seen = newSeen();
    const parts = world(seen);
    await resumed(parts);
    void drive(parts);
    await seconds(parts, 60);
    expect(seen.claims[0]?.first).toStrictEqual({ boardAgeMs: 900_000 });
    expect(seen.claims.slice(1).some((each) => each.first !== undefined)).toBe(false);
    expect(seen.ensured[0]?.resumed).toBe(true);
    expect([...(seen.recovered[0]?.only ?? [])]).toStrictEqual([sampleSlot().slot]);
    expect(seen.holds).toStrictEqual([{ keepMs: 900_000 }]);
  });

  it('[CLF-04] the old order stays with the key off, no resume file, a hold, a drain or a long pause (invalid)', async () => {
    const on: StartConfig = { ...DEFAULT_START, claimFirst: true };
    const hold = { at: '2026-12-18T09:00:00Z', by: 'sweep-log' as const };
    const cases = [
      { start: 'none' as const, state: stateWith(), file: {} },
      { start: DEFAULT_START, state: stateWith(), file: {} },
      { start: on, state: stateWith(), file: { startId: 'another start' } },
      { start: on, state: stateWith({ hold }), file: {} },
      { start: on, state: stateWith(), file: { stop: 'drain' } },
      { start: on, state: stateWith(), file: { at: SAMPLE_TIME - LEASE_MS - 1 } },
    ];
    for (const { start, state, file } of cases) {
      const seen = newSeen();
      const parts = world(seen, {}, start, state);
      await resumed(parts, file);
      void drive(parts);
      await seconds(parts, 30);
      expect(seen.order.slice(0, 2)).toStrictEqual(['hold', 'hold-end']);
      expect(seen.order.indexOf('recover')).toBeGreaterThan(seen.order.indexOf('start-line-end'));
      expect(seen.holds).toStrictEqual([undefined]);
      expect(seen.claims[0]?.first).toBeUndefined();
    }
  });

  it('[CLF-05] a start line that fails is posted by a later tick (exceptional)', async () => {
    const seen = newSeen();
    let tries = 0;
    const parts = world(seen, {
      postStartLine: () => {
        tries += 1;
        return tries > 1
          ? done(1)
          : async () =>
              Promise.resolve(
                err(new StateError({ message: 'no write', file: 'x', problems: ['x'] })),
              );
      },
    });
    await resumed(parts);
    const driven = drive(parts);
    expect(await driven.until(() => tries > 1, 60)).toBe(true);
    const names = parts.log.events.map((event) => event.event);
    expect(names).toContain('start-line-later');
    expect(names).toContain('start-line-posted-later');
  });

  it('[CLF-06] a state file that cannot be written ends the start with no claim (exceptional)', async () => {
    const seen = newSeen();
    const parts = world(seen, {
      ensureSlots: () => async () =>
        Promise.resolve(err(new StateError({ message: 'no write', file: 'x', problems: ['x'] }))),
    });
    await resumed(parts);
    const driven = drive(parts);
    await seconds(parts, 10);
    expect(driven.failure()).toBe('failure');
    expect(seen.claims).toStrictEqual([]);
  });

  it('[CLF-07] with the same step times the first claim starts after 3 s in the new order and after the sum of the steps in the old one (valid)', async () => {
    const ran: number[] = [];
    for (const claimFirst of [true, false]) {
      const seen = newSeen();
      const claim = sampleClaimed({ slot: SECOND });
      const parts = world(
        seen,
        {
          claimForFreeSlots: (input) => {
            seen.claims.push(input);
            return done({ ...EMPTY, claimed: seen.claims.length === 1 ? [claim] : [] });
          },
          prepareOrder: () => done({ kind: 'stopped' as const, worktree: undefined }),
        },
        { ...DEFAULT_START, claimFirst },
      );
      await resumed(parts);
      void drive(parts);
      await seconds(parts, 40);
      ran.push(claimedAt(seen));
    }
    const [quick = 0, slow = 0] = ran;
    expect(quick).toBeLessThanOrEqual(COST.slots + 1000);
    expect(slow).toBeGreaterThanOrEqual(
      COST.hold + COST.slots + COST.stop + COST.line + COST.recover,
    );
  });

  it('[CLF-08] with the measured times the ready slot claims at once, and with the key off only after the tick that waits (valid)', async () => {
    const found: number[] = [];
    for (const claimOnReady of [true, false]) {
      const seen = newSeen();
      const parts = readyWorld(seen, { ...ON_READY, claimOnReady });
      await resumed(parts);
      void drive(parts);
      await seconds(parts, 120);
      const useful = seen.claims.filter((each) => mayClaimOf(each).length > 0);
      found.push((useful[0]?.now ?? Number.POSITIVE_INFINITY) - SAMPLE_TIME);
      if (!claimOnReady) continue;
      expect(useful[0]?.first).toStrictEqual({ boardAgeMs: 900_000 });
      expect(useful.slice(1).some((each) => each.first !== undefined)).toBe(false);
      expect(seen.order.filter((name) => name === 'session')).toHaveLength(1);
      expect(seen.order.indexOf('session')).toBeLessThan(seen.order.indexOf('recover-end'));
    }
    const [quick = 0, slow = 0] = found;
    expect(quick).toBeLessThanOrEqual(COST.slots + START_MS + 1000);
    expect(slow).toBeGreaterThanOrEqual(TICK_WAIT_MS);
  });

  it('[CLF-09] a slot that gets ready while a claim runs claims right after that claim, and not at the next tick (valid)', async () => {
    const seen = newSeen();
    const third = notStarted('mbp-worker-3');
    const parts = readyWorld(seen, ON_READY, {
      state: stateWith({ slots: [...stateWith().slots, third] }),
      claimMs: 30_000,
    });
    await resumed(parts);
    void drive(parts);
    await seconds(parts, 45);
    const atSecond = (at: number): number => Math.floor((at - SAMPLE_TIME) / 1000);
    expect(seen.claims.map((each) => [atSecond(each.now), mayClaimOf(each)])).toStrictEqual([
      [3, [SECOND]],
      [33, [SECOND, third.slot]],
    ]);
  });

  it('[CLF-10] a session that does not start, a stop and a hold claim nothing (invalid, exceptional)', async () => {
    const failing = newSeen();
    const failed = readyWorld(failing, ON_READY, { starts: false });
    await resumed(failed);
    void drive(failed);
    await seconds(failed, 30);
    expect(failing.order).toContain('session-end');
    expect(failing.claims.flatMap(mayClaimOf)).toStrictEqual([]);
    for (const stop of ['hold', 'signal'] as const) {
      const seen = newSeen();
      const parts = readyWorld(seen, ON_READY);
      await resumed(parts);
      void drive(parts);
      await seconds(parts, 8);
      if (stop === 'signal') parts.signals.send('SIGINT');
      else {
        const hold = { at: '2026-12-18T09:00:00Z', by: 'sweep-log' as const };
        await run(parts.cell.update((state) => ({ ...state, hold })));
      }
      await seconds(parts, 20);
      expect(seen.order).toContain('session-end');
      expect(seen.claims.flatMap(mayClaimOf)).toStrictEqual([]);
    }
  });

  it('[CLF-12] a recovered claimed slot, which waits while a claim runs, goes on when that claim ends and not a tick later (valid)', async () => {
    const seen = newSeen();
    const prepared: number[] = [];
    const recovered = sampleSlot({
      slot: 'mbp-worker-3',
      agentId: 'octo/mbp/mbp-worker-3',
      phase: 'claimed',
      run: sampleRun({ issue: 77 }),
    });
    const parts = readyWorld(seen, ON_READY, {
      state: stateWith({ slots: [...stateWith().slots, recovered] }),
      claimMs: 30_000,
      onPrepare: (at) => prepared.push(at),
    });
    await resumed(parts);
    void drive(parts);
    await seconds(parts, 45);
    expect(prepared.map((at) => Math.floor((at - SAMPLE_TIME) / 1000))).toStrictEqual([33]);
  });

  it('[CLF-11] an open seat lets a ready slot claim at once, and with no ready slot, with the key off or while the loop ends it starts no claim (valid, invalid)', () => {
    const open = claimAttempt({ start: ON_READY, state: stateWith() });
    expect(open.claim).toThrow('spawned');
    expect(open.spawned()).toBe(1);
    const closed = [
      { start: { ...ON_READY, claimOnReady: false }, state: stateWith() },
      { start: ON_READY, state: stateWith({ slots: [notStarted(SECOND)] }) },
      { start: ON_READY, state: stateWith(), ending: true },
      { start: ON_READY, state: stateWith(), resuming: true },
    ];
    for (const given of closed) {
      const attempt = claimAttempt(given);
      attempt.claim();
      expect(attempt.spawned()).toBe(0);
    }
  });
});
