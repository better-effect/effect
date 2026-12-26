import { describe, expect, it } from '@rstest/core';
import {
  GREEN_REPOSITORY_COMMAND,
  RED_COVERAGE_COMMAND,
  REPO_CHECKS_COMMAND,
} from '../src/gate-ci-names.ts';
import { gatesFor } from '../src/gate-parse.ts';
import { GREEN_REPOSITORY_EXIT, RED_COVERAGE_EXIT } from '../src/gate-repository.ts';
import { gate, gateNamesOf, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import { assertion, reportOf } from './support/gate-logs.ts';

const FIRST = ['clean-tree', 'has-commits'];
const RED = { state: 'red', localGates: [...FIRST, 'red-coverage'] } as const;
const GREEN = { localGates: [...FIRST, 'green-repository'] } as const;
const CHECKS = { localGates: [...FIRST, 'repo-checks'] } as const;

function failing(
  command: readonly string[],
  sections: Readonly<Record<string, string>>,
): NonNullable<Setup['rules']> {
  const stdout = [
    ...Object.entries(sections).flatMap(([task, text]) => [`> nx run ${task}`, '', text, '']),
    ' NX   Running targets for project tools failed',
    '',
    'Failed tasks:',
    '',
    ...Object.keys(sections).map((task) => `- ${task}`),
  ].join('\n');
  return [{ match: [...command], output: { code: 1, stdout } }];
}

describe('the repository gates: unit tests generated from this BDD description: Given a list of local gates that names red-coverage, green-repository or repo-checks, When the runner runs the gates, Then each gate runs only in its state and with one command (GRPY-01), a new clone comes back with its two places (GRPY-02), a row with no test at RED comes back with its id and the exit of a plan gap (GRPY-03), a failed repository spec comes back with its case and message (GRPY-04), and a command that gives no verdict is a fault of the runner (GRPY-05)', () => {
  it('[GRPY-01] each gate runs only in its own state, before the preflight, with one heavy command (valid)', async () => {
    const names = ['red-coverage', 'green-repository', 'repo-checks', 'preflight'];
    expect(gatesFor('red', names)).toStrictEqual(['preflight', 'red-coverage']);
    expect(gatesFor('green', names)).toStrictEqual([
      'green-repository',
      'repo-checks',
      'preflight',
    ]);
    for (const input of [RED, GREEN, CHECKS]) {
      const { result, s } = await gate({ input });
      expect(result.kind).toBe('pass');
      expect(gateNamesOf(s)).toStrictEqual([input.localGates.at(-1)]);
      expect(s.exec.calls.every((call) => call.heavy === true)).toBe(true);
    }
  });

  it('[GRPY-02] a new clone is a follow-up of GREEN that names both files (invalid)', async () => {
    const clone =
      'Using config from .jscpd.json\nClone found (typescript) [NEW]\n - cli/src/a.ts [1:25 - 11:2] (11 lines, 117 tokens)\n   cli/src/b.ts [1:25 - 11:2]';
    const rules = failing(GREEN_REPOSITORY_COMMAND, { 'tools:jscpd': clone });
    const { result } = await gate({ input: GREEN, rules });
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'green-repository',
      findings: [{ exit: GREEN_REPOSITORY_EXIT }],
    });
    expect(whyOf(result)).toContain('failed task tools:jscpd');
    expect(whyOf(result)).toContain('cli/src/a.ts [1:25 - 11:2]');
    expect(whyOf(result)).toContain('cli/src/b.ts');
  });

  it('[GRPY-03] a row with no test at RED names the row and not the rows that wait, and more than 8 rows are counted (invalid)', async () => {
    const rows = Array.from(
      { length: 10 },
      (_, at) => `core: spec row B-Op-${String(at)} has no test titled [B-Op-${String(at)}]`,
    );
    const text = [
      'core: 1/11 spec rows covered, 0 open, 0 na',
      'warning: wire: spec row B-Old-1 waits for the export lazy',
      ...rows,
    ].join('\n');
    const rules = failing(RED_COVERAGE_COMMAND, { 'tools:behaviour-coverage': text });
    const { result } = await gate({ input: RED, rules });
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'red-coverage',
      findings: [{ exit: RED_COVERAGE_EXIT }],
    });
    expect(whyOf(result)).toContain('B-Op-7');
    expect(whyOf(result)).toContain('and 2 more in the log');
    expect(whyOf(result)).not.toContain('B-Old-1');
    expect(whyOf(result)).not.toContain('spec rows covered');
  });

  it('[GRPY-04] a failed repository spec names the spec, the case and the message (invalid)', async () => {
    const report = reportOf([assertion('test/jobs.spec.ts', '[FF-31] a literal')]);
    const rules = failing(REPO_CHECKS_COMMAND, { 'tools-repo-checks:test': report });
    const { result } = await gate({ input: CHECKS, rules });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'repo-checks' });
    expect(whyOf(result)).toContain('test/jobs.spec.ts: [FF-31] a literal: expected 1 to be 2');
  });

  it('[GRPY-05] a command that ends with no failed task is a fault of the runner (exceptional)', async () => {
    const rules = [
      { match: [...GREEN_REPOSITORY_COMMAND], output: { code: 134, stdout: 'Out of memory' } },
    ];
    const { result } = await gate({ input: GREEN, rules });
    expect(result.kind === 'failed' ? result.cause : result.kind).toContain(
      'gate-tool-fault: green-repository: exited with 134',
    );
  });
});
