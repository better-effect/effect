import { describe, expect, it } from '@rstest/core';
import { SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { gatesFor } from '../src/gate-parse.ts';
import { gate, setup, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const TOOL = `${SAMPLE_MAIN_CLONE}/tools/scripts/check-test-ids.ts`;
const COMMAND = [
  'node',
  '--conditions=@better-effect/source',
  TOOL,
  '--changed',
  '--base',
  'origin/main',
];
const OWN =
  'a/test/x.spec.ts:7 be/duplicate-test-id [XY-01] also names the case at b/test/y.spec.ts:3. Give this case [XY-<issue>-<n>]';
const SHARED =
  'rules/r.spec.ts:9 be/duplicate-test-id [XR-1] also names the case at rules/s.spec.ts:3';

function red(output: ExecRule['output'], patch: Setup = {}): Setup {
  const { commands } = setup().input;
  return {
    present: [TOOL],
    rules: [{ match: COMMAND, ...(output === undefined ? {} : { output }) }],
    ...patch,
    input: {
      state: 'red',
      localGates: ['clean-tree', 'has-commits', 'test-ids'],
      commands: { ...commands, redCaseJudge: { sharedIds: ['^rules/'] } },
    },
  };
}

describe('the test-ids gate: unit tests generated from this BDD description: Given a RED branch and the check of the test ids in the main clone, When the runner runs the gates before the hand-in, Then the gate belongs to RED only (GTID-01), a branch with no duplicate passes (GTID-02), each duplicate is one finding with the text of the tool (GTID-03), a spec file with shared ids gives no finding (GTID-04), and a missing tool or a run with no verdict stops nothing (GTID-05)', () => {
  it('[GTID-01] the gate runs at RED after closed-folders, and GREEN has no such gate (valid)', () => {
    const names = ['closed-folders', 'test-ids', 'red-scope'];
    expect(gatesFor('red', names)).toStrictEqual(names);
    expect(gatesFor('green', names)).toStrictEqual(['closed-folders']);
  });

  it('[GTID-02] a branch with no duplicate passes with one light run in the worktree (valid)', async () => {
    const { result, s } = await gate(
      red({ stdout: 'check-test-ids: 2 added test ids, 0 duplicates' }),
    );
    expect(result.kind).toBe('pass');
    const calls = s.exec.calls.filter((call) => call.args.includes(TOOL));
    expect(calls.map(({ heavy, cwd }) => ({ heavy, cwd }))).toStrictEqual([
      { heavy: false, cwd: s.input.worktree },
    ]);
  });

  it('[GTID-03] each duplicate is a finding that holds the line of the tool (invalid)', async () => {
    const second = OWN.replaceAll('XY-01', 'XY-02');
    const { result } = await gate(red({ code: 1, stderr: `${OWN}\n${second}\n` }));
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'test-ids',
      findings: [{ what: OWN }, { what: second }],
    });
  });

  it('[GTID-04] a duplicate in a spec file with shared ids is no finding, and another one beside it still is (valid, invalid)', async () => {
    const shared = await gate(red({ code: 1, stderr: SHARED }));
    expect(shared.result.kind).toBe('pass');
    const both = await gate(red({ code: 1, stderr: `${SHARED}\n${OWN}` }));
    expect(whyOf(both.result)).toContain('[XY-01]');
    expect(whyOf(both.result)).not.toContain('[XR-1]');
  });

  it('[GTID-05] a missing tool, a tool that refuses its input and a crash let the branch go (exceptional)', async () => {
    const runs = [
      red(undefined, { present: [], absent: [TOOL] }),
      red({ code: 2, stderr: 'check-test-ids: unknown argument: --changed' }),
      red({ code: 1, stderr: 'SyntaxError: Unexpected token' }),
    ];
    for (const one of runs) expect((await gate(one)).result.kind).toBe('pass');
  });
});
