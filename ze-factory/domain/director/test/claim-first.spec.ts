import { describe, expect, it } from '@rstest/core';
import { err, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_START, HOME_FILES, LEASE_MS, StateError } from '@better-effect/zf-model';
import type { DirectorState, StartConfig } from '@better-effect/zf-model';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import {
  sampleConfig,
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import type { Steps } from '../src/steps.ts';
import type { TestDeps } from './support/context.ts';
import { SECOND, build, drive } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';

const HOME = '/home/octo/.better-effect/agent-director';
const EMPTY = { claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined };
const COST = Object.freeze({ hold: 3000, slots: 3000, recover: 5000, line: 6000, stop: 4000 });

type ClaimInput = Parameters<Steps['claimForFreeSlots']>[0];

interface Seen {
  readonly order: string[];
  readonly claims: ClaimInput[];
  readonly ensured: Parameters<Steps['ensureSlots']>[0][];
  readonly recovered: Parameters<Steps['recoverAll']>[0][];
  readonly holds: unknown[];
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

describe('claim first after a resume: unit tests generated from this BDD description: Given start.claimFirst and a resume restart, When the runner starts, Then the holds, the slots and the read of the held items run at the same time and the free slots claim as soon as the slots are open, beside the recovery of the runs (CLF-01); the start line and the read of the team stop never come before the first claim (CLF-02); the first claim may use an old board, the names are not checked again and the recovery gets only the slots that had a run (CLF-03); When the key is off, the start is no resume, a hold stands, the stop was a drain or the pause was longer than a lease, Then the start goes step by step as before (CLF-04); When a start line fails, Then a later tick posts it (CLF-05); When the slots cannot be written, Then nothing is claimed (CLF-06); and a replay of the measured step times gives a first claim in seconds and not after the sum of all steps (CLF-07)', () => {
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
});
