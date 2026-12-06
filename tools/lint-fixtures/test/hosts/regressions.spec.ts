import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { hostRunProblems } from '../../../scripts/lint-host-run.ts';
import {
  CLEAN_RUN,
  CONFIG_REJECTION,
  FOLDERS,
  HOSTS,
  fixturesRoot,
  isRecord,
  key,
  loadRuns,
  ownedViolation,
  ownershipVerdict,
  repoRoot,
  runFor,
  runHost,
  violationRuns,
} from './expectations.ts';
import type { HostName } from './expectations.ts';

const ESLINT_ONLY_RULES: readonly string[] = [
  '@typescript-eslint/no-generated-empty-object-type',
  '@typescript-eslint/no-unsafe-class-instance-assignment',
  '@typescript-eslint/no-unsafe-enum-assignment',
];

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const levelOf = (entry: unknown): unknown => {
  const level = Array.isArray(entry) ? asList(entry)[0] : entry;
  return level === 2 ? 'error' : level;
};

const loadFlatConfig = async (file: string): Promise<readonly unknown[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, file)).href);
  return isRecord(loaded) ? asList(loaded['default']) : [];
};

const rulesOfBlocks = (blocks: readonly unknown[]): Record<string, unknown> =>
  Object.fromEntries(
    blocks.flatMap((block) =>
      isRecord(block) && isRecord(block['rules']) ? Object.entries(block['rules']) : [],
    ),
  );

const oxlintRulesOfRoot = (): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'));
  return isRecord(parsed) && isRecord(parsed['rules']) ? { ...parsed['rules'] } : {};
};

const eslintRulesFor = async (file: string): Promise<Record<string, unknown>> => {
  const eslint = new ESLint({
    cwd: repoRoot,
    overrideConfigFile: true,
    overrideConfig: (await loadFlatConfig('eslint.config.ts'))
      .filter(isRecord)
      .map((entry): Linter.Config => ({ ...entry })),
  });
  const calculated: unknown = await eslint.calculateConfigForFile(path.join(repoRoot, file));
  return isRecord(calculated) && isRecord(calculated['rules']) ? { ...calculated['rules'] } : {};
};

describe('lint hosts', () => {
  beforeAll(async () => {
    await loadRuns(HOSTS, FOLDERS);
  });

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

  it('[LH-13] string-typed handler of setTimeout is reported by rslint only', () => {
    const implied = {
      id: 'LH-13',
      file: 'implied-eval-variable.ts',
      title: 'string-typed handler of setTimeout',
      owner: 'rslint' as const,
      rules: {
        oxlint: 'eslint(no-implied-eval)',
        rslint: '@typescript-eslint/no-implied-eval',
        eslint: '@typescript-eslint/no-implied-eval',
      },
    };
    expect(ownershipVerdict(implied, violationRuns())).toEqual(ownedViolation(implied));
  });

  it('[LH-17][regression] a rule only oxlint has is reported by oxlint only', () => {
    const oxcOnly = {
      id: 'LH-17',
      file: 'bad-char-at-comparison.ts',
      title: 'a rule only oxlint has',
      owner: 'oxlint' as const,
      rules: {
        oxlint: 'oxc(bad-char-at-comparison)',
        rslint: 'oxc/bad-char-at-comparison',
        eslint: 'oxc/bad-char-at-comparison',
      },
    };
    expect(ownershipVerdict(oxcOnly, violationRuns())).toEqual(ownedViolation(oxcOnly));
  });

  it('[LH-18][regression] the three typescript-eslint rules rslint lacks are enabled in the ESLint config only', async () => {
    const eslintRules = await eslintRulesFor('packages/core/src/index.ts');
    const rslintRules = rulesOfBlocks(await loadFlatConfig('rslint.config.ts'));
    const oxlintRules = oxlintRulesOfRoot();
    for (const rule of ESLINT_ONLY_RULES) {
      expect({
        rule,
        eslint: levelOf(eslintRules[rule]),
        rslintHasIt: rule in rslintRules,
        oxlintHasIt: [rule, rule.replace('@typescript-eslint/', 'typescript/')].some(
          (id) => id in oxlintRules,
        ),
      }).toEqual({ rule, eslint: 'error', rslintHasIt: false, oxlintHasIt: false });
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
