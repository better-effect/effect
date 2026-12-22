import { describe, expect, it } from '@rstest/core';
import { GOOD_PREFLIGHT, gate, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import { GRAPH, GRAPH_FILE, RSTEST_BIN, rerunRule } from './support/gate-logs.ts';

const SPEC = 'tools/test/a.spec.ts';
const INSIDE = 'test/a.spec.ts';

function redRun(rule: NonNullable<Setup['rules']>, more: Partial<Setup> = {}): Setup {
  return {
    input: { state: 'red', expectedRedFailures: true },
    rules: rule,
    files: { [GRAPH_FILE]: GRAPH },
    git: { diff: `${SPEC}\ntools/src/a.ts\n` },
    ...more,
  };
}

describe('the RED proof: unit tests generated from this BDD description: Given a RED hand-off that expects failures and whose preflight shows none, When the gate runs the changed specs in their packages, Then one RED failure passes it (GRP-01), specs that pass on the stubs fail it (GRP-02), no changed spec fails it (GRP-03), a run with no report is a fault of the runner (GRP-04), a spec that no config runs fails it, also next to a spec that fails (GRP-05, GRP-08) and only old cases that fail give no RED failure (GRP-06)', () => {
  it('[GRP-01] changed specs are run in their package and one stub failure passes the gate (valid)', async () => {
    const made = await gate(redRun([rerunRule([INSIDE], 'fail')]));
    expect(made.result.kind).toBe('pass');
    const call = made.s.exec.calls.find((entry) => entry.args[0] === RSTEST_BIN);
    expect(call).toMatchObject({
      args: [RSTEST_BIN, 'run', '--passWithNoTests=false', INSIDE],
      cwd: '/work/wt/tools',
      heavy: true,
    });
  });

  it('[GRP-02] changed specs that pass on the stubs are a follow-up (invalid)', async () => {
    const { result } = await gate(redRun([rerunRule([INSIDE], 'pass')]));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(
      `The RED specs pass on the stubs or fail only in old cases: ${SPEC}. A RED case must fail on a stub of the plan.`,
    );
  });

  it('[GRP-03] no changed spec file is a follow-up (invalid)', async () => {
    const { result } = await gate(redRun([], { git: { diff: 'tools/src/a.ts\n' } }));
    expect(whyOf(result)).toBe(
      'expectedRedFailures is true, but the RED commits change no spec file. Add the RED specs, or write the result with expectedRedFailures false.',
    );
  });

  it('[GRP-04] a RED proof that prints no report is a fault of the runner (exceptional)', async () => {
    const { result } = await gate(
      redRun([{ match: ['node', RSTEST_BIN], output: { code: 0, stdout: '' } }]),
    );
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: preflight: the RED specs could not run: printed no complete report for ${INSIDE}`,
    });
  });

  it('[GRP-05] a spec that no test config runs is a follow-up (invalid)', async () => {
    const { result } = await gate(redRun([rerunRule([INSIDE], 'empty')]));
    expect(whyOf(result)).toBe(
      `No test config of the package runs ${SPEC}. Move the spec where the test target of its package finds it.`,
    );
  });

  it('[GRP-08] a spec that no config lists cannot pass the gate unrun: another spec with a RED failure does not carry it (invalid)', async () => {
    const other = 'tools/test/b.spec.ts';
    const { result, s } = await gate(
      redRun([rerunRule([INSIDE], 'fail')], {
        git: { diff: `${SPEC}\n${other}\ntools/src/a.ts\n` },
      }),
    );
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(
      `No test config of the package runs ${other}. Move the spec where the test target of its package finds it.`,
    );
    const call = s.exec.calls.find((entry) => entry.args[0] === RSTEST_BIN);
    expect(call?.args).toContain('test/b.spec.ts');
  });

  it('[GRP-06] changed specs whose only failures are old cases are a follow-up: no RED failure (invalid)', async () => {
    const { result } = await gate(
      redRun([rerunRule([INSIDE], 'fail')], {
        git: {
          diff: `${SPEC}\n`,
          files: { [`origin/main:${SPEC}`]: "it('[X-01] old', () => {});" },
        },
      }),
    );
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GRP-07] a RED run that does not expect failures does not run the proof (valid)', async () => {
    const made = await gate({ input: { state: 'red' }, rules: [], files: { [GRAPH_FILE]: GRAPH } });
    expect(made.s.exec.calls.some((call) => call.args[0] === RSTEST_BIN)).toBe(false);
    expect(GOOD_PREFLIGHT).toContain('affected');
  });
});
