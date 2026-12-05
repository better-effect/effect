import { describe, expect, it } from '@rstest/core';
import type { HostRunResult } from '../../scripts/lint-host-run.ts';
import {
  HOSTS,
  completedViolation,
  noDiagnostic,
  rejectionProblems,
  syntheticRun,
  violationVerdict,
} from './support/host-run.ts';
import type { HostName } from './support/host-run.ts';

describe('lint host verdicts', () => {
  it('[LH-14] a wrapped engine crash or an unrelated failure is not a config rejection', () => {
    const named = 'Error: config file not found: /repo/does-not-exist.ts';
    const unrelated = 'Error: no files matched';
    const spawnFailure = 'rslint: Go spawn/runtime error: spawn EAGAIN';
    const problems = (fields: Partial<HostRunResult>) => rejectionProblems('rslint', fields);
    expect(problems({ stderr: named })).toEqual([]);
    expect(problems({ stderr: named, status: 137 })).toEqual(['exit status 137, expected 1']);
    expect(problems({ stderr: unrelated })).toEqual([noDiagnostic('rslint', unrelated)]);
    expect(problems({ status: 137 })).toEqual([
      'exit status 137, expected 1',
      noDiagnostic('rslint', '(empty)'),
    ]);
    expect(problems({ status: 128 })).toEqual([
      'exit status 128, expected 1',
      noDiagnostic('rslint', '(empty)'),
    ]);
    expect(problems({ status: 2, stderr: spawnFailure })).toEqual([
      'exit status 2, expected 1',
      noDiagnostic('rslint', spawnFailure),
    ]);
    expect(problems({ stderr: named, attempts: 2 })).toEqual(['attempts 2, expected 1']);
  });

  it('[LH-15] a config rejection at a path with spaces is accepted', () => {
    const rejections: Readonly<Record<HostName, Partial<HostRunResult>>> = {
      oxlint: { stdout: 'Failed to parse config /tmp/repo with space/does-not-exist.json' },
      rslint: { stdout: 'Error: config file not found: /tmp/repo with space/does-not-exist.ts' },
      eslint: {
        status: 2,
        stdout:
          "Error: ENOENT: no such file or directory, stat '/tmp/repo with space/does-not-exist.ts'",
      },
    };
    for (const host of HOSTS) {
      expect({ host, problems: rejectionProblems(host, rejections[host]) }).toEqual({
        host,
        problems: [],
      });
    }
  });

  it('[LH-16] findings printed before an engine crash do not prove a completed run', () => {
    const finding = { file: 'export-all.ts', rule: 'no-restricted-syntax' };
    const verdict = (status: number) => {
      const run = { result: syntheticRun({ status }), findings: [finding] };
      return violationVerdict('rslint', run, finding.file, finding.rule);
    };
    expect(verdict(1)).toEqual(completedViolation('rslint'));
    expect(verdict(137)).toEqual({
      host: 'rslint',
      problems: ['exit status 137, expected 1'],
      reported: true,
    });
  });
});
