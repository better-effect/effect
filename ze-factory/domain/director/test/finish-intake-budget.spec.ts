import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { MAX_GATE_ROUNDS, MAX_INPUT_ROUNDS, NO_LIMIT } from '@better-effect/zf-model';
import type { RunRecord } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SELF = ['node', '--conditions=@better-effect/source'];
const DIRTY = 'worker-report: not clean (/work/wt)\n  files not committed: 2\n    a.ts\n    b.ts';
const swap = { kind: 'swap-state-label', from: 'red', to: 'plan', row: 'red-to-plan' } as const;
const handoff = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'red-review',
  row: 'red-handoff-swap-repair',
} as const;

function runOf(bench: FinishBench): RunRecord | undefined {
  return bench.cell.get().slots.find((slot) => slot.slot === bench.input.slot)?.run ?? undefined;
}

async function finished(seed: FinishSeed) {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  const end = await runFinish(bench);
  return { bench, end };
}

const badResult = JSON.stringify({ version: 1, runId: 'x' });

describe('the intake round budget: unit tests generated from this BDD description. Given a run with its own counter of intake refusals and its own counter of gate rounds, When the result file is refused at the intake, Then the intake counter grows, the gate counter stays, and the text names the intake limit (INB-01); When a runner refusal after the intake needs a round, Then the gate counter grows and the intake counter stays (INB-02); When the intake counter is used up, Then the run ends failed with the cause result-invalid although the gate rounds are unused (INB-03); When the gate rounds are used up, Then an intake refusal still gets its follow-up (INB-04); When the stored run has no intake counter, Then it counts from zero (INB-05)', () => {
  it('[INB-01] an intake refusal counts against the intake budget and not against the gate rounds, and the text names the intake limit (valid)', async () => {
    const { bench, end } = await finished({
      state: 'red',
      effects: [],
      resultText: badResult,
      run: { gateRounds: 2 },
    });
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(runOf(bench)?.intakeRounds).toBe(1);
    expect(runOf(bench)?.gateRounds).toBe(2);
    expect(bench.followUps[0]?.lines[0]).toContain(
      `(result round 1 of ${String(MAX_INPUT_ROUNDS)})`,
    );
  });

  it('[INB-02] a refusal of a tree that is not clean counts against the gate rounds and not against the intake budget (valid)', async () => {
    const { bench, end } = await finished({
      state: 'red',
      effects: [handoff],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
      rules: [{ match: SELF, output: { code: 1, stdout: DIRTY } }],
      run: { intakeRounds: 4 },
    });
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(runOf(bench)?.gateRounds).toBe(1);
    expect(runOf(bench)?.intakeRounds).toBe(4);
  });

  it('[INB-03] a used up intake budget ends the run failed with the cause result-invalid, with the gate rounds unused (invalid)', async () => {
    const { bench, end } = await finished({
      state: 'red',
      effects: [],
      resultText: badResult,
      run: { intakeRounds: MAX_INPUT_ROUNDS },
    });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(runOf(bench)?.gateRounds ?? 0).toBe(0);
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[INB-04] used up gate rounds do not stop an intake refusal from getting its follow-up (exceptional)', async () => {
    const { bench, end } = await finished({
      state: 'red',
      effects: [],
      resultText: badResult,
      run: { gateRounds: MAX_GATE_ROUNDS },
    });
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps).toHaveLength(1);
  });

  it('[INB-05] a stored run with no intake counter counts the first refusal as round 1 (exceptional)', async () => {
    const seed: FinishSeed = { state: 'red', effects: [], resultText: badResult };
    const bench = finishBench(seed);
    expect(runOf(bench)?.intakeRounds).toBeUndefined();
    await prepareFiles(bench, seed);
    await runFinish(bench);
    expect(runOf(bench)?.intakeRounds).toBe(1);
  });

  it('[INB-06] a result whose effect list the intake refuses, a push in a plan-gap hand-off, counts against the intake budget (invalid)', async () => {
    const seed: FinishSeed = {
      state: 'red',
      effects: [swap, { kind: 'push' }],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const { bench, end } = await finished(seed);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(runOf(bench)?.intakeRounds).toBe(1);
    expect(runOf(bench)?.gateRounds).toBe(0);
  });

  it('[INB-07] a trace.read path under the main clone is cut to a relative path at the intake and costs no round, and a path outside is refused (valid, invalid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    const written = async (read: readonly string[]) =>
      run(
        bench.files.runs.write(
          SAMPLE_RUN_DIR,
          'result.json',
          JSON.stringify({ ...bench.input.result, trace: { read, offPath: [] } }),
        ),
      );
    await written([`${SAMPLE_MAIN_CLONE}/ai-sdlc/routes/in-plan.md`]);
    expect(await runFinish(bench)).toMatchObject({ kind: 'finished' });
    expect(runOf(bench)?.intakeRounds ?? 0).toBe(0);
    const outside = finishBench(seed);
    await prepareFiles(outside, seed);
    await run(
      outside.files.runs.write(
        SAMPLE_RUN_DIR,
        'result.json',
        JSON.stringify({ ...outside.input.result, trace: { read: ['/etc/passwd'], offPath: [] } }),
      ),
    );
    expect(await runFinish(outside)).toMatchObject({ kind: 'follow-up' });
  });

  async function unlimited(seed: FinishSeed, rounds: number) {
    const made = finishBench(seed);
    const none = { inputRounds: NO_LIMIT, gateRounds: NO_LIMIT };
    const bench = { ...made, deps: { ...made.deps, rounds: none } };
    const kinds: string[] = [];
    for (let round = 0; round < rounds; round += 1) {
      await prepareFiles(bench, seed);
      kinds.push((await runFinish(bench)).kind);
    }
    return { bench, kinds };
  }

  it('[INB-08] with no limit the same refusal on the same tree ends the run at its second time, and the event says so (valid)', async () => {
    const { bench, kinds } = await unlimited(
      { state: 'red', effects: [], resultText: badResult },
      2,
    );
    expect(kinds).toStrictEqual(['follow-up', 'finished']);
    expect(bench.log.events.map((event) => event.event)).toContain('run-no-progress');
  });

  it('[INB-09] with no limit a refusal after any count of rounds gets its follow-up when it is new (exceptional)', async () => {
    const { bench, kinds } = await unlimited(
      {
        state: 'red',
        effects: [],
        resultText: badResult,
        run: { intakeRounds: 90, progressMarks: ['an older round'] },
      },
      1,
    );
    expect(kinds).toStrictEqual(['follow-up']);
    expect(runOf(bench)?.intakeRounds).toBe(91);
    expect(runOf(bench)?.progressMarks).toHaveLength(2);
  });
});
