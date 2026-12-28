import { describe, expect, it } from '@rstest/core';
import { err } from '@better-effect/kernel';
import { GitError, serialLock, TICK_MS } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import {
  sampleConfig,
  sampleFlags,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { BaseStand } from '@better-effect/zf-worktrees';
import { followOf, pageReadersOf, readersOf } from '../src/base-follow.ts';
import type { FollowInput } from '../src/base-follow.ts';
import { BASE_CHECK_MS } from '../src/base-step.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import type { Steps } from '../src/steps.ts';
import { drive, TEXTS } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { testDeps, testHeavy } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const SHA = 'a'.repeat(40);
const CURRENT: BaseStand = { mainSha: SHA, dirty: [], newerSelf: false, behind: false };
const BEHIND: BaseStand = { ...CURRENT, behind: true, pendingSelf: false };
const PENDING: BaseStand = { ...BEHIND, pendingSelf: true, newerSelf: true };
const MAIN_RUN = sampleRun({ worktree: null });
const CODE_RUN = sampleRun({
  worktree: {
    path: '/work/wt',
    name: 'wt',
    branch: 'issue-3562',
    detached: false,
    scratch: false,
    madeByThisRun: true,
  },
});

function config(maxLagHours: number) {
  return { ...sampleConfig(), base: { ...sampleConfig().base, maxLagHours } };
}

function rig(
  stand: () => BaseStand,
  options: {
    readonly pinned?: boolean;
    readonly lag?: number;
    readonly state?: DirectorState;
  } = {},
): { readonly parts: TestDeps; readonly asked: () => number } {
  let asked = 0;
  const standOnBase: Steps['standOnBase'] = () => {
    asked += 1;
    return done(stand());
  };
  const parts = testDeps({
    steps: { ...quietSteps(), standOnBase },
    texts: TEXTS,
    ...(options.state === undefined ? {} : { state: options.state }),
    plan: {
      flags: sampleFlags(options.pinned === true ? { pinnedBase: true } : {}),
      config: config(options.lag ?? 12),
    },
  });
  return { parts, asked: () => asked };
}

const ENTRY = 'RULES.md';
const FOLDER = 'handbook';
const WATCHED: readonly string[] = ['ze-factory'];
const ignored = (path: string): boolean => path === 'ignored.md';

function followFor(slots: DirectorState['slots'], jobsFolder?: string): FollowInput {
  const base = testDeps({
    state: sampleState({ slots }),
    plan: {
      config: {
        ...config(12),
        processEntry: ENTRY,
        processFolder: FOLDER,
        ...(jobsFolder === undefined ? {} : { jobsFolder }),
      },
    },
  });
  const c: WiringContext = {
    plan: base.plan,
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
  return followOf(c, WATCHED, ignored);
}

function baseHold(parts: TestDeps) {
  return holdsOf(parts.cell.get()).find((record) => record.cause === 'base-move');
}

async function ended(parts: TestDeps, driven: ReturnType<typeof drive>): Promise<void> {
  parts.signals.send('SIGINT');
  parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

describe('base follow: unit tests generated from this BDD description: Given a loop in a run without --base-ref and a base step that says if the clone is behind, When the loop ticks, Then the readers of the main clone are the finishing slots, the job slots and the worker slots with no worktree, the clone is checked every ten minutes, a lag over the limit starts the hold base-move on the runner, the hold ends when the clone is current, a self update waiting is no lag, a pinned run never asks (ADBF-10), and a worker that reads only the process pages gives the two paths of the config to the base step (ADBF-13)', () => {
  it('[ADBF-04] the readers are the finishing slots, the busy job slots and the workers with no worktree, and a claimed or free slot reads nothing (valid)', () => {
    const slots = [
      sampleSlot({ slot: 'a', phase: 'free' }),
      sampleSlot({ slot: 'b', phase: 'claimed', run: MAIN_RUN }),
      sampleSlot({ slot: 'c', phase: 'running', run: MAIN_RUN }),
      sampleSlot({ slot: 'd', phase: 'running', run: sampleRun({ worktree: null, issue: 2 }) }),
      sampleSlot({ slot: 'e', phase: 'finishing', run: MAIN_RUN }),
      sampleSlot({ slot: 'f', role: 'sweep', phase: 'running' }),
      sampleSlot({ slot: 'g', role: 'sweep', phase: 'free' }),
    ];
    expect(readersOf(sampleState({ slots: slots.slice(0, 2) }))).toBe(0);
    expect(readersOf(sampleState({ slots }))).toBe(4);
  });

  it('[ADBF-11] a worker with a worktree and an order reads the process pages only; one that is claimed, that ends or that has no worktree is no reader of this kind (valid, invalid)', () => {
    const run = CODE_RUN;
    const one = (phase: 'claimed' | 'ordered' | 'launched' | 'running' | 'finishing'): number =>
      pageReadersOf(sampleState({ slots: [sampleSlot({ phase, run })] }));
    expect([one('ordered'), one('launched'), one('running')]).toStrictEqual([1, 1, 1]);
    expect([one('claimed'), one('finishing')]).toStrictEqual([0, 0]);
    const other = [
      sampleSlot({ phase: 'running', run: MAIN_RUN }),
      sampleSlot({ slot: 'f', role: 'sweep', phase: 'running' }),
      sampleSlot({ slot: 'g', phase: 'free' }),
    ];
    expect(pageReadersOf(sampleState({ slots: other }))).toBe(0);
  });

  it('[ADBF-13] a worker with a worktree gives the entry and the folder of the config as pages and lets the clone move, no such worker gives no page, and a reader of the whole clone stops the move (valid, invalid)', () => {
    const code = sampleSlot({ slot: 'a', phase: 'running', run: CODE_RUN });
    const main = sampleSlot({ slot: 'b', phase: 'running', run: MAIN_RUN });
    const free = sampleSlot({ slot: 'c', phase: 'free' });
    const rest = { follow: true, watched: WATCHED, ignored };
    const pages = [ENTRY, FOLDER];
    expect(followFor([code, free])).toStrictEqual({ ...rest, mayMove: true, pages });
    expect(followFor([free])).toStrictEqual({ ...rest, mayMove: true, pages: [] });
    expect(followFor([main])).toStrictEqual({ ...rest, mayMove: false, pages: [] });
    expect(followFor([code, main])).toStrictEqual({ ...rest, mayMove: false, pages });
  });

  it('[ADBF-5295-1] with a folder of the job packages, the docs of each package are pages too, and nothing else of the package is (valid)', () => {
    const code = sampleSlot({ slot: 'a', phase: 'running', run: CODE_RUN });
    const free = sampleSlot({ slot: 'c', phase: 'free' });
    const { pages, isPage } = followFor([code], 'work/jobs');
    expect(pages).toStrictEqual([ENTRY, FOLDER, 'work/jobs']);
    expect(isPage?.('work/jobs/heal/docs/task.md')).toBe(true);
    expect(isPage?.('work/jobs/heal/test/job.spec.ts')).toBe(false);
    expect(followFor([free], 'work/jobs').pages).toStrictEqual([]);
  });

  it('[ADBF-12] while the hold base-move lives, a worker that reads the process pages keeps the clone from being asked at each tick (valid)', async () => {
    const state = sampleState({ slots: [sampleSlot({ phase: 'running', run: CODE_RUN })] });
    const { parts, asked } = rig(() => BEHIND, { lag: 1, state });
    const driven = drive(parts);
    expect(await driven.until(() => baseHold(parts) !== undefined, 400)).toBe(true);
    const before = asked();
    await driven.until(() => false, 10);
    expect(asked()).toBe(before);
    await ended(parts, driven);
  });

  it('[ADBF-05] the clone is checked on the first tick and then every ten minutes (valid)', async () => {
    const { parts, asked } = rig(() => CURRENT);
    const driven = drive(parts);
    expect(await driven.until(() => asked() >= 1, 4)).toBe(true);
    const first = asked();
    const ticks = Math.floor(BASE_CHECK_MS / TICK_MS) - 4;
    await driven.until(() => false, ticks);
    expect(asked()).toBe(first);
    expect(await driven.until(() => asked() > first, 10)).toBe(true);
    await ended(parts, driven);
  });

  it('[ADBF-06] a lag over the limit starts the hold base-move on the runner with the sha in its evidence, and a lag under it starts nothing (valid)', async () => {
    const { parts } = rig(() => BEHIND, { lag: 1 });
    const driven = drive(parts);
    await driven.until(() => false, 200);
    expect(baseHold(parts)).toBeUndefined();
    expect(await driven.until(() => baseHold(parts) !== undefined, 120)).toBe(true);
    expect(baseHold(parts)?.scope).toBe('runner');
    expect(baseHold(parts)?.evidence).toContain(SHA);
    expect(parts.log.events.some((event) => event.event === 'hold-started')).toBe(true);
    expect(parts.log.warnings.some((line) => line.includes('the claims wait'))).toBe(true);
    await ended(parts, driven);
  });

  it('[ADBF-07] the hold ends and hold-lifted is logged when the clone is current again (valid)', async () => {
    let behind = true;
    const { parts } = rig(() => (behind ? BEHIND : CURRENT), { lag: 1 });
    const driven = drive(parts);
    expect(await driven.until(() => baseHold(parts) !== undefined, 400)).toBe(true);
    behind = false;
    expect(await driven.until(() => baseHold(parts) === undefined, 4)).toBe(true);
    expect(parts.log.events.some((event) => event.event === 'hold-lifted')).toBe(true);
    await ended(parts, driven);
  });

  it('[ADBF-08] a self update waiting is no lag and starts no hold, however long it waits (exceptional)', async () => {
    const { parts } = rig(() => PENDING, { lag: 1 });
    const driven = drive(parts);
    await driven.until(() => false, 300);
    expect(baseHold(parts)).toBeUndefined();
    await ended(parts, driven);
  });

  it('[ADBF-09] a base step that fails logs base-follow-failed, starts no hold and the loop goes on (invalid)', async () => {
    const parts = testDeps({
      steps: {
        ...quietSteps(),
        standOnBase: () => async () =>
          Promise.resolve(err(new GitError({ message: 'fetch failed', args: [], stderr: '' }))),
      },
      texts: TEXTS,
      plan: { config: config(1) },
    });
    const driven = drive(parts);
    await driven.until(() => false, 6);
    expect(parts.log.events.some((event) => event.event === 'base-follow-failed')).toBe(true);
    expect(baseHold(parts)).toBeUndefined();
    expect(driven.end()).toBeUndefined();
    await ended(parts, driven);
  });

  it('[ADBF-10] a run pinned with --base-ref never asks the base step from the loop (exceptional)', async () => {
    const { parts, asked } = rig(() => BEHIND, { pinned: true, lag: 1 });
    const driven = drive(parts);
    await driven.until(() => false, 300);
    expect(asked()).toBe(0);
    expect(baseHold(parts)).toBeUndefined();
    await ended(parts, driven);
  });
});
