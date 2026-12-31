import { beforeAll, describe, expect, it } from '@rstest/core';
import { hostRunProblems } from '../../../scripts/lint-host-run.ts';
import {
  CLEAN_RUN,
  CONFIG_REJECTION,
  FOLDERS,
  HOSTS,
  blockingFindings,
  completedViolation,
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
    expect(findings.filter((finding) => finding.file === 'dev-dependency.ts')).toEqual([]);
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
      }).toEqual({ target, problems: [], findings: [] });
    }
  });

  it('[LH-1798-07] [regression] a console call outside package source is not reported', async () => {
    const { result, findings } = await runHost('eslint', 'packages/cli/scripts/dist-scan-gate.ts');
    expect({
      problems: hostRunProblems(result, CLEAN_RUN),
      findings: findings.filter((finding) => finding.rule === 'no-console'),
    }).toEqual({ problems: [], findings: [] });
  });

  it('[LH-1800-02] [regression] a key that an index signature covers is not reported', async () => {
    const { findings } = await runHost('eslint', `${fixturesRoot}/clean/index-signature-access.ts`);
    expect(
      findings.filter((finding) => finding.rule === '@typescript-eslint/dot-notation'),
    ).toEqual([]);
  });

  it('[LH-13] string-typed handler of setTimeout is reported by ESLint only', () => {
    const file = 'implied-eval-variable.ts';
    const rule = '@typescript-eslint/no-implied-eval';
    expect(violationVerdict('eslint', runFor(key('eslint', 'violations')), file, rule)).toEqual(
      completedViolation('eslint'),
    );
    expect(violationVerdict('oxlint', runFor(key('oxlint', 'violations')), file, rule)).toEqual({
      host: 'oxlint',
      problems: [],
      reported: false,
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
    expect(verdict).toEqual(completedViolation('oxlint'));
  });

  it('[LH-07][regression] code that follows the rules passes every host', () => {
    for (const host of HOSTS) {
      const { result, findings: all } = runFor(key(host, 'clean'));
      const findings = blockingFindings(all);
      expect({ host, problems: hostRunProblems(result, CLEAN_RUN), findings }).toEqual({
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
      expect({ host, problems: hostRunProblems(result, CONFIG_REJECTION[host]) }).toEqual({
        host,
        problems: [],
      });
    }
  });
});
