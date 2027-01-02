import { beforeAll, describe, expect, it } from '@rstest/core';
import { hostRunProblems } from '@better-effect/tools-lint-rules/lint-host-run';
import {
  CLEAN_RUN,
  CONFIG_REJECTION,
  FOLDERS,
  HOSTS,
  blockingFindings,
  completedViolation,
  expectRowReported,
  fixturesRoot,
  key,
  loadRuns,
  runFor,
  runHost,
  violationVerdict,
} from './expectations.ts';
import type { HostName } from './expectations.ts';

describe('lint hosts', () => {
  beforeAll(async () => {
    await loadRuns(HOSTS, FOLDERS);
  });

  it('[LH-1791-test] [regression] a devDependency import in the package test folder is not reported', () => {
    const { findings } = runFor(key('eslint', 'violations'));
    expect(findings.filter((finding) => finding.file === 'dev-dependency.ts')).toStrictEqual([]);
  });

  it('[LH-1798-06] [regression] the exempt files keep their default export without a finding', async () => {
    const targets = [
      'packages/lint/src/lint.plugin.ts',
      'tools/lint-local/local.plugin.ts',
      'packages/lint/rslib.config.ts',
      'tools/rstest.config.ts',
    ];
    for (const target of targets) {
      const { result, findings } = await runHost('eslint', target);
      expect({
        target,
        problems: hostRunProblems(result, CLEAN_RUN),
        findings: findings.filter((finding) => finding.rule === 'import/no-default-export'),
      }).toStrictEqual({ target, problems: [], findings: [] });
    }
  });

  it('[LH-1798-07] [regression] a console call outside package source is not reported', async () => {
    const { result, findings } = await runHost('eslint', 'packages/cli/scripts/dist-scan-gate.ts');
    expect({
      problems: hostRunProblems(result, CLEAN_RUN),
      findings: findings.filter((finding) => finding.rule === 'no-console'),
    }).toStrictEqual({ problems: [], findings: [] });
  });

  it('[LH-1800-02] [regression] a key that an index signature covers is not reported', async () => {
    const { findings } = await runHost('eslint', `${fixturesRoot}/clean/index-signature-access.ts`);
    expect(
      findings.filter((finding) => finding.rule === '@typescript-eslint/dot-notation'),
    ).toStrictEqual([]);
  });

  it('[LH-13] [regression] string-typed handler of setTimeout is reported by ESLint only', () => {
    expectRowReported({
      id: 'LH-13',
      file: 'implied-eval-variable.ts',
      title: 'string-typed handler of setTimeout is reported by ESLint only',
      owner: 'eslint',
      rules: {
        oxlint: 'typescript(no-implied-eval)',
        eslint: '@typescript-eslint/no-implied-eval',
      },
    });
  });

  it('[LH-1782-04] [regression] a switch on a kind without a default is an error in oxlint', async () => {
    const file = 'nonexhaustive-kind-switch.ts';
    const run = await runHost('oxlint', `${fixturesRoot}/violations/${file}`);
    const verdict = violationVerdict(
      'oxlint',
      run,
      file,
      '@better-effect(no-nonexhaustive-switch)',
    );
    expect(verdict).toStrictEqual(completedViolation('oxlint'));
  });

  it('[LH-07][regression] code that follows the rules passes every host', () => {
    for (const host of HOSTS) {
      const { result, findings: all } = runFor(key(host, 'clean'));
      const findings = blockingFindings(all);
      expect({ host, problems: hostRunProblems(result, CLEAN_RUN), findings }).toStrictEqual({
        host,
        problems: [],
        findings: [],
      });
    }
  });

  it('[LH-08] a host that cannot load its config fails loudly', async () => {
    const missing: Record<HostName, readonly string[]> = {
      oxlint: ['-c', 'does-not-exist.json'],
      eslint: ['--config', 'does-not-exist.ts'],
    };
    for (const host of HOSTS) {
      const { result } = await runHost(host, `${fixturesRoot}/clean`, missing[host]);
      expect({ host, problems: hostRunProblems(result, CONFIG_REJECTION[host]) }).toStrictEqual({
        host,
        problems: [],
      });
    }
  });
});
