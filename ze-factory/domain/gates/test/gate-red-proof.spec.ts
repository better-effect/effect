import { describe, expect, it } from '@rstest/core';
import { GOOD_PREFLIGHT, gate, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  GRAPH,
  GRAPH_FILE,
  RSTEST_BIN,
  assertion,
  reportOf,
  rerunRule,
  stubError,
} from './support/gate-logs.ts';

import { rstestFixture } from './support/rstest-fixtures.ts';

const BASE = ['node', RSTEST_BIN, 'run', '--reporter=md', '--passWithNoTests=false'];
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

describe('the RED proof: unit tests generated from this BDD description: Given a RED hand-off that expects failures and whose preflight shows none, When the gate runs the changed specs in their packages, Then one RED failure passes it (GRP-01), specs that pass on the stubs fail it (GRP-02), no changed spec fails it (GRP-03), a run with no report is a fault of the runner (GRP-04), a spec that no config runs fails it, also next to a spec that ran (GRP-05, GRP-08), a spec that passes next to a failing spec or is run alone is no finding (GRP-09, GRP-10), a spec that only the e2e config runs is retried with it (GRP-11), a plain reporter output is a fault of the runner (GRP-12), an old case that fails with another error than a stub or an assertion is a finding (GRP-06), an old case that fails with an assertion is accepted but gives no RED failure (GRP-14), and one old case that fails on a stub is the expected failure of a RED that changes existing cases only (GRP-13)', () => {
  it('[GRP-01] changed specs are run in their package and one stub failure passes the gate (valid)', async () => {
    const made = await gate(redRun([rerunRule([INSIDE], 'fail')]));
    expect(made.result.kind).toBe('pass');
    const call = made.s.exec.calls.find((entry) => entry.args[0] === RSTEST_BIN);
    expect(call).toMatchObject({
      args: [RSTEST_BIN, 'run', '--reporter=md', '--passWithNoTests=false', INSIDE],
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

  it('[GRP-08] a spec that no config lists is a follow-up even next to a spec that ran: the run counts one file for two paths and the lone run of the other finds none (invalid)', async () => {
    const lonely = 'tools/test/nosuch.spec.ts';
    const { result, s } = await gate(
      redRun(
        [
          {
            match: [...BASE, 'test/c.spec.ts', 'test/nosuch.spec.ts'],
            output: { code: 1, stdout: rstestFixture('fail-and-no-match.md') },
          },
          {
            match: [...BASE, 'test/nosuch.spec.ts'],
            output: { code: 1, stdout: rstestFixture('no-file-matched.md') },
          },
        ],
        { git: { diff: `tools/test/c.spec.ts\n${lonely}\n` } },
      ),
    );
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(
      `No test config of the package runs ${lonely}. Move the spec where the test target of its package finds it.`,
    );
    expect(s.exec.calls.some((call) => call.args.at(-1) === 'test/nosuch.spec.ts')).toBe(true);
  });

  it('[GRP-09] a changed spec that passes next to a spec that fails is no finding: both files ran (valid)', async () => {
    const { result } = await gate(
      redRun(
        [
          {
            match: [...BASE, 'test/b.spec.ts', 'test/c.spec.ts'],
            output: { code: 1, stdout: rstestFixture('fail-and-pass-in-one-run.md') },
          },
        ],
        { git: { diff: 'tools/test/b.spec.ts\ntools/test/c.spec.ts\n' } },
      ),
    );
    expect(result.kind).toBe('pass');
  });

  it('[GRP-10] a passing spec that the one run did not count is run alone and passes the gate when its lone run counts one file (valid)', async () => {
    const { result } = await gate(
      redRun(
        [
          {
            match: [...BASE, 'test/c.spec.ts', 'test/b.spec.ts'],
            output: { code: 1, stdout: rstestFixture('pass-and-no-match.md') },
          },
          {
            match: [...BASE, 'test/b.spec.ts'],
            output: { code: 0, stdout: rstestFixture('one-file-pass.md') },
          },
          {
            match: [...BASE, 'test/c.spec.ts'],
            output: { code: 1, stdout: rstestFixture('fail-and-pass-in-one-run.md') },
          },
        ],
        { git: { diff: 'tools/test/c.spec.ts\ntools/test/b.spec.ts\n' } },
      ),
    );
    expect(result.kind).toBe('pass');
  });

  it('[GRP-11] a spec of a package with an e2e config that the default config does not run is retried with the e2e config (valid)', async () => {
    const e2e = 'tools/test/x.e2e.spec.ts';
    const { result, s } = await gate(
      redRun(
        [
          {
            match: [...BASE, 'test/x.e2e.spec.ts'],
            output: { code: 1, stdout: rstestFixture('no-file-matched.md') },
          },
          {
            match: [
              BASE[0] ?? '',
              BASE[1] ?? '',
              'run',
              '--reporter=md',
              '--passWithNoTests=false',
              '--config',
              'rstest.e2e.config.ts',
              'test/x.e2e.spec.ts',
            ],
            output: {
              code: 1,
              stdout: rstestFixture('fail-and-pass-in-one-run.md').replace('c.spec', 'x.e2e.spec'),
            },
          },
        ],
        {
          git: { diff: `${e2e}\n` },
          present: ['/work/wt/tools/rstest.e2e.config.ts'],
        },
      ),
    );
    expect(result.kind).toBe('pass');
    expect(s.exec.calls.some((call) => call.args.includes('rstest.e2e.config.ts'))).toBe(true);
  });

  it('[GRP-12] a RED proof whose run prints the plain reporter instead of the md report is a fault of the runner (exceptional)', async () => {
    const { result } = await gate(
      redRun([{ match: BASE, output: { code: 0, stdout: rstestFixture('plain-reporter-pass') } }]),
    );
    expect(result).toMatchObject({ kind: 'failed' });
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-tool-fault: preflight:');
  });

  it('[GRP-06] a changed spec whose failing old case fails with another error than a stub or an assertion is a follow-up that names the old case and the exit (invalid)', async () => {
    const broken = {
      code: 1,
      stdout: reportOf([stubError(INSIDE, '[X-01] old', 'tools/src/a.ts', 'TypeError')]),
    };
    const { result } = await gate(
      redRun([{ match: BASE, output: broken }], {
        git: {
          diff: `${SPEC}\ntools/src/a.ts\n`,
          files: { [`origin/main:${SPEC}`]: "it('[X-01] old', () => {});" },
        },
      }),
    );
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(
      `The existing case [X-01] of ${SPEC} fails with TypeError, which is no stub and no assertion. An old case may fail at RED on a stub of the plan, or on a value that a stub gives, and only then. Fix the change that breaks it.`,
    );
  });

  it('[GRP-13] a RED that changes only existing cases and makes one fail on a stub passes: that case is the expected failure (valid)', async () => {
    const stubbed = {
      code: 1,
      stdout: reportOf([stubError(INSIDE, '[OLD-01] an old case', 'tools/src/a.ts')]),
    };
    const { result } = await gate(
      redRun([{ match: BASE, output: stubbed }], {
        git: {
          diff: `${SPEC}\ntools/src/a.ts\n`,
          files: { [`origin/main:${SPEC}`]: "it('[OLD-01] an old case', () => {});" },
        },
      }),
    );
    expect(result.kind).toBe('pass');
  });

  it('[GRP-14] an old case that fails with an assertion is accepted, but it is no RED failure: with no failing new case the gate still asks for one (invalid)', async () => {
    const valued = { code: 1, stdout: reportOf([assertion(INSIDE, '[OLD-01] an old case')]) };
    const { result } = await gate(
      redRun([{ match: BASE, output: valued }], {
        git: {
          diff: `${SPEC}\n`,
          files: { [`origin/main:${SPEC}`]: "it('[OLD-01] an old case', () => {});" },
        },
      }),
    );
    expect(whyOf(result)).toBe(
      `The RED specs pass on the stubs or fail only in old cases: ${SPEC}. A RED case must fail on a stub of the plan.`,
    );
  });

  it('[GRP-07] a RED run that does not expect failures does not run the proof (valid)', async () => {
    const made = await gate({ input: { state: 'red' }, rules: [], files: { [GRAPH_FILE]: GRAPH } });
    expect(made.s.exec.calls.some((call) => call.args[0] === RSTEST_BIN)).toBe(false);
    expect(GOOD_PREFLIGHT).toContain('affected');
  });
});
