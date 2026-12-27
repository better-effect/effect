import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { inFinishPool, serialLock } from '@better-effect/zf-model';
import type { FinishPoolConfig } from '@better-effect/zf-model';
import type { HeavyQueue, Queued } from '@better-effect/zf-heavy-queue';
import {
  sampleAnswer,
  sampleConfig,
  sampleFlags,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_SHA,
} from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import type { FinishDeps } from '../src/finish-types.ts';
import { finishingFrom } from '../src/finish-pool.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { poolPlanOf } from '../src/pool-plan.ts';
import type { Steps } from '../src/steps.ts';
import { sessionDepsOf } from '../src/wiring-deps.ts';
import { finishDepsOf } from '../src/wiring-finish.ts';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { testDeps, testHeavy } from './support/context.ts';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const GOOD = ['build-lint', 'affected', 'repository', 'no-stubs']
  .map((gate) => `${gate}  1.0s  ok`)
  .join('\n');
const AT = '2026-12-18T10:00:00.000Z';
const ON: FinishPoolConfig = Object.freeze({ holdSlot: false, poolSize: 1 });

interface Seen {
  readonly inGates: boolean[];
  entered: number;
}

function watchedQueue(look: () => boolean, seen: Seen): HeavyQueue {
  return {
    waitingSince: () => undefined,
    run: <A, E>(_request: unknown, _cancelled: () => boolean, work: Op<A, E>): Op<Queued<A>, E> =>
      op<{ errors: E }>('watched-queue')(async (ctx): Promise<Queued<A>> => {
        seen.inGates.push(look());
        return { kind: 'ran', value: await ctx.use(work), waitMs: 0, runMs: 0 };
      }),
  };
}

function seedOf(shared: number): FinishSeed {
  return {
    state: 'green',
    effects: GREEN_HANDOFF,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [
      { match: ['git', 'rev-list'] },
      {
        match: ['node', 'clean-room'],
        output: { stdout: `clean-room: ${String(shared)} shared lines`, code: Math.min(shared, 1) },
      },
      { match: ['pnpm', 'preflight'], output: { stdout: GOOD } },
      { match: ['pnpm', 'nx'] },
    ],
    git: {
      remote: { 'origin/main': 'm'.repeat(40), 'issue-3562': SAMPLE_SHA },
      ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
    },
  };
}

function slotOf(bench: FinishBench) {
  return bench.cell.get().slots[0];
}

const FAULTS = Object.freeze({
  retryWaitsSeconds: Object.freeze([]),
  requeues: 1,
  requeueSeconds: 60,
});
const TIMEOUT = 'timed out: git: no end after 60000 ms';

async function finished(seed: FinishSeed, pooled = true) {
  const seen: Seen = { inGates: [], entered: 0 };
  const bench: FinishBench = finishBench({
    ...seed,
    queue: watchedQueue(() => {
      const record = slotOf(bench);
      return record !== undefined && inFinishPool(record);
    }, seen),
  });
  await prepareFiles(bench, seed, GREEN_READY_BODIES);
  const pool: FinishDeps['pool'] = {
    entered: () => {
      seen.entered += 1;
    },
  };
  const end = await run(
    finishRun(
      { ...bench.deps, ...(pooled ? { pool } : {}) },
      { slot: bench.input.slot, from: 'result', stopping: 'none' },
    ),
  );
  return { bench, seen, end: end.kind === 'ok' ? end.value : end };
}

function pooledEvents(bench: FinishBench): number {
  return bench.log.events.filter((event) => event.event === 'run-pooled').length;
}

function wiringOf(finish: FinishPoolConfig | undefined): WiringContext {
  const base = testDeps();
  return {
    plan: { ...base.plan, config: { ...sampleConfig(), ...(finish ? { finish } : {}) } },
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

function poolOf(c: WiringContext): FinishDeps['pool'] {
  return finishDepsOf(c, { commonDir: c.commonDir, session: sessionDepsOf(c, new Set()) }).pool;
}

describe('finishing pool: unit tests generated from this BDD description: Given a run whose result is accepted, When its gates run and the pool is on, Then the run is in the pool and the loop is woken once (FPL-01), a gate failure goes back to the same session as a follow-up and the run leaves the pool (FPL-02), and a run that ends frees its worktree and its slot (FPL-01); When the pool is off or the result asks for input, Then the run never enters the pool (FPL-03, FPL-04); When a run that left the pool finishes again, Then its old pool time is cleared (FPL-05); Given a state file with a run in the pool, When the runner starts, Then the finish of that run goes on with its beat and the slots claim beside it (FPL-06); Given the config, When the slots are planned, Then the spare slots exist only with the pool on and no count for each slot (FPL-07), and a run that enters the pool wakes the claim step (FPL-08); Given a fault of the host in a gate of a pooled run, When the step goes back to the queue, Then the run stays in the pool, so its seat stays free for a spare slot, and it enters the pool once, and when the fault stays the parked run frees its slot (FPL-09)', () => {
  it('[FPL-01] the gates run in the pool, and the ended run frees its worktree and its slot (valid)', async () => {
    const { bench, seen, end } = await finished(seedOf(0));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(seen.inGates.length).toBeGreaterThan(0);
    expect(new Set(seen.inGates)).toStrictEqual(new Set([true]));
    expect(seen.entered).toBe(1);
    expect(pooledEvents(bench)).toBe(1);
    expect(slotOf(bench)).toMatchObject({ run: null, phase: 'free' });
    expect(bench.timeline).toContain(`removeWorktree ${WORKTREE}`);
  });

  it('[FPL-02] a gate failure sends a follow-up to the session of the run, and the run holds a seat again (invalid)', async () => {
    const { bench, seen, end } = await finished(seedOf(3));
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(seen.entered).toBe(1);
    expect(bench.followUps).toHaveLength(1);
    expect(bench.ended).toStrictEqual([]);
    const record = slotOf(bench);
    expect(record).toMatchObject({ phase: 'running', run: { gateRounds: 1 } });
    expect(record !== undefined && inFinishPool(record)).toBe(false);
    expect(bench.timeline).not.toContain(`removeWorktree ${WORKTREE}`);
  });

  it('[FPL-03] with the pool off the run holds its slot in the gates and its record has no new field (valid)', async () => {
    const { bench, seen } = await finished(seedOf(3), false);
    expect(new Set(seen.inGates)).toStrictEqual(new Set([false]));
    expect(pooledEvents(bench)).toBe(0);
    expect(slotOf(bench)?.run).not.toHaveProperty('pooledAt');
  });

  it('[FPL-04] a result that asks for input goes back to its session and never enters the pool (invalid)', async () => {
    const { seen, end } = await finished({
      state: 'plan',
      effects: [],
      noReleaseReason: true,
      result: { outcome: 'needs-input', requests: [{ kind: 'issue', number: 8 }] },
    });
    expect(end).toMatchObject({ kind: 'needs-input' });
    expect(seen.entered).toBe(0);
  });

  it('[FPL-05] a new finish clears an old pool time, and a finish that goes on keeps its time (exceptional)', () => {
    const old = sampleRun({ pooledAt: AT });
    expect(finishingFrom(sampleSlot({ phase: 'running', run: old })).run?.pooledAt).toBeNull();
    expect(finishingFrom(sampleSlot({ phase: 'finishing', run: old })).run?.pooledAt).toBe(AT);
    expect(finishingFrom(sampleSlot({ phase: 'running', run: sampleRun() })).run).toStrictEqual(
      sampleRun(),
    );
    expect(finishingFrom(sampleSlot()).run).toBeNull();
  });

  it('[FPL-06] a restart with a run in the pool goes on with its finish and its beat, and the claim step runs beside it (exceptional)', async () => {
    const pooled = sampleRun({ pooledAt: AT, claimCommentId: 100 });
    const seen: { finish: string[]; beats: string[]; claims: number; workers: number } = {
      finish: [],
      beats: [],
      claims: 0,
      workers: 0,
    };
    const steps: Partial<Steps> = {
      ensureSlots: (input) => {
        seen.workers = input.answer.lines.reduce((sum, line) => sum + line.workers, 0);
        return done({ reports: [], warnings: [], pendingChange: new Map(), retiring: [] });
      },
      finishRun: (input) =>
        op('gates-hang')(async (task) => {
          seen.finish.push(input.slot);
          await parts.clock.sleep(3_600_000, { signal: task.signal });
          return { kind: 'no-run' as const };
        }),
      startBeat: (input) => {
        seen.beats.push(input.claimed.runId);
        return {
          beatNow: () => done({ kind: 'beaten' as const, leaseUntil: AT }),
          hold: (work) => work,
          ownership: () => 'verified' as const,
          stop: () => undefined,
        };
      },
      claimForFreeSlots: () => {
        seen.claims += 1;
        return done({
          claimed: [],
          idle: [],
          resumed: [],
          boardFailure: undefined,
          fatal: undefined,
        });
      },
    };
    const parts = build(
      steps,
      sampleState({ slots: [sampleSlot({ phase: 'finishing', run: pooled })] }),
      undefined,
      { config: { ...sampleConfig(), finish: ON } },
    );
    const driven = drive(parts);
    await driven.until(() => seen.claims > 1);
    expect(seen).toMatchObject({
      finish: [sampleSlot().slot],
      beats: [pooled.runId],
      workers: 2,
    });
    expect(seen.claims).toBeGreaterThan(1);
    expect(parts.cell.get().slots[0]?.run).toStrictEqual(pooled);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[FPL-07] spare slots exist only with the pool on, a size and no count for each slot (valid, invalid)', () => {
    const plan = (finish: FinishPoolConfig | undefined, flags = {}) => ({
      answer: sampleAnswer(),
      config: { ...sampleConfig(), ...(finish === undefined ? {} : { finish }) },
      flags: { ...sampleFlags(), ...flags },
    });
    expect(poolPlanOf(plan(ON)).seats).toStrictEqual([
      { seats: 1, spares: 1, slots: ['mbp-worker-1', 'mbp-worker-2'] },
    ]);
    const off = [
      plan(undefined),
      plan({ holdSlot: true, poolSize: 1 }),
      plan({ holdSlot: false, poolSize: 0 }),
      plan(ON, { once: true }),
      plan(ON, { maxItemsPerSlot: 2 }),
    ];
    for (const each of off) {
      expect(poolPlanOf(each)).toStrictEqual({ answer: sampleAnswer(), seats: undefined });
    }
  });

  it('[FPL-10] with the size auto the spare slots follow the team, also when the team changes (valid, exceptional)', () => {
    const sized = (workers: number) => {
      const answer = sampleAnswer();
      const lines = answer.lines.map((line) => ({ ...line, workers }));
      return poolPlanOf({
        answer: { ...answer, lines },
        config: { ...sampleConfig(), finish: { holdSlot: false, poolSize: 'auto' } },
        flags: sampleFlags(),
      }).seats?.map(({ seats, spares }) => [seats, spares]);
    };
    expect(sized(44)).toStrictEqual([[44, 22]]);
    expect(sized(3)).toStrictEqual([[3, 2]]);
    expect(sized(0)).toBeUndefined();
  });

  it('[FPL-08] a run that enters the pool wakes the loop, also after a claim step that is at work (valid)', () => {
    expect(poolOf(wiringOf(undefined))).toBeUndefined();
    const c = wiringOf(ON);
    let asked = 0;
    c.memory.claimSoon = () => {
      asked += 1;
    };
    poolOf(c)?.entered();
    expect(asked).toBe(1);
    expect([c.memory.wake.take(), c.memory.freedInClaim]).toStrictEqual([true, false]);
    c.memory.claimTask = {
      done: Promise.withResolvers<never>().promise,
      abort: () => undefined,
    };
    poolOf(c)?.entered();
    expect([c.memory.wake.take(), c.memory.freedInClaim]).toStrictEqual([true, true]);
  });

  it('[FPL-09] a fault of the host keeps the run in the pool over its requeue, and the parked run frees its slot (exceptional)', async () => {
    const seed = seedOf(0);
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, GREEN_READY_BODIES);
    let entered = 0;
    const pool = {
      entered: (): void => {
        entered += 1;
      },
    };
    const deps: FinishDeps = { ...bench.deps, pool, faults: FAULTS };
    const go = async () => {
      bench.git.failNext('countCommits', '', TIMEOUT);
      const end = await run(
        finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }),
      );
      return end.kind === 'ok' ? end.value : end;
    };
    expect(await go()).toMatchObject({ kind: 'wait' });
    const waiting = slotOf(bench);
    expect(waiting).toMatchObject({ phase: 'finishing', run: { infraWaits: 1 } });
    expect(waiting !== undefined && inFinishPool(waiting)).toBe(true);
    expect(await go()).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(entered).toBe(1);
    expect(pooledEvents(bench)).toBe(1);
    expect(slotOf(bench)).toMatchObject({ run: null, phase: 'free' });
  });
});
