import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError, serialLock } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeLog,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { RunStanding } from '@better-effect/zf-worktrees';
import { fullDue, recentWorktrees } from '../src/housekeeping.ts';
import { NO_CLEANUP } from '../src/worktree-cleanup.ts';
import type { CleanupReport } from '../src/worktree-cleanup.ts';
import { housekeepingStepOf } from '../src/housekeeping-steps.ts';
import type { HousekeepingPorts } from '../src/housekeeping-steps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext } from '../src/loop-context.ts';
import { launchHousekeeping } from '../src/loop-housekeeping.ts';
import { pruneAtStart } from '../src/wiring-leftovers.ts';
import { testDeps } from './support/context.ts';
import { done, quietSteps, QUIET_REPORT } from './support/quiet-steps.ts';
import type { Steps } from '../src/steps.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const GB = 2 ** 30;
const ROOT = '/main/.worktrees';
const MINE = 'octo/mbp/mbp-worker-1@20261217T090000Z';
const INSTANCE = 'inst-a';

interface Probe {
  readonly ports: HousekeepingPorts;
  readonly log: ReturnType<typeof fakeLog>;
  readonly pruned: number[];
  readonly counted: number[];
  readonly held: string[];
}

function failing<A>(message: string): Op<A, GitError> {
  return op<{ errors: GitError }>('boom')(async (task) =>
    Promise.resolve(task.fail(new GitError({ message, args: ['x'], stderr: '' }))),
  );
}

function probeOf(over: Partial<HousekeepingPorts> = {}): Probe {
  const log = fakeLog();
  const pruned: number[] = [];
  const counted: number[] = [];
  const held: string[] = [];
  const ports: HousekeepingPorts = {
    log,
    now: () => 0,
    runFolders: () => done(3),
    cleanup: (input) => {
      pruned.push(input.now);
      return done<CleanupReport>({ ...NO_CLEANUP, removedWorktrees: 2, removedScratch: 1 });
    },
    branches: () => {
      counted.push(1);
      return done({ all: 40, merged: 31 });
    },
    freeBytes: () => done<number | undefined>(37 * GB + 5),
    minFreeGb: 20,
    daily: () => done(undefined),
    holdDiskLow: (evidence) => {
      held.push(evidence);
      return done(undefined);
    },
    ...over,
  };
  return { ports, log, pruned, counted, held };
}

function taking<A>(clock: { at: number }, ms: number, value: A): Op<A> {
  return op('taking')(async () => {
    clock.at += ms;
    return Promise.resolve(value);
  });
}

function detailOf(probe: Probe): Readonly<Record<string, unknown>> {
  return probe.log.events.find((event) => event.event === 'housekeeping')?.detail ?? {};
}

function contextOf(
  steps: Partial<Steps>,
  now?: number,
): { readonly context: LoopContext; readonly advance: (ms: number) => Promise<void> } {
  const base = testDeps({
    steps: { ...quietSteps(), ...steps },
    ...(now === undefined ? {} : { now }),
  });
  const context: LoopContext = {
    deps: { ...base.deps },
    plan: base.plan,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    steps: { ...quietSteps(), ...steps },
  };
  return { context, advance: async (ms) => base.clock.advance(ms) };
}

function spawning(memory: ReturnType<typeof newMemory>): void {
  memory.spawn = (work) => ({ done: run(work), abort: () => undefined });
}

async function settleTasks(): Promise<void> {
  for (let count = 0; count < 6; count += 1) await Promise.resolve();
}

describe('housekeeping job: unit tests generated from this BDD description: Given the loop of a running director with a housekeeping step, When the loop ticks for hours, Then the first pass comes ten minutes after the start, a pass runs every ten minutes and never while a pass runs or the runner drains, the full pass (prune, branch count) runs once an hour, the disk is read in every pass, one housekeeping event holds the counts, a failing step is logged and the others still run, and a worktree made in the last hour or a scratch worktree newer than the keep days is never removed, and the event names the milliseconds of each step that ran, so a slow pass names its step, and a step that throws ends the pass with the event still written and the step times in it (ADHK-36 to ADHK-39)', () => {
  it('[ADHK-01] the first pass comes at the first call and the next one ten minutes later (valid)', async () => {
    const times: number[] = [];
    const { context, advance } = contextOf({
      housekeeping: (input) => {
        times.push(input.now);
        return done(QUIET_REPORT);
      },
    });
    const memory = newMemory();
    spawning(memory);
    const start = context.deps.clock.now();
    launchHousekeeping(context, memory);
    await settleTasks();
    await advance(10 * MINUTE - 1);
    launchHousekeeping(context, memory);
    await settleTasks();
    expect(times).toStrictEqual([start]);
    await advance(1);
    launchHousekeeping(context, memory);
    await settleTasks();
    expect(times).toStrictEqual([start, start + 10 * MINUTE]);
  });

  it('[ADHK-02] the full pass runs at the first call and then once an hour, the light pass reads only the disk (valid)', async () => {
    const probe = probeOf();
    const step = housekeepingStepOf(probe.ports, { fullAt: undefined });
    const first = await run(step({ now: 10 * MINUTE }));
    const second = await run(step({ now: 20 * MINUTE }));
    const third = await run(step({ now: 69 * MINUTE }));
    const fourth = await run(step({ now: 70 * MINUTE }));
    const fulls = [first, second, third, fourth].map((each) =>
      each.kind === 'ok' ? each.value.full : undefined,
    );
    expect(fulls).toStrictEqual([true, false, false, true]);
    expect(probe.pruned).toStrictEqual([10 * MINUTE, 20 * MINUTE, 69 * MINUTE, 70 * MINUTE]);
    expect(probe.counted).toHaveLength(2);
    expect(fullDue(undefined, 0)).toBe(true);
    expect(fullDue(0, HOUR - 1)).toBe(false);
    expect(fullDue(0, HOUR)).toBe(true);
  });

  it('[ADHK-03] the event holds the removed counts, the branch counts and the free gigabytes (valid)', async () => {
    const probe = probeOf();
    const step = housekeepingStepOf(probe.ports, { fullAt: undefined });
    await run(step({ now: 0 }));
    expect(probe.log.events).toStrictEqual([
      {
        event: 'housekeeping',
        detail: {
          full: true,
          diskLow: false,
          runFoldersRemoved: 3,
          worktreesRemoved: 2,
          scratchRemoved: 1,
          branches: { all: 40, merged: 31 },
          freeGb: 37,
          failed: [],
          ms: 0,
          steps: { disk: 0, cleanup: 0, runFolders: 0, branches: 0, daily: 0 },
        },
      },
    ]);
  });

  it('[ADHK-04] no pass starts while the runner drains or stops (invalid)', async () => {
    const times: number[] = [];
    const { context, advance } = contextOf({
      housekeeping: (input) => {
        times.push(input.now);
        return done(QUIET_REPORT);
      },
    });
    const memory = newMemory();
    spawning(memory);
    await advance(HOUR);
    memory.signal = { kind: 'drain', by: undefined, reason: 'self-update', why: 'newer' };
    launchHousekeeping(context, memory);
    memory.signal = { kind: 'now', by: 'sigint', reason: 'now', why: 'ctrl+c' };
    launchHousekeeping(context, memory);
    await settleTasks();
    expect(times).toStrictEqual([]);
    expect(memory.housekeepingTask).toBeUndefined();
  });

  it('[ADHK-05] a failing step is logged and the next steps still run (exceptional)', async () => {
    const probe = probeOf({ cleanup: () => failing('git broke') });
    const step = housekeepingStepOf(probe.ports, { fullAt: undefined });
    const result = await run(step({ now: 0 }));
    expect(result.kind === 'ok' ? result.value.failed : undefined).toStrictEqual([
      'worktree-cleanup',
    ]);
    expect(result.kind === 'ok' ? result.value.branches : undefined).toStrictEqual({
      all: 40,
      merged: 31,
    });
    expect(result.kind === 'ok' ? result.value.freeGb : undefined).toBe(37);
    expect(probe.log.events[0]).toStrictEqual({
      event: 'housekeeping-step-failed',
      detail: { step: 'worktree-cleanup', problem: 'git broke' },
    });
    expect(probe.log.events[1]?.event).toBe('housekeeping');
  });

  it('[ADHK-06] a pass that is still running blocks the next launch (invalid)', async () => {
    let started = 0;
    const { context, advance } = contextOf({
      housekeeping: () => {
        started += 1;
        return op('never')(async () => Promise.withResolvers<never>().promise);
      },
    });
    const memory = newMemory();
    spawning(memory);
    launchHousekeeping(context, memory);
    await advance(10 * MINUTE);
    launchHousekeeping(context, memory);
    await advance(10 * MINUTE);
    launchHousekeeping(context, memory);
    expect(started).toBe(1);
    expect(memory.housekeepingTask).toBeDefined();
  });

  it('[ADHK-07] an unreadable disk gives no gigabytes and a failing count gives no branches, and the pass still ends (exceptional)', async () => {
    const probe = probeOf({
      freeBytes: () => done<number | undefined>(undefined),
      branches: () => failing('no refs'),
    });
    const step = housekeepingStepOf(probe.ports, { fullAt: undefined });
    const result = await run(step({ now: 0 }));
    expect(result.kind === 'ok' ? result.value.freeGb : 'x').toBeUndefined();
    expect(result.kind === 'ok' ? result.value.branches : 'x').toBeUndefined();
    expect(result.kind === 'ok' ? result.value.failed : undefined).toStrictEqual(['branches']);
  });

  it('[ADHK-08] a worktree made five minutes ago and not yet in the state is kept, an old one is not (valid)', () => {
    const keep = recentWorktrees(
      [
        { path: `${ROOT}/red-1`, changedAt: 100 * HOUR - 5 * MINUTE },
        { path: `${ROOT}/red-2`, changedAt: 100 * HOUR - 2 * HOUR },
        { path: `${ROOT}/red-3`, changedAt: undefined },
        { path: '/elsewhere/red-4', changedAt: 100 * HOUR - MINUTE },
      ],
      { roots: [ROOT], scratchMarks: ['/scratch/'], now: 100 * HOUR, scratchKeepDays: 7 },
    );
    expect([...keep]).toStrictEqual([`${ROOT}/red-1`]);
  });

  it('[ADHK-16] a scratch worktree is kept for the keep days and goes after them (valid)', () => {
    const now = 100 * DAY;
    const keep = recentWorktrees(
      [
        { path: `${ROOT}/scratch/run-a/mbp-scratch-1`, changedAt: now - 6 * DAY },
        { path: `${ROOT}/scratch/run-b/mbp-scratch-2`, changedAt: now - 8 * DAY },
      ],
      { roots: [ROOT], scratchMarks: ['/scratch/'], now, scratchKeepDays: 7 },
    );
    expect([...keep]).toStrictEqual([`${ROOT}/scratch/run-a/mbp-scratch-1`]);
  });

  it('[ADHK-17] the prune with the recent keep removes the old leftover and leaves the recent one, and counts the removals (valid)', async () => {
    const at = (name: string): string => `${ROOT}/${name}`;
    const git = fakeGit({
      worktrees: ['red-1', 'green-2'].map((name) => ({
        path: at(name),
        head: 'c'.repeat(40),
        branch: undefined,
      })),
      instances: { [at('red-1')]: INSTANCE, [at('green-2')]: INSTANCE },
      marks: { [at('red-1')]: MINE, [at('green-2')]: MINE },
      ranges: {
        [`${at('red-1')} origin/main..HEAD`]: 0,
        [`${at('green-2')} origin/main..HEAD`]: 0,
      },
    });
    const result = await run(
      pruneAtStart({
        git,
        lock: serialLock(),
        log: fakeLog(),
        instance: INSTANCE,
        standing: () => op('standing')(async () => Promise.resolve<RunStanding>('ended')),
        state: sampleState({ slots: [sampleSlot({ run: sampleRun({ worktree: null }) })] }),
        root: ROOT,
        legacyRoot: '/main/.git/ai-sdlc-scratchpad',
        sinkOf: () => ({
          fileOf: () => op('file-of')(async () => Promise.resolve(undefined)),
          seal: () => op('seal')(async () => Promise.resolve(true)),
          discard: () => op('discard')(async () => Promise.resolve()),
        }),
        extraKeep: new Set([at('red-1')]),
      }),
    );
    expect(result.kind === 'ok' ? result.value : undefined).toStrictEqual({
      worktrees: 1,
      scratch: 0,
    });
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[at('green-2'), false]]);
  });

  it('[ADHK-36] the event gives the milliseconds of each step that ran and the sum is inside the total (valid)', async () => {
    const clock = { at: 0 };
    const probe = probeOf({
      now: () => clock.at,
      freeBytes: () => taking(clock, 5, 37 * GB),
      cleanup: () => taking(clock, 560_000, NO_CLEANUP),
      runFolders: () => taking(clock, 7, 0),
      branches: () => taking(clock, 11, { all: 1, merged: 1 }),
    });
    const step = housekeepingStepOf(probe.ports, { fullAt: undefined });
    await run(step({ now: 0 }));
    expect(detailOf(probe)).toMatchObject({
      ms: 560_023,
      steps: { disk: 5, cleanup: 560_000, runFolders: 7, branches: 11 },
    });
  });

  it('[ADHK-37] a light pass names only the disk and the cleanup step (valid)', async () => {
    const probe = probeOf();
    const step = housekeepingStepOf(probe.ports, { fullAt: 0, dailyAt: 0 });
    await run(step({ now: 60_000 }));
    expect(detailOf(probe)['full']).toBe(false);
    expect(detailOf(probe)['steps']).toStrictEqual({ disk: 0, cleanup: 0 });
  });

  it('[ADHK-38] a step that throws ends the pass: the next steps do not run, and the event is still written with the step times (exceptional)', async () => {
    const clock = { at: 0 };
    const ran: string[] = [];
    const probe = probeOf({
      now: () => clock.at,
      cleanup: () =>
        op('cleanup-throws')(async () => {
          clock.at += 900;
          return Promise.reject(new Error('lsof hung'));
        }),
      branches: () =>
        op('branches-ran')(async () => {
          ran.push('branches');
          return Promise.resolve({ all: 1, merged: 1 });
        }),
    });
    const step = housekeepingStepOf(probe.ports, { fullAt: undefined });
    const result = await run(step({ now: 0 }));
    expect(result.kind).toBe('ok');
    expect(ran).toStrictEqual([]);
    expect(probe.log.events.map((event) => event.event)).toStrictEqual([
      'housekeeping-step-failed',
      'housekeeping',
    ]);
    expect(detailOf(probe)).toMatchObject({
      failed: ['worktree-cleanup'],
      ms: 900,
      problems: { 'worktree-cleanup': 'Error: lsof hung' },
      steps: { disk: 0, cleanup: 900 },
    });
  });

  it('[ADHK-39] a step that fails with a typed error keeps the time it took and the next steps still run (invalid)', async () => {
    const clock = { at: 0 };
    const ran: string[] = [];
    const probe = probeOf({
      now: () => clock.at,
      cleanup: () =>
        op<{ errors: GitError }>('cleanup-fails')(async (task) => {
          clock.at += 40;
          return Promise.resolve(
            task.fail(new GitError({ message: 'git broke', args: ['x'], stderr: '' })),
          );
        }),
      branches: () =>
        op('branches-ran')(async () => {
          ran.push('branches');
          return Promise.resolve({ all: 1, merged: 1 });
        }),
    });
    const step = housekeepingStepOf(probe.ports, { fullAt: undefined });
    await run(step({ now: 0 }));
    expect(ran).toStrictEqual(['branches']);
    expect(detailOf(probe)).toMatchObject({
      failed: ['worktree-cleanup'],
      problems: { 'worktree-cleanup': 'git broke' },
      steps: { cleanup: 40 },
    });
  });

  it('[ADHK-54] a pass that the stop of the runner cut says so, and not that git failed (exceptional)', async () => {
    const cut = op('cleanup-stopped')(async (task) => {
      task.signal.throwIfAborted();
      return Promise.resolve(NO_CLEANUP);
    });
    const probe = probeOf({
      cleanup: () => async () => run(cut, {}, { signal: AbortSignal.abort('stop resume') }),
    });
    await run(housekeepingStepOf(probe.ports, { fullAt: undefined })({ now: 0 }));
    expect(detailOf(probe)).toMatchObject({
      failed: ['worktree-cleanup'],
      problems: { 'worktree-cleanup': 'stopped: stop resume' },
    });
  });

  it('[ADHK-53] a pass with no failed step has no field problems, and a long problem is cut (valid, exceptional)', async () => {
    const calm = probeOf({});
    await run(housekeepingStepOf(calm.ports, { fullAt: undefined })({ now: 0 }));
    expect(detailOf(calm)).not.toHaveProperty('problems');
    const loud = probeOf({ cleanup: () => failing('x'.repeat(1000)) });
    await run(housekeepingStepOf(loud.ports, { fullAt: undefined })({ now: 0 }));
    expect(detailOf(loud)).toMatchObject({ problems: { 'worktree-cleanup': 'x'.repeat(300) } });
  });
});
