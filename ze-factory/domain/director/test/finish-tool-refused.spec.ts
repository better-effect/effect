import { describe, expect, it } from '@rstest/core';
import { isDirectorSideCause } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';

const CAUSE =
  'gate-tool-fault: clean-room: refused the command line of the agent-director (CleanRoomUsageError: unknown option: --size)';

function seedOf(stderr: string): FinishSeed {
  return {
    state: 'green',
    effects: [{ kind: 'push' }],
    result: { outcome: 'handed-off', releaseReason: 'waiting' },
    rules: [
      { match: ['git', 'rev-list'] },
      { match: ['node', 'clean-room'], output: { code: 2, stderr } },
    ],
  };
}

describe('a gate tool that refuses the command line: unit tests generated from this BDD description: Given a push whose clean-room tool refuses the command line of the agent-director, When the gate ends, Then the run fails with a cause of the agent-director, the model gets no follow-up and no round, and the failure counts for the agent-director only', () => {
  it('[FTR-01] a refusal of the clean-room tool ends the run as failed with a cause of the agent-director, with no follow-up and no gate round (valid)', async () => {
    const seed = seedOf('CleanRoomUsageError: unknown option: --size');
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, {});
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.followUps).toHaveLength(0);
    expect(bench.cell.get().slots[0]?.run?.gateRounds ?? 0).toBe(0);
    expect(isDirectorSideCause(CAUSE)).toBe(true);
    const bodies = bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
    expect(bodies.at(-1)).toContain(`cause: ${CAUSE}`);
  });

  it('[FTR-02] a clean room that fails with another stderr line still sends a follow-up and counts the round (invalid)', async () => {
    const seed = seedOf('clean-room: 3 shared lines');
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, {});
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.cell.get().slots[0]?.run?.gateRounds).toBe(1);
  });
});
