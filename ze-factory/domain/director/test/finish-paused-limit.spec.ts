import { describe, expect, it } from '@rstest/core';
import { NO_LIMIT, serialLock } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, sampleKnowledge } from '@better-effect/zf-testkit';
import { sessionDepsOf } from '../src/wiring-deps.ts';
import { finishDepsOf } from '../src/wiring-finish.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';
import { testDeps, testHeavy } from './support/context.ts';

function pausedSeed(patch: FinishSeed): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'paused' },
    ...patch,
  };
}

async function endOf(seed: FinishSeed) {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  const end = await runFinish(bench);
  const bodies = bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
  return { end, last: bodies.at(-1) ?? '' };
}

function limitOf(limitsText: string): number {
  const base = testDeps();
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({ limitsText }),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return finishDepsOf(c, {
    commonDir: '/clone/.git',
    session: sessionDepsOf(c, new Set<string>()),
  }).pausedRounds;
}

describe('paused rounds limit: unit tests generated from this BDD description: Given a run that pauses again and a limit of paused rounds, When the finish counts the pause, Then a pause inside the limit continues (PRL-01), a pause above the limit ends failed with paused-too-often (PRL-02), and the wiring reads the limit from the limits file and falls back to 3 when the line is bad, and a missing line is no limit (PRL-03)', () => {
  it('[PRL-01] the fourth pause continues when the limit is 5 (valid)', async () => {
    const { end } = await endOf(pausedSeed({ run: { pausedRounds: 3 }, pausedRounds: 5 }));
    expect(end).toMatchObject({ kind: 'continued' });
  });

  it('[PRL-02] the second pause ends failed with paused-too-often when the limit is 1 (invalid)', async () => {
    const { end, last } = await endOf(pausedSeed({ run: { pausedRounds: 1 }, pausedRounds: 1 }));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(last).toContain('cause: paused-too-often');
  });

  it('[PRL-04] with no limit a pause that changed nothing since an earlier pause ends the run, and a pause with a new state continues after any count (valid, invalid)', async () => {
    const seed = pausedSeed({ run: { pausedRounds: 40 }, pausedRounds: NO_LIMIT });
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    expect(await runFinish(bench)).toMatchObject({ kind: 'continued' });
    const marks = bench.cell.get().slots[0]?.run?.progressMarks ?? [];
    expect(marks).toHaveLength(1);
    const same = await endOf(
      pausedSeed({ run: { pausedRounds: 1, progressMarks: marks }, pausedRounds: NO_LIMIT }),
    );
    expect(same.end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(same.last).toContain('cause: paused-too-often');
  });

  it('[PRL-03] the wiring reads paused-rounds from the limits text and gives 3 for a bad line and no limit for a missing one (exceptional)', () => {
    expect(limitOf('- `paused-rounds`: 5. A slot continues one item.')).toBe(5);
    expect(limitOf('- `wip-plan`: 15.')).toBe(NO_LIMIT);
    expect(limitOf('- `paused-rounds`: many.')).toBe(3);
  });
});
