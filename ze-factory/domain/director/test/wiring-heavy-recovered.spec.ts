import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { HeavyRequest } from '@better-effect/zf-heavy-queue';
import { serialLock } from '@better-effect/zf-model';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import {
  SAMPLE_ISSUE,
  SAMPLE_SHA,
  SAMPLE_SLOT,
  fakeExec,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import {
  WORKTREE,
  finishBench,
  prepareFiles,
  recordingQueue,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';
import { prepareContextOf } from '../src/wiring-deps.ts';
import { testDeps } from './support/context.ts';

const CLAIMED = '2026-12-01T10:00:00.000Z';
const BASE = { mainSha: 'abc', dirty: [], newerSelf: false };

async function prepareQueued(slot: string): Promise<readonly HeavyRequest[]> {
  const queued: HeavyRequest[] = [];
  const base = testDeps({
    state: sampleState({
      slots: [sampleSlot({ phase: 'claimed', run: sampleRun({ phaseAt: CLAIMED }) })],
    }),
  });
  const context = prepareContextOf(
    {
      plan: base.plan,
      deps: { ...base.deps, exec: fakeExec([{ match: ['pnpm'] }]) },
      core: base.core,
      tracker: base.tracker,
      git: base.git,
      cell: base.cell,
      knowledge: sampleKnowledge(),
      lock: serialLock(),
      memory: newMemory(),
      commonDir: '/clone/.git',
      heavy: recordingQueue(queued),
    },
    {
      claimed: sampleClaimed({ slot, issue: SAMPLE_ISSUE }),
      base: BASE,
      signal: { aborted: false },
    },
  );
  await run(context.exec({ command: 'pnpm', args: ['install'], timeout: 1000 }));
  return queued;
}

describe('claim time of the heavy jobs: unit tests generated from this BDD description: Given a run whose record holds the time of its claim, When its prepare commands and its gate commands go to the heavy queue, Then each job carries that time, so that a new queue after a restart can put the recovered runs first, and a slot with no run sends none (ADWH-12 to ADWH-14)', () => {
  it('[ADWH-12] a prepare command carries the claim time of the run of its slot (valid)', async () => {
    const queued = await prepareQueued(SAMPLE_SLOT);
    expect(queued.map((request) => request.claimedAt)).toStrictEqual([Date.parse(CLAIMED)]);
  });

  it('[ADWH-13] a slot with no run in the state sends no claim time (exceptional)', async () => {
    const queued = await prepareQueued('nobody');
    expect(queued.map((request) => request.claimedAt)).toStrictEqual([undefined]);
  });

  it('[ADWH-14] each heavy gate command of a finish carries the claim time of the run (valid)', async () => {
    const seed: FinishSeed = {
      state: 'green',
      effects: [{ kind: 'push' }],
      result: { outcome: 'handed-off', releaseReason: 'waiting' },
      run: { phaseAt: CLAIMED },
      localGates: { green: ['clean-tree', 'has-commits', 'vocabulary', 'lint-types'] },
      rules: [{ match: ['git', 'rev-list'] }, { match: ['pnpm', 'nx'] }],
      git: {
        diff: 'packages/kit/src/a.ts\n',
        remote: { 'origin/main': 'm'.repeat(40), 'issue-3562': SAMPLE_SHA },
        ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
      },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    await runFinish(bench);
    expect(bench.queued.map((request) => request.gate)).toStrictEqual([
      'vocabulary',
      'lint-types',
      'lint-types',
    ]);
    expect(new Set(bench.queued.map((request) => request.claimedAt))).toStrictEqual(
      new Set([Date.parse(CLAIMED)]),
    );
  });
});
