import { beforeAll, describe, expect, it } from '@rstest/core';
import { hostRunProblems } from '../../../scripts/lint-host-run.ts';
import {
  CLEAN_RUN,
  CONFIG_REJECTION,
  FOLDERS,
  HOSTS,
  TYPED_HOSTS,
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
    const { findings } = runFor(key('rslint', 'violations'));
    expect(findings.filter((finding) => finding.file === 'dev-dependency.ts')).toStrictEqual([]);
  });

  it('[LH-1798-06] [regression] the exempt files keep their default export without a finding', async () => {
    const targets = [
      'packages/lint/src/index.ts',
      'tools/lint-local/plugin.ts',
      'packages/lint/rslib.config.ts',
      'tools/rstest.config.ts',
    ];
    for (const target of targets) {
      const { result, findings } = await runHost('rslint', target);
      expect({
        target,
        problems: hostRunProblems(result, CLEAN_RUN),
        findings: findings.filter((finding) => finding.rule === 'import/no-default-export'),
      }).toStrictEqual({ target, problems: [], findings: [] });
    }
  });

  it('[LH-1798-07] [regression] a console call outside package source is not reported', async () => {
    const { result, findings } = await runHost('rslint', 'packages/cli/scripts/dist-scan-gate.ts');
    expect({
      problems: hostRunProblems(result, CLEAN_RUN),
      findings: findings.filter((finding) => finding.rule === 'no-console'),
    }).toStrictEqual({ problems: [], findings: [] });
  });

  it('[LH-13] string-typed handler of setTimeout is reported by the typed hosts', () => {
    for (const host of TYPED_HOSTS) {
      const run = runFor(key(host, 'violations'));
      const verdict = violationVerdict(
        host,
        run,
        'implied-eval-variable.ts',
        '@typescript-eslint/no-implied-eval',
      );
      expect(verdict).toStrictEqual(completedViolation(host));
    }
  });

  it('[LH-07] code that follows the rules passes every host', () => {
    for (const host of HOSTS) {
      const { result, findings } = runFor(key(host, 'clean'));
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
      rslint: ['--config', 'does-not-exist.ts'],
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
