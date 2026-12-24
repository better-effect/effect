import { describe, expect, it } from '@rstest/core';
import { GOOD_PREFLIGHT, gate } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  AFFECTED_FILE,
  GRAPH,
  GRAPH_FILE,
  RED_REPO,
  RSTEST_BIN,
  assertion,
  failedTasksFooter,
  reportOf,
} from './support/gate-logs.ts';
import { rstestFixture } from './support/rstest-fixtures.ts';

const FAILED_AFFECTED = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
const SCRIPTS = RED_REPO.slice(0, RED_REPO.lastIndexOf('/'));
const NEW_SPECS = [
  `${SCRIPTS}/lint-api-boolean-is-prefix.spec.ts`,
  `${SCRIPTS}/lint-api-bytes-are-uint8array.spec.ts`,
];
const OLD_SPEC = `${SCRIPTS}/lint-api-no-bare-unknown.spec.ts`;
const LLMS_SPEC = `${SCRIPTS}/llms.spec.ts`;
const ALONE = [
  'scripts/test/lint-api-boolean-is-prefix.spec.ts',
  'scripts/test/lint-api-bytes-are-uint8array.spec.ts',
  'scripts/test/lint-api-no-bare-unknown.spec.ts',
  'scripts/test/llms.spec.ts',
];
const SUPPORT = `${SCRIPTS}/support/lint-api-sources.ts`;

function realRed(diff: readonly string[], main: Readonly<Record<string, string>>): Setup {
  const log = `${rstestFixture('red-2170-trimmed.md')}${failedTasksFooter(['tools:test-lint-api'])}`;
  const files = Object.fromEntries(
    Object.entries(main).map(([spec, text]) => [`origin/main:${spec}`, text]),
  );
  return {
    input: { state: 'red', expectedRedFailures: true },
    rules: [{ match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } }],
    files: { [GRAPH_FILE]: GRAPH, [AFFECTED_FILE]: log },
    git: { diff: `${diff.join('\n')}\n`, files },
  };
}

const MAIN = {
  [OLD_SPEC]: "it('[NB-14] the rule runs in the default rules (invalid)', () => {});",
  [LLMS_SPEC]: "it('[LL-03] one release has one valid version (valid and invalid)', () => {});",
};
const FULL_DIFF = [...NEW_SPECS, OLD_SPEC, LLMS_SPEC, SUPPORT];

describe('the RED gate on the real RED report of issue 2170: unit tests generated from this BDD description: Given the trimmed md report that rstest 0.12.6 printed for the RED of issue 2170, with two spec files that fail while they load on a stub, one old case that fails on an assertion with the value of a stub, one old case beyond the details that fails on a stub, and one new case, When the group affected is judged, Then the specs that fail on a stub at load count as RED (GRR-01), the old cases that fail on a value are accepted and named (GRR-01), a support file that is not in the diff makes the load failures findings (GRR-02), and a RED that did not set expectedRedFailures gets the follow-up of the outside specs (GRR-03)', () => {
  it('[GRR-01] the stub failures at load and the old cases of the real RED pass the gate and the notes name them (valid)', async () => {
    const { result } = await gate(realRed(FULL_DIFF, MAIN));
    expect(result).toStrictEqual({
      kind: 'pass',
      head: result.kind === 'pass' ? result.head : '',
      notes: [
        'existing cases that fail on a stub at RED: [LL-03]',
        'existing cases that fail at RED on a value, accepted because expectedRedFailures is true: [NB-14]',
        `RED specs that hit a stub of the change while they load: ${NEW_SPECS.join(', ')}`,
      ],
    });
  });

  it('[GRR-02] when the support file that holds the stub is not part of the change, the load failures are findings (invalid)', async () => {
    const { result } = await gate(
      realRed(
        FULL_DIFF.filter((file) => file !== SUPPORT),
        MAIN,
      ),
    );
    expect(result.kind).toBe('follow-up');
    expect(result.kind === 'follow-up' ? result.findings.length : 0).toBeGreaterThan(0);
  });

  it('[GRR-03] a RED that does not set expectedRedFailures gets the follow-up of the failing specs (exceptional)', async () => {
    const setup = realRed(FULL_DIFF, MAIN);
    const { result } = await gate({
      ...setup,
      input: { state: 'red', expectedRedFailures: false },
      rules: [
        {
          match: ['node', RSTEST_BIN],
          output: {
            code: 1,
            stdout: reportOf(
              ALONE.map((spec) => assertion(spec)),
              { failedFiles: ALONE.length },
            ),
          },
        },
        ...(setup.rules ?? []),
      ],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });
});
