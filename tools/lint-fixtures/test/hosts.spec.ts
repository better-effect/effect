import { unreachable } from '@better-effect/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { hostRunProblems } from '../../scripts/lint-host-run.ts';
import {
  CLEAN_RUN,
  CONFIG_REJECTION,
  HOSTS,
  completedViolation,
  fixturesRoot,
  runHost,
  violationVerdict,
} from './support/host-run.ts';
import type { Folder, HostName, HostRun } from './support/host-run.ts';

interface Expectation {
  readonly id: string;
  readonly file: string;
  readonly oxlint: string;
  readonly rslint: string;
  readonly eslint: string;
}

interface SubsetExpectation {
  readonly id: string;
  readonly file: string;
  readonly title: string;
  readonly rules: Partial<Record<HostName, string>>;
}

const TYPED_HOSTS: readonly HostName[] = ['rslint', 'eslint'];
const FOLDERS: readonly Folder[] = ['violations', 'clean'];

const EXPECTED: readonly Expectation[] = [
  {
    id: 'LH-01',
    file: 'export-all.ts',
    oxlint: 'local(no-export-all)',
    rslint: 'no-restricted-syntax',
    eslint: 'no-restricted-syntax',
  },
  {
    id: 'LH-02',
    file: 'namespace-import.ts',
    oxlint: 'import(no-namespace)',
    rslint: 'import/no-namespace',
    eslint: 'no-restricted-syntax',
  },
  {
    id: 'LH-03',
    file: 'inline-type-specifier.ts',
    oxlint: 'import(consistent-type-specifier-style)',
    rslint: 'import/consistent-type-specifier-style',
    eslint: 'no-restricted-syntax',
  },
  {
    id: 'LH-04',
    file: 'value-import-of-type.ts',
    oxlint: 'typescript(consistent-type-imports)',
    rslint: '@typescript-eslint/consistent-type-imports',
    eslint: '@typescript-eslint/consistent-type-imports',
  },
  {
    id: 'LH-05',
    file: 'explicit-any.ts',
    oxlint: 'typescript(no-explicit-any)',
    rslint: '@typescript-eslint/no-explicit-any',
    eslint: '@typescript-eslint/no-explicit-any',
  },
  {
    id: 'LH-06',
    file: 'non-null-assertion.ts',
    oxlint: 'typescript(no-non-null-assertion)',
    rslint: '@typescript-eslint/no-non-null-assertion',
    eslint: '@typescript-eslint/no-non-null-assertion',
  },
  {
    id: 'LH-09',
    file: 'eval-call.ts',
    oxlint: 'eslint(no-eval)',
    rslint: 'no-eval',
    eslint: 'no-eval',
  },
  {
    id: 'LH-10',
    file: 'function-constructor.ts',
    oxlint: 'eslint(no-new-func)',
    rslint: 'no-new-func',
    eslint: 'no-new-func',
  },
  {
    id: 'LH-11',
    file: 'implied-eval.ts',
    oxlint: 'eslint(no-implied-eval)',
    rslint: '@typescript-eslint/no-implied-eval',
    eslint: '@typescript-eslint/no-implied-eval',
  },
  {
    id: 'LH-12',
    file: 'implied-eval-interval.ts',
    oxlint: 'eslint(no-implied-eval)',
    rslint: '@typescript-eslint/no-implied-eval',
    eslint: '@typescript-eslint/no-implied-eval',
  },
];

const SUBSET_EXPECTED: readonly SubsetExpectation[] = [
  {
    id: 'LH-1787',
    file: 'prefer-nullish-coalescing.ts',
    title: 'a nullable default written with || is reported by the typed hosts',
    rules: {
      rslint: '@typescript-eslint/prefer-nullish-coalescing',
      eslint: '@typescript-eslint/prefer-nullish-coalescing',
    },
  },
  {
    id: 'LH-1791',
    file: 'extraneous-dependency.ts',
    title: 'an import of a devDependency from package source is reported by rslint',
    rules: { rslint: 'import/no-extraneous-dependencies' },
  },
  {
    id: 'LH-1791-unpublished',
    file: 'extraneous-dependency.ts',
    title: 'an import of an unpublished package from package source is reported by rslint',
    rules: { rslint: 'node/no-unpublished-import' },
  },
  {
    id: 'LH-1798-01',
    file: 'default-export.ts',
    title: 'default export is reported by rslint',
    rules: { rslint: 'import/no-default-export' },
  },
  {
    id: 'LH-1798-02',
    file: 'console-call.ts',
    title: 'console call in package source is reported by rslint',
    rules: { rslint: 'no-console' },
  },
  {
    id: 'LH-1798-03',
    file: 'let-never-reassigned.ts',
    title: 'let that is never reassigned is reported by rslint',
    rules: { rslint: 'prefer-const' },
  },
  {
    id: 'LH-1798-04',
    file: 'mutable-export.ts',
    title: 'exported let is reported by rslint',
    rules: { rslint: 'import/no-mutable-exports' },
  },
  {
    id: 'LH-1798-05',
    file: 'number-global.ts',
    title: 'global isNaN call is reported by rslint',
    rules: { rslint: 'unicorn/prefer-number-properties' },
  },
];

const runs = new Map<string, HostRun>();
const key = (host: HostName, folder: Folder): string => `${host}:${folder}`;

const runFor = (name: string): HostRun => runs.get(name) ?? unreachable(`no host run for ${name}`);

describe('lint hosts', () => {
  beforeAll(async () => {
    for (const host of HOSTS) {
      for (const folder of FOLDERS) {
        runs.set(key(host, folder), await runHost(host, `${fixturesRoot}/${folder}`));
      }
    }
  });

  for (const expectation of EXPECTED) {
    const titles: Record<string, string> = {
      'LH-01': 'export-star re-export is reported by every host',
      'LH-02': 'namespace import is reported by every host',
      'LH-03': 'inline type specifier is reported by every host',
      'LH-04': 'value import used only as a type is reported by every host',
      'LH-05': 'explicit any is reported by every host',
      'LH-06': 'non-null assertion is reported by every host',
      'LH-09': 'direct eval is reported by every host',
      'LH-10': 'Function constructor is reported by every host',
      'LH-11': 'string handler of setTimeout is reported by every host',
      'LH-12': 'string handler of setInterval is reported by every host',
    };
    it(`[${expectation.id}] ${titles[expectation.id] ?? expectation.file}`, () => {
      for (const host of HOSTS) {
        const run = runFor(key(host, 'violations'));
        expect(violationVerdict(host, run, expectation.file, expectation[host])).toEqual(
          completedViolation(host),
        );
      }
    });
  }

  for (const expectation of SUBSET_EXPECTED) {
    it(`[${expectation.id}] ${expectation.title}`, () => {
      for (const host of HOSTS) {
        const rule = expectation.rules[host];
        if (rule === undefined) {
          continue;
        }
        const run = runFor(key(host, 'violations'));
        expect(violationVerdict(host, run, expectation.file, rule)).toEqual(
          completedViolation(host),
        );
      }
    });
  }

  it('[LH-1791-test] [regression] a devDependency import in the package test folder is not reported', () => {
    const { findings } = runFor(key('rslint', 'violations'));
    expect(findings.filter((finding) => finding.file === 'dev-dependency.ts')).toEqual([]);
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
      }).toEqual({ target, problems: [], findings: [] });
    }
  });

  it('[LH-1798-07] [regression] a console call outside package source is not reported', async () => {
    const { result, findings } = await runHost('rslint', 'packages/cli/scripts/dist-scan-gate.ts');
    expect({
      problems: hostRunProblems(result, CLEAN_RUN),
      findings: findings.filter((finding) => finding.rule === 'no-console'),
    }).toEqual({ problems: [], findings: [] });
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
      expect(verdict).toEqual(completedViolation(host));
    }
  });

  it('[LH-07] code that follows the rules passes every host', () => {
    for (const host of HOSTS) {
      const { result, findings } = runFor(key(host, 'clean'));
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
      rslint: ['--config', 'does-not-exist.ts'],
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
