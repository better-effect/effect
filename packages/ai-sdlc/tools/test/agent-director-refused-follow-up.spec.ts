import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { ResultEffect } from '../agent-director/src/documents.ts';
import { writeRoundFollowUp } from '../agent-director/src/follow-up-write.ts';
import { runFilesOf } from '../agent-director/src/run-files.ts';
import { finishBench, prepareFiles, runFinish } from './support/agent-director/finish-bench.ts';
import type { FinishBench, FinishSeed } from './support/agent-director/finish-bench.ts';
import { fakeFiles } from './support/agent-director/fake-files.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN_DIR,
  sampleOrder,
  sampleRun,
} from './support/agent-director/fixtures.ts';

const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const first: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: 'bodies/0.md',
};
const second: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: 'bodies/1.md',
};

function seedOf(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [first],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    ...patch,
  };
}

async function started(
  seed: FinishSeed,
  bodies: Readonly<Record<string, string>> = {},
): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, bodies);
  return bench;
}

describe('refused follow-up: unit tests generated from this BDD description: Given a result that the finish refuses, an effect that is refused after some effects are done, a worktree that is not clean, or a failed gate, When the finish asks for a follow-up, Then a refusal is asked as the kind refused with the count of effects that are done, a gate stays the kind gate, and the written text says so', () => {
  it('[ADRF-01] a result that does not parse is a refused follow-up with no effect done (invalid)', async () => {
    const bench = await started(seedOf({ resultText: JSON.stringify({ version: 1, runId: 'x' }) }));
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'refused', effectsDone: 0 });
  });

  it('[ADRF-02] the first effect that is refused is a refused follow-up with no effect done (invalid)', async () => {
    const bench = await started(seedOf(), { 'bodies/0.md': `${PLAN_READY} {{issue:nope}}` });
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'refused', effectsDone: 0 });
    expect(bench.followUps[0]?.lines[0]).toContain('effect 0 (comment) was refused');
  });

  it('[ADRF-03] the second effect that is refused is a refused follow-up with one effect done (valid)', async () => {
    const bench = await started(seedOf({ effects: [first, second] }), {
      'bodies/0.md': PLAN_READY,
      'bodies/1.md': `${PLAN_READY} {{issue:nope}}`,
    });
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'refused', effectsDone: 1 });
  });

  it('[ADRF-04] a worktree that is not clean at the release is a refused follow-up (exceptional)', async () => {
    const rules = [
      {
        match: ['node', '--conditions=@better-effect/source'],
        output: {
          code: 1,
          stdout: 'worker-report: not clean (/work/wt)\n  files not committed: 1',
        },
      },
    ];
    const bench = await started(
      seedOf({
        effects: [],
        result: { outcome: 'completed', releaseReason: 'done' },
        rules,
      }),
    );
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.kind).toBe('refused');
  });

  it('[ADRF-05] the writer gives a refused follow-up the text of a refusal and a gate follow-up the text of a gate (valid)', async () => {
    const files = fakeFiles({});
    const order = sampleOrder();
    const runs = runFilesOf(files.runs);
    const record = sampleRun({ gateRounds: 1, runDir: SAMPLE_RUN_DIR });
    const refused = await run(
      writeRoundFollowUp(runs, order, record, {
        kind: 'refused',
        lines: ['effect 1 (comment) was refused: no body.'],
        files: [],
        effectsDone: 1,
      }),
    );
    const gate = await run(
      writeRoundFollowUp(runs, order, record, {
        kind: 'gate',
        lines: ['The gate lint failed: x'],
        files: [{ name: 'log-0', path: '/l.log', what: 'the log' }],
        effectsDone: 0,
      }),
    );
    expect(refused.kind).toBe('ok');
    expect(gate.kind).toBe('ok');
    const texts = Object.values(files.runFiles()).join('\n---\n');
    expect(texts).toContain('Your result was refused: effect 1 (comment) was refused: no body.');
    expect(texts).toContain('The first 1 effects are done');
    expect(texts).toContain('The gate `The gate lint failed: x` failed');
  });
});
