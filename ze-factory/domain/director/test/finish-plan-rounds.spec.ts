import { panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { NO_LIMIT } from '@better-effect/zf-model';
import type { ResultEffect, RoundGate, RunRecord } from '@better-effect/zf-model';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { heldOf } from '../src/finish-common.ts';
import { planCopyOf, roundMarkOf } from '../src/progress.ts';
import {
  finishBench,
  PLAN_BASE_TOOL,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/1.md';
const handoff: readonly ResultEffect[] = [
  { kind: 'edit-issue-body', bodyFile: BODY },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
];
const REFUSED =
  'plan-base-check: 1 listed file changed on main since the plan base 1.\n  src/a.ts (changed in #3)';
const seed: FinishSeed = {
  state: 'plan',
  run: { worktree: null },
  effects: handoff,
  result: { outcome: 'handed-off', releaseReason: 'handoff' },
  rules: [
    {
      match: ['node', '--conditions=@better-effect/source', PLAN_BASE_TOOL],
      output: { code: 1, stdout: REFUSED },
    },
  ],
};

async function rounds(
  bodies: readonly string[],
): Promise<{ readonly bench: FinishBench; readonly kinds: readonly string[] }> {
  const made = finishBench(seed);
  const none = { inputRounds: NO_LIMIT, gateRounds: NO_LIMIT };
  const bench = { ...made, deps: { ...made.deps, rounds: none } };
  const kinds: string[] = [];
  for (const body of bodies) {
    await prepareFiles(bench, seed, { [BODY]: body });
    kinds.push((await runFinish(bench)).kind);
  }
  return { bench, kinds };
}

function runOf(bench: FinishBench): RunRecord {
  const held = heldOf(bench.deps, bench.input.slot);
  if (held === undefined) return panic(new Error('the bench has no run'));
  return held.run;
}

async function markOf(
  bench: FinishBench,
  record: RunRecord,
  gate: RoundGate | undefined,
): Promise<string> {
  const made = await run(
    roundMarkOf(bench.deps, record, {
      cause: 'gate-failed: plan-base',
      lines: ['refused'],
      ...(gate === undefined ? {} : { gate }),
    }),
  );
  return made.kind === 'ok' ? made.value : made.kind;
}

function gateOf(what: string): RoundGate {
  return { name: 'plan-base', findings: [{ what, logs: [], exit: undefined }] };
}

describe('rounds of a plan run: unit tests generated from this BDD description: Given a plan run with no worktree and no limit of rounds, When the plan-base gate refuses it again, Then a changed plan gets another round (FPR-01), the same plan with the same refusal ends the run (FPR-02), the same plan with another refusal gets another round and a missing copy of the plan counts as an empty one (FPR-03), and a run with a worktree is marked by its tree and not by the text of the refusal (FPR-04)', () => {
  it('[FPR-01] a changed plan with the same refusal gets another round (valid)', async () => {
    const { kinds } = await rounds(['Base: 1\n', 'Base: 2\n', 'Base: 3\n']);
    expect(kinds).toStrictEqual(['follow-up', 'follow-up', 'follow-up']);
  });

  it('[FPR-02] the same plan with the same refusal ends the run, and the event says so (invalid)', async () => {
    const { bench, kinds } = await rounds(['Base: 1\n', 'Base: 1\n']);
    expect(kinds).toStrictEqual(['follow-up', 'finished']);
    expect(bench.log.events.map((event) => event.event)).toContain('run-no-progress');
  });

  it('[FPR-03] another refusal of the same plan is a new mark, and a missing copy counts as an empty plan (exceptional)', async () => {
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, { [BODY]: 'Base: 1\n' });
    const record = { ...runOf(bench), worktree: null };
    const first = await markOf(bench, record, gateOf('main is A'));
    expect(await markOf(bench, record, gateOf('main is A'))).toBe(first);
    expect(await markOf(bench, record, gateOf('main is B'))).not.toBe(first);
    const copy = planCopyOf(record.gateRounds + 1);
    await run(bench.files.runs.write(`${SAMPLE_RUN_DIR}/logs`, copy, 'Base: 2\n'));
    expect(await markOf(bench, record, gateOf('main is A'))).not.toBe(first);
    expect(await markOf(bench, record, undefined)).not.toBe(first);
  });

  it('[FPR-04] a run with a worktree has the same mark for two texts of one gate (valid)', async () => {
    const bench = finishBench({ state: 'red', effects: [], result: { outcome: 'completed' } });
    const record = runOf(bench);
    expect(record.worktree).not.toBeNull();
    expect(await markOf(bench, record, gateOf('main is A'))).toBe(
      await markOf(bench, record, gateOf('main is B')),
    );
  });
});
