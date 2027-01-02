import { describe, expect, it } from '@rstest/core';
import type { HostRunResult } from '@better-effect/tools-lint-rules/lint-host-run';
import {
  HOSTS,
  completedViolation,
  noDiagnostic,
  ownershipVerdict,
  rejectionProblems,
  syntheticRun,
  violationVerdict,
} from './expectations.ts';
import type { HostName } from './expectations.ts';

describe('lint host verdicts', () => {
  it('[LH-14] [regression] an unrelated failure is not a config rejection', () => {
    const named = "Error: ENOENT: no such file or directory, stat '/repo/does-not-exist.ts'";
    const unrelated = 'Error: no files matched';
    const spawnFailure = 'Error: spawn EAGAIN';
    const problems = (fields: Partial<HostRunResult>) => rejectionProblems('eslint', fields);
    expect(problems({ stderr: named, status: 2 })).toStrictEqual([]);
    expect(problems({ stderr: named, status: 1 })).toStrictEqual(['exit status 1, expected 2']);
    expect(problems({ stderr: unrelated, status: 2 })).toStrictEqual([
      noDiagnostic('eslint', unrelated),
    ]);
    expect(problems({ status: 137 })).toStrictEqual([
      'exit status 137, expected 2',
      noDiagnostic('eslint', '(empty)'),
    ]);
    expect(problems({ status: 128 })).toStrictEqual([
      'exit status 128, expected 2',
      noDiagnostic('eslint', '(empty)'),
    ]);
    expect(problems({ status: 1, stderr: spawnFailure })).toStrictEqual([
      'exit status 1, expected 2',
      noDiagnostic('eslint', spawnFailure),
    ]);
    expect(problems({ stderr: named, status: 2, attempts: 2 })).toStrictEqual([
      'attempts 2, expected 1',
    ]);
  });

  it('[LH-15] a config rejection at a path with spaces is accepted', () => {
    const rejections: Readonly<Record<HostName, Partial<HostRunResult>>> = {
      oxlint: { stdout: 'Failed to parse config /tmp/repo with space/does-not-exist.json' },
      eslint: {
        status: 2,
        stdout:
          "Error: ENOENT: no such file or directory, stat '/tmp/repo with space/does-not-exist.ts'",
      },
    };
    for (const host of HOSTS) {
      expect({ host, problems: rejectionProblems(host, rejections[host]) }).toStrictEqual({
        host,
        problems: [],
      });
    }
  });

  it('[LH-16] findings printed before an engine crash do not prove a completed run', () => {
    const finding = { file: 'export-all.ts', rule: 'no-restricted-syntax' };
    const verdict = (status: number) => {
      const run = { result: syntheticRun({ status }), findings: [finding] };
      return violationVerdict('eslint', run, finding.file, finding.rule);
    };
    expect(verdict(1)).toStrictEqual(completedViolation('eslint'));
    expect(verdict(137)).toStrictEqual({
      host: 'eslint',
      problems: ['exit status 137, expected 1'],
      reported: true,
    });
  });
});

describe('lint host ownership', () => {
  const row = {
    id: 'LH-2044',
    file: 'eval-call.ts',
    title: 'direct eval is reported by its owning tool',
    owner: 'eslint',
    rules: { eslint: 'no-eval' },
  } as const;
  const finding = (rule: string) => ({ file: row.file, rule });
  const run = (status: number, rules: readonly string[]) => ({
    result: syntheticRun({ status }),
    findings: rules.map(finding),
  });

  it('[LH-2044-1] a non-owner report fails and names the host and the rule', () => {
    const byHost = { oxlint: run(1, ['eslint(no-eval)']), eslint: run(1, ['no-eval']) };
    expect(ownershipVerdict(row, byHost).others).toStrictEqual([
      { host: 'oxlint', problems: [], reportedRules: ['eslint(no-eval)'] },
    ]);
  });

  it('[LH-2044-2] [regression] an owner run that crashed does not count as reported', () => {
    const byHost = { oxlint: run(1, []), eslint: run(137, ['no-eval']) };
    expect(ownershipVerdict(row, byHost).owner).toStrictEqual({
      host: 'eslint',
      problems: ['exit status 137, expected 1'],
      reported: true,
    });
  });

  it('[LH-2044-3] a crashed non-owner run does not prove that it reported nothing', () => {
    const byHost = { oxlint: run(137, []), eslint: run(1, ['no-eval']) };
    expect(ownershipVerdict(row, byHost).others).toStrictEqual([
      { host: 'oxlint', problems: ['exit status 137, expected 1'], reportedRules: [] },
    ]);
  });
});
