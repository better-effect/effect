import { describe, expect, it } from '@rstest/core';
import { isDirectorSideCause } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const REFUSAL = 'unknown option: --size';

function seedOf(run: FinishSeed['run'] = {}): FinishSeed {
  return {
    state: 'green',
    effects: [{ kind: 'push' }],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [
      { match: ['git', 'rev-list'] },
      { match: ['node', 'clean-room'], output: { code: 1, stdout: REFUSAL } },
    ],
    run,
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, {});
  return bench;
}

function runOf(bench: FinishBench) {
  return bench.cell.get().slots[0]?.run;
}

describe('a gate tool that refuses the command line: unit tests generated from this BDD description: Given a push whose gate tool refuses the command line of the agent-director, When the gate fails, Then the first refusal of a gate is a free round that is written once in the run and keeps the count of rounds, the second refusal of the same gate counts as any gate failure, and a refusal after the rounds are used up fails the run with a cause that is the fault of the agent-director', () => {
  it('[FTR-01] the first refusal of the clean room gate sends a free follow-up, keeps gateRounds at 0 and writes the gate into freeGates (valid)', async () => {
    const bench = await started(seedOf());
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps).toHaveLength(1);
    expect(bench.followUps[0]).toMatchObject({ kind: 'gate', free: true });
    expect(bench.followUps[0]?.lines[0]).toContain('merge origin/main into your branch');
    expect(runOf(bench)?.gateRounds).toBe(0);
    expect(runOf(bench)?.freeGates).toStrictEqual(['clean-room']);
    expect(bench.git.pushes).toHaveLength(0);
  });

  it('[FTR-02] a second refusal of the same gate in the same run counts as a round and is no free round (invalid)', async () => {
    const bench = await started(seedOf({ freeGates: ['clean-room'] }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'gate', free: false });
    expect(runOf(bench)?.gateRounds).toBe(1);
    expect(runOf(bench)?.freeGates).toStrictEqual(['clean-room']);
  });

  it('[FTR-03] a free round is given also when the three rounds are used up, and a second refusal then ends the run with a cause of the agent-director (exceptional)', async () => {
    const first = await started(seedOf({ gateRounds: 3 }));
    expect(await runFinish(first)).toMatchObject({ kind: 'follow-up' });
    expect(runOf(first)?.gateRounds).toBe(3);
    const last = await started(seedOf({ gateRounds: 3, freeGates: ['clean-room'] }));
    const end = await runFinish(last);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    const cause =
      'gate-failed: gate-output: clean-room refused the command line of the agent-director';
    expect(isDirectorSideCause(cause)).toBe(true);
    const bodies = last.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
    expect(bodies.at(-1)).toContain(`cause: ${cause}`);
  });

  it('[FTR-04] a gate that fails with another text counts the round as before and writes no freeGates (valid)', async () => {
    const seed: FinishSeed = {
      ...seedOf(),
      rules: [
        { match: ['git', 'rev-list'] },
        {
          match: ['node', 'clean-room'],
          output: { code: 1, stdout: 'clean-room: 3 shared lines' },
        },
      ],
    };
    const bench = await started(seed);
    await runFinish(bench);
    expect(bench.followUps[0]).toMatchObject({ kind: 'gate', free: false });
    expect(runOf(bench)?.gateRounds).toBe(1);
    expect(runOf(bench)?.freeGates).toBeUndefined();
  });
});
