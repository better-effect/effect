import { describe, expect, it } from '@rstest/core';
import type { ExecInput } from '@better-effect/zf-ports';
import { gatesFor, gatesLeftOut, gatesOf } from '../src/gate-parse.ts';
import {
  GOOD_PREFLIGHT,
  RUNNER,
  gate,
  gateNamesOf,
  setup,
  again,
  taskGraphText,
  whyOf,
} from './support/gate-bench.ts';
import type { Made, Setup } from './support/gate-bench.ts';
import {
  GRAPH,
  GRAPH_FILE,
  RSTEST_BIN,
  assertion,
  loadError,
  passReportOf,
  reportOf,
  rerunRule,
  stubError,
  timeout,
} from './support/gate-logs.ts';

const BASE = ['node', RSTEST_BIN, 'run', '--reporter=md', '--passWithNoTests=false'];
const SPEC = 'tools/test/a.spec.ts';
const INSIDE = 'test/a.spec.ts';
const E2E = 'tools/test/x.e2e.spec.ts';
const E2E_INSIDE = 'test/x.e2e.spec.ts';
const E2E_FILE = '/work/wt/tools/rstest.e2e.config.ts';
const RED_LOCAL = [
  'clean-tree',
  'has-commits',
  'remote-moved',
  'red-scope',
  'clean-room',
  'vocabulary',
  'red-proof',
  'red-lint-types',
];
const NO_SPEC =
  'expectedRedFailures is true, but the RED commits change no spec file. Add the RED specs, or write the result with expectedRedFailures false.';

function redOwn(rules: NonNullable<Setup['rules']>, more: Partial<Setup> = {}): Setup {
  return {
    rules,
    files: { [GRAPH_FILE]: GRAPH },
    git: { diff: `${SPEC}\ntools/src/a.ts\n` },
    ...more,
    input: { state: 'red', expectedRedFailures: true, localGates: RED_LOCAL, ...more.input },
  };
}

function rstestCalls(made: Made): readonly ExecInput[] {
  return made.exec.calls.filter((call) => call.args[0] === RSTEST_BIN);
}

function graphOrBuildCalls(made: Made): readonly ExecInput[] {
  return made.exec.calls.filter((call) =>
    call.args.some((arg) => arg === 'test,e2e' || arg === 'build' || arg.startsWith('--graph')),
  );
}

function preflightRan(made: Made): boolean {
  return made.exec.calls.some((call) => call.command === 'pnpm' && call.args[0] === 'preflight');
}

describe('the gate red-proof: unit tests generated from this BDD description: Given a RED hand-off and a config whose red list holds red-proof in place of the preflight, When the runner runs the gates of red, Then red-proof runs only the changed specs on the short heavy lane with no token and no preflight, and one proper failure passes it (GRO-01), an e2e spec of a package with an e2e config runs with that config at once (GRO-02), a spec that passes, a spec that does not load, a case that times out and no spec at all are findings of red-proof (GRO-03 to GRO-06), rstest that cannot start, a run that ends at its limit and a worker that does not start are faults of the runner and no finding (GRO-07 to GRO-09), with no key the red run is the run of today with the proof inside the preflight (GRO-10), a RED that expects no failure needs its changed specs to pass (GRO-11), a spec path with a sign outside the safe set is a finding and runs nothing (GRO-12), a list with the preflight and red-proof runs the proof once (GRO-13), a pass of red-proof is reused for the same head (GRO-14), and an old case of a changed spec that fails on a stub of the change is the expected failure (GRO-15)', () => {
  it('[GRO-01] a red run with red-proof runs no preflight, runs the changed spec on the short lane with no token, and passes on one stub failure (valid)', async () => {
    const made = await gate(redOwn([rerunRule([INSIDE], 'fail')]));
    expect(made.result.kind).toBe('pass');
    expect(preflightRan(made.s)).toBe(false);
    expect(gatesFor('red', RED_LOCAL)).toStrictEqual(RED_LOCAL);
    expect(gatesLeftOut('red', RED_LOCAL)).toStrictEqual(['preflight']);
    const [call] = rstestCalls(made.s);
    expect(call).toMatchObject({
      args: [RSTEST_BIN, 'run', '--reporter=md', '--passWithNoTests=false', INSIDE],
      cwd: '/work/wt/tools',
      heavy: true,
      gate: 'red-proof',
      follows: false,
    });
    expect(call?.env?.['GH_TOKEN']).toBeUndefined();
    expect(call?.env?.['GITHUB_TOKEN']).toBeUndefined();
    expect(gateNamesOf(made.s)).toStrictEqual([
      'red-scope',
      'clean-room',
      'vocabulary',
      'red-proof-graph',
      'red-proof-1',
      'red-lint-types',
    ]);
  });

  it('[GRO-02] an e2e spec of a package with an e2e config runs with that config in its own command, next to the plain spec (valid)', async () => {
    const e2eRun = [...BASE, '--config', 'rstest.e2e.config.ts', E2E_INSIDE];
    const made = await gate(
      redOwn(
        [
          { match: e2eRun, output: { code: 1, stdout: reportOf([assertion(E2E_INSIDE)]) } },
          { match: [...BASE, INSIDE], output: { code: 0, stdout: passReportOf([INSIDE]) } },
        ],
        { git: { diff: `${SPEC}\n${E2E}\n` }, present: [E2E_FILE] },
      ),
    );
    expect(made.result.kind).toBe('pass');
    expect(rstestCalls(made.s).map((call) => call.args.slice(4))).toStrictEqual([
      [INSIDE],
      ['--config', 'rstest.e2e.config.ts', E2E_INSIDE],
    ]);
  });

  it('[GRO-03] a changed spec that passes on the stubs is a finding of red-proof (invalid)', async () => {
    const { result } = await gate(redOwn([rerunRule([INSIDE], 'pass')]));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    expect(whyOf(result)).toBe(
      `The RED specs pass on the stubs or fail only in old cases: ${SPEC}. A RED case must fail on a stub of the plan.`,
    );
  });

  it('[GRO-04] a changed spec that does not load, for a compile error or a broken import, is a finding of red-proof (invalid)', async () => {
    const broken = { code: 1, stdout: reportOf([loadError(INSIDE)]) };
    const { result } = await gate(redOwn([{ match: BASE, output: broken }]));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    expect(whyOf(result)).toContain(`The RED spec ${SPEC} does not load: Cannot find module`);
    expect(whyOf(result)).toContain('A compile error or a broken import is no RED failure.');
  });

  it('[GRO-05] RED commits that change no spec are a finding of red-proof and run no rstest (invalid)', async () => {
    const made = await gate(redOwn([], { git: { diff: 'tools/src/a.ts\n' } }));
    expect(made.result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    expect(whyOf(made.result)).toBe(NO_SPEC);
    expect(rstestCalls(made.s)).toStrictEqual([]);
  });

  it('[GRO-06] a new case that times out is a finding of red-proof, not a RED failure (invalid)', async () => {
    const slow = { code: 1, stdout: reportOf([timeout(INSIDE, '[T-01] waits')]) };
    const { result } = await gate(redOwn([{ match: BASE, output: slow }]));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    expect(whyOf(result)).toBe(
      `The RED case [T-01] waits of ${SPEC} timed out. A timeout is no RED failure: a RED case must fail fast on a stub of the plan or on an assertion.`,
    );
  });

  it('[GRO-07] rstest that cannot start is a fault of the runner under red-proof, not a finding (exceptional)', async () => {
    const { result } = await gate(redOwn([{ match: BASE, error: 'not-installed' }]));
    expect(result).toMatchObject({ kind: 'failed' });
    expect(result.kind === 'failed' ? result.cause : '').toContain(
      'gate-tool-fault: red-proof: the RED specs could not run',
    );
  });

  it('[GRO-08] a spec run that ends at its time limit is a fault of the runner under red-proof (exceptional)', async () => {
    const { result } = await gate(redOwn([{ match: BASE, error: 'timeout' }]));
    expect(result).toMatchObject({ kind: 'failed' });
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-tool-fault: red-proof:');
  });

  it('[GRO-09] a worker that does not start is a fault of the runner, not a timeout of the case (exceptional)', async () => {
    const stuck = timeout(INSIDE, '[T-02] waits');
    const late = { ...stuck, message: 'Worker did not start within 60000ms' };
    const { result } = await gate(
      redOwn([{ match: BASE, output: { code: 1, stdout: reportOf([late]) } }]),
    );
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: red-proof: the rstest worker of ${SPEC} did not start`,
    });
  });

  it('[GRO-10] with no localGates key a red run runs the gates of today: the preflight, and the proof inside it on the long lane (exceptional)', async () => {
    const graph = taskGraphText({ test: 'rstest run' }, { 'tools:test': ['core:build'] });
    const own = redOwn([
      { match: ['pnpm', 'nx', 'run-many', '-t', 'test,e2e'], output: { stdout: graph } },
      rerunRule([INSIDE], 'fail'),
    ]);
    const made = await gate({
      ...own,
      input: { state: 'red', expectedRedFailures: true },
    });
    expect(made.result.kind).toBe('pass');
    expect(gatesFor('red', undefined)).toStrictEqual(gatesOf('red'));
    expect(gatesOf('red')).not.toContain('red-proof');
    expect(gatesLeftOut('red', undefined)).toStrictEqual([]);
    expect(preflightRan(made.s)).toBe(true);
    const calls = rstestCalls(made.s);
    expect(calls).toHaveLength(1);
    expect(calls.every((call) => call.gate === 'preflight' && call.follows === true)).toBe(true);
    expect(graphOrBuildCalls(made.s)).toStrictEqual([]);
    expect(GOOD_PREFLIGHT).toContain('affected');
  });

  it('[GRO-11] a RED that expects no failure passes when its changed specs pass and gets the flag hint when one fails (valid, invalid)', async () => {
    const quiet = { expectedRedFailures: false };
    const passed = await gate(redOwn([rerunRule([INSIDE], 'pass')], { input: quiet }));
    expect(passed.result.kind).toBe('pass');
    const failed = await gate(redOwn([rerunRule([INSIDE], 'fail')], { input: quiet }));
    expect(failed.result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    expect(whyOf(failed.result)).toBe(
      `The specs that the RED commits change fail: ${SPEC}. Set \`expectedRedFailures\` to true in the result when these failures are your RED cases.`,
    );
    const none = await gate(redOwn([], { input: quiet, git: { diff: 'tools/src/a.ts\n' } }));
    expect(none.result.kind).toBe('pass');
  });

  it('[GRO-12] a spec path that starts with a dash or holds a space is a finding and runs no rstest (invalid)', async () => {
    const made = await gate(
      redOwn([rerunRule([INSIDE], 'fail')], {
        git: { diff: 'tools/test/--config.spec.ts\ntools/test/a b.spec.ts\n' },
      }),
    );
    expect(made.result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    expect(whyOf(made.result)).toContain('tools/test/--config.spec.ts, tools/test/a b.spec.ts');
    expect(rstestCalls(made.s)).toStrictEqual([]);
  });

  it('[GRO-13] a red list with the preflight and red-proof runs the RED proof once, in red-proof (valid)', async () => {
    const both = [...RED_LOCAL, 'preflight'];
    const made = await gate(redOwn([rerunRule([INSIDE], 'fail')], { input: { localGates: both } }));
    expect(made.result.kind).toBe('pass');
    expect(preflightRan(made.s)).toBe(true);
    expect(rstestCalls(made.s).map((call) => call.gate)).toStrictEqual(['red-proof']);
  });

  it('[GRO-14] a pass of red-proof is kept and the next round on the same head runs no spec again (valid)', async () => {
    const made = setup(redOwn([rerunRule([INSIDE], 'fail')], { runner: RUNNER }));
    expect((await again(made)).kind).toBe('pass');
    expect((await again(made)).kind).toBe('pass');
    expect(rstestCalls(made)).toHaveLength(1);
    expect(made.log.events.some((event) => event.event === 'gate-pass-reused')).toBe(true);
  });

  it('[GRO-15] an old case of a changed spec that fails on a stub of the change is the expected RED failure of red-proof (valid)', async () => {
    const stubbed = {
      code: 1,
      stdout: reportOf([stubError(INSIDE, '[OLD-02] an old case', 'tools/src/a.ts')]),
    };
    const { result } = await gate(
      redOwn([{ match: BASE, output: stubbed }], {
        git: {
          diff: `${SPEC}\ntools/src/a.ts\n`,
          files: { [`origin/main:${SPEC}`]: "it('[OLD-02] an old case', () => {});" },
        },
      }),
    );
    expect(result.kind).toBe('pass');
  });
});
