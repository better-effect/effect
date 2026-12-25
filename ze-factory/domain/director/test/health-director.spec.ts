import path from 'node:path';
import { panic, run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import {
  fakeLog,
  SAMPLE_SHA,
  sampleConfig,
  samplePlan,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { selfUpdateSignal } from '../src/self-update.ts';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import {
  CLEANUP_PASS_LIMIT,
  newCleanupMemory,
  worktreeCleanupOf,
} from '../src/worktree-cleanup.ts';
import type { CleanupPorts } from '../src/worktree-cleanup.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { drive, TEXTS } from './support/drive.ts';
import { generatorRounds } from './support/generator-rounds.ts';
import { repoConfig, repoFaults } from './support/repo-faults.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { SCRATCH_TREE, scratchRound } from './support/scratch-round.ts';

const MINUTE_MS = 60_000;
const ROOT = '/main/.worktrees';
const CANDIDATES = 240;
const REMOVABLE = 56;
const DRAIN_BOUND_MIN = 31;
const MAX_TICKS = 400;
const GIT_TIMEOUT = 'timed out: git: no end after 60000 ms';
const HANDOFF: FinishSeed = {
  state: 'green',
  effects: GREEN_HANDOFF,
  result: { outcome: 'handed-off', releaseReason: 'handoff' },
  localGates: { green: ['clean-tree', 'has-commits', 'remote-moved'] },
  git: {
    remote: { 'origin/main': 'f'.repeat(40), 'issue-3562': SAMPLE_SHA },
    ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
  },
};

function drainMinutesOfRepo(): number {
  const base = repoConfig()['base'];
  const minutes = isRecord(base) ? base['selfUpdateDrainMinutes'] : undefined;
  return typeof minutes === 'number'
    ? minutes
    : panic(new Error('the config file has no drain limit'));
}

function stuckRunner(minutes: number | undefined): TestDeps {
  const config = sampleConfig();
  const limit = minutes === undefined ? {} : { selfUpdateDrainMinutes: minutes };
  const plan = samplePlan({
    config: { ...config, base: { ...config.base, ...limit, selfUpdateStop: 'drain' } },
  });
  const parts: TestDeps = testDeps({
    steps: {
      ...quietSteps(),
      standOnBase: () =>
        done({
          mainSha: SAMPLE_SHA,
          dirty: [],
          newerSelf: true,
          behind: true,
          pendingSelf: true,
          changed: ['ze-factory/apps/cli/src/main.ts'],
        }),
      selfUpdateDue: () => done(selfUpdateSignal(plan, parts.cell.get())),
      drain: () => done('running'),
    },
    texts: TEXTS,
    plan,
    state: sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun() })] }),
  });
  return parts;
}

async function drained(minutes: number | undefined) {
  const parts = stuckRunner(minutes);
  const from = parts.clock.now();
  const driven = drive(parts);
  await driven.until(() => driven.end() !== undefined, MAX_TICKS);
  const took = (parts.clock.now() - from) / MINUTE_MS;
  const reason = driven.end()?.reason;
  if (reason === undefined) {
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  }
  return { took, reason };
}

function cleanupOf(removable: ReadonlySet<string>) {
  const standing = new Set(
    Array.from({ length: CANDIDATES }, (_, at) => `${ROOT}/red-${String(1000 + at)}`),
  );
  const log = fakeLog();
  const ports: CleanupPorts = {
    log,
    entries: () =>
      done([...standing].map((each) => ({ path: each, head: SAMPLE_SHA, branch: undefined }))),
    isCandidate: () => true,
    tidy: (input) => {
      const gone = input.slice.filter((each) => removable.has(each));
      for (const each of gone) standing.delete(each);
      for (const each of input.slice) {
        const outcome = gone.includes(each) ? 'removed' : 'kept-in-use';
        input.note({ path: each, name: path.basename(each), outcome, why: outcome });
      }
      return done({ worktrees: gone.length, scratch: 0 });
    },
    writeList: () => done(undefined),
    listFile: '/home/kept-worktrees.txt',
    admins: () => done(new Map<string, string>()),
    foreign: () => done<string | undefined>(undefined),
    fingerprint: (entry) => done(entry.path),
    live: () => new Set<string>(),
  };
  return { standing, step: worktreeCleanupOf(ports, newCleanupMemory()) };
}

async function finishedAfter(failing: Parameters<FinishBench['git']['failNext']>[0] | undefined) {
  const bench = finishBench(HANDOFF);
  await prepareFiles(bench, HANDOFF, GREEN_READY_BODIES);
  if (failing !== undefined) bench.git.failNext(failing, '', GIT_TIMEOUT);
  const deps = { ...bench.deps, faults: repoFaults() };
  const end = await runFinish({ ...bench, deps });
  return end.kind === 'finished' ? end.summary.outcome : end.kind;
}

describe('health of the director: unit tests generated from this BDD description: Given a runner that must drain for its own update while a run never ends, the 240 worktrees that a survey of 2026-12-24 found with 56 that can go, and a green hand-off during which one git call passes its time, and a generator that fails with the same text in each round, When the director drains, cleans up and finishes, Then the drain ends inside the limit of the config file, each removable worktree is gone after one full round of passes, a slow answer of the remote or of a local read does not end the run as failed, and the generator runs at most 2 times (HLB-40 to HLB-73)', () => {
  it('[HLB-40] with the config file of the repository a run that never ends holds the team at most 31 minutes in a self-update drain (valid)', async () => {
    const { took, reason } = await drained(drainMinutesOfRepo());
    expect(reason).toBe('self-update');
    expect(took).toBeLessThanOrEqual(DRAIN_BOUND_MIN);
  });

  it('[HLB-41] with no limit in the config the same drain goes past the bound, so the limit must stay in the file (invalid)', async () => {
    const { took } = await drained(undefined);
    expect(took).toBeGreaterThan(DRAIN_BOUND_MIN);
  });

  it.todo(
    '[HLB-42] a self update holds free slots for at most 11 minutes and ends no run (waits for the lane hotreload)',
  );

  it('[HLB-50] a generator that fails with the same output runs at most 2 times in the rounds of one run, and the bound of the gate rounds ends the run (invalid)', async () => {
    const { runs, followUps, events } = await generatorRounds(5);
    expect(followUps).toBe(3);
    expect(runs).toBeGreaterThan(0);
    expect(runs).toBeLessThanOrEqual(2);
    expect(events.filter((event) => event.event === 'run-ended')).toHaveLength(1);
  });

  it('[HLB-60] 56 removable worktrees among 240 are all gone after 5 passes of 50, wherever they stand in the list (valid)', async () => {
    const every = Math.floor(CANDIDATES / REMOVABLE);
    const removable = new Set(
      Array.from({ length: REMOVABLE }, (_, at) => `${ROOT}/red-${String(1000 + at * every)}`),
    );
    const { standing, step } = cleanupOf(removable);
    const passes = Math.ceil(CANDIDATES / CLEANUP_PASS_LIMIT);
    expect(passes).toBe(5);
    for (let pass = 0; pass < passes; pass += 1) {
      await run(step({ now: pass * MINUTE_MS, limit: CLEANUP_PASS_LIMIT }));
    }
    expect([...standing].filter((each) => removable.has(each))).toStrictEqual([]);
    expect(standing.size).toBe(CANDIDATES - REMOVABLE);
  });

  it('[HLB-61] an empty scratch worktree whose run ended more than 1 hour ago is removed in the first round, and a younger one stays (valid, invalid)', async () => {
    const candidates = CANDIDATES;
    expect(await scratchRound({ candidates, endedMinutesAgo: 61 })).toStrictEqual([
      [SCRATCH_TREE, false],
    ]);
    expect(await scratchRound({ candidates, endedMinutesAgo: 59 })).toStrictEqual([]);
  });

  it.each([undefined, 'remoteHead', 'mergeBase', 'fetch'] as const)(
    '[HLB-70] one timeout of the git call %s does not end a green hand-off as failed (exceptional)',
    async (failing) => {
      expect(await finishedAfter(failing)).toBe('handed-off');
    },
  );

  it.each(['countCommits', 'head', 'status'] as const)(
    '[HLB-71] one timeout of the git call %s does not end a green hand-off as failed (exceptional)',
    async (failing) => {
      expect(await finishedAfter(failing)).toBe('handed-off');
    },
  );
});
