import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { parseJson } from '../../scripts/airlocks/script-io.ts';
import { hostRunProblems, runLintHost } from '../../scripts/lint-host-run.ts';
import type { HostExpectation, HostRunResult } from '../../scripts/lint-host-run.ts';

type HostName = 'oxlint' | 'rslint' | 'eslint';
type Folder = 'violations' | 'clean';

interface Finding {
  readonly file: string;
  readonly rule: string;
}

interface HostRun {
  readonly result: HostRunResult;
  readonly findings: readonly Finding[];
}

interface Expectation {
  readonly id: string;
  readonly file: string;
  readonly owner: HostName;
  readonly oxlint: string;
  readonly rslint: string;
  readonly eslint: string;
}

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const fixturesRoot = 'tools/lint-fixtures';
const HOSTS: readonly HostName[] = ['oxlint', 'rslint', 'eslint'];
const FOLDERS: readonly Folder[] = ['violations', 'clean'];

const EXPECTED: readonly Expectation[] = [
  {
    id: 'LH-01',
    file: 'export-all.ts',
    owner: 'rslint',
    oxlint: 'local(no-export-all)',
    rslint: 'no-restricted-syntax',
    eslint: 'no-restricted-syntax',
  },
  {
    id: 'LH-02',
    file: 'namespace-import.ts',
    owner: 'rslint',
    oxlint: 'import(no-namespace)',
    rslint: 'import/no-namespace',
    eslint: 'no-restricted-syntax',
  },
  {
    id: 'LH-03',
    file: 'inline-type-specifier.ts',
    owner: 'rslint',
    oxlint: 'import(consistent-type-specifier-style)',
    rslint: 'import/consistent-type-specifier-style',
    eslint: 'no-restricted-syntax',
  },
  {
    id: 'LH-04',
    file: 'value-import-of-type.ts',
    owner: 'rslint',
    oxlint: 'typescript(consistent-type-imports)',
    rslint: '@typescript-eslint/consistent-type-imports',
    eslint: '@typescript-eslint/consistent-type-imports',
  },
  {
    id: 'LH-05',
    file: 'explicit-any.ts',
    owner: 'rslint',
    oxlint: 'typescript(no-explicit-any)',
    rslint: '@typescript-eslint/no-explicit-any',
    eslint: '@typescript-eslint/no-explicit-any',
  },
  {
    id: 'LH-06',
    file: 'non-null-assertion.ts',
    owner: 'rslint',
    oxlint: 'typescript(no-non-null-assertion)',
    rslint: '@typescript-eslint/no-non-null-assertion',
    eslint: '@typescript-eslint/no-non-null-assertion',
  },
  {
    id: 'LH-09',
    file: 'eval-call.ts',
    owner: 'rslint',
    oxlint: 'eslint(no-eval)',
    rslint: 'no-eval',
    eslint: 'no-eval',
  },
  {
    id: 'LH-10',
    file: 'function-constructor.ts',
    owner: 'rslint',
    oxlint: 'eslint(no-new-func)',
    rslint: 'no-new-func',
    eslint: 'no-new-func',
  },
  {
    id: 'LH-11',
    file: 'implied-eval.ts',
    owner: 'rslint',
    oxlint: 'eslint(no-implied-eval)',
    rslint: '@typescript-eslint/no-implied-eval',
    eslint: '@typescript-eslint/no-implied-eval',
  },
  {
    id: 'LH-12',
    file: 'implied-eval-interval.ts',
    owner: 'rslint',
    oxlint: 'eslint(no-implied-eval)',
    rslint: '@typescript-eslint/no-implied-eval',
    eslint: '@typescript-eslint/no-implied-eval',
  },
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readString = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
};

const toFinding = (file: string | undefined, rule: string | undefined): Finding[] =>
  file === undefined || rule === undefined ? [] : [{ file: path.basename(file), rule }];

const parsePayload = async (text: string): Promise<unknown> => {
  const parsed = await parseJson(text, 'lint host output');
  return parsed.kind === 'ok' ? parsed.value : undefined;
};

const parseOxlint = async (stdout: string): Promise<Finding[]> => {
  const parsed = await parsePayload(stdout);
  if (!isRecord(parsed) || !Array.isArray(parsed['diagnostics'])) {
    return [];
  }
  const diagnostics: readonly unknown[] = parsed['diagnostics'];
  return diagnostics.flatMap((entry) =>
    isRecord(entry) ? toFinding(readString(entry, 'filename'), readString(entry, 'code')) : [],
  );
};

const parseRslint = async (stdout: string): Promise<Finding[]> => {
  const lines = stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const findings: Finding[] = [];
  for (const line of lines) {
    const entry = await parsePayload(line);
    if (isRecord(entry)) {
      findings.push(...toFinding(readString(entry, 'filePath'), readString(entry, 'ruleName')));
    }
  }
  return findings;
};

const parseEslint = async (stdout: string): Promise<Finding[]> => {
  const parsed = await parsePayload(stdout);
  if (!Array.isArray(parsed)) {
    return [];
  }
  const files: readonly unknown[] = parsed;
  return files.flatMap((fileEntry) => {
    if (!isRecord(fileEntry) || !Array.isArray(fileEntry['messages'])) {
      return [];
    }
    const filePath = readString(fileEntry, 'filePath');
    const messages: readonly unknown[] = fileEntry['messages'];
    return messages.flatMap((message) =>
      isRecord(message) ? toFinding(filePath, readString(message, 'ruleId')) : [],
    );
  });
};

const argsFor = (host: HostName, target: string, extra: readonly string[]): string[] => {
  switch (host) {
    case 'oxlint':
      return ['-f', 'json', ...extra, target];
    case 'rslint':
      return ['--format', 'jsonline', ...extra, target];
    case 'eslint':
      return ['-f', 'json', ...extra, target];
  }
};

const parseFor = (host: HostName, stdout: string): Promise<Finding[]> => {
  switch (host) {
    case 'oxlint':
      return parseOxlint(stdout);
    case 'rslint':
      return parseRslint(stdout);
    case 'eslint':
      return parseEslint(stdout);
  }
};

const runHost = async (
  host: HostName,
  target: string,
  extra: readonly string[] = [],
): Promise<HostRun> => {
  const result = runLintHost({
    bin: path.join(repoRoot, 'node_modules/.bin', host),
    args: argsFor(host, target, extra),
    cwd: repoRoot,
    label: `${host} ${target}`,
  });
  return { result, findings: await parseFor(host, result.stdout) };
};

const runs = new Map<string, HostRun>();
const key = (host: HostName, folder: Folder): string => `${host}:${folder}`;

const VIOLATION_RUN: HostExpectation = { status: 1 };
const CLEAN_RUN: HostExpectation = { status: 0 };

const runFor = (name: string): HostRun => runs.get(name) ?? unreachable(`no host run for ${name}`);

const syntheticRun = (fields: Partial<HostRunResult>): HostRunResult => ({
  status: 1,
  signal: null,
  errorCode: undefined,
  stdout: '',
  stderr: '',
  attempts: 1,
  crash: undefined,
  ...fields,
});

const violationVerdict = (host: HostName, run: HostRun, file: string, rule: string) => ({
  host,
  problems: hostRunProblems(run.result, VIOLATION_RUN),
  reported: run.findings.some((finding) => finding.file === file && finding.rule === rule),
});

const completedViolation = (host: HostName) => ({ host, problems: [], reported: true });

const CONFIG_REJECTION: Readonly<Record<HostName, HostExpectation>> = {
  oxlint: { status: 1, attempts: 1, diagnostic: /Failed to parse config .*does-not-exist\.json/ },
  rslint: { status: 1, attempts: 1, diagnostic: /config file not found: .*does-not-exist\.ts/ },
  eslint: {
    status: 2,
    attempts: 1,
    diagnostic: /ENOENT: no such file or directory, stat '.*does-not-exist\.ts'/,
  },
};

const rejectionProblems = (host: HostName, fields: Partial<HostRunResult>): readonly string[] =>
  hostRunProblems(syntheticRun(fields), CONFIG_REJECTION[host]);

const noDiagnostic = (host: HostName, output: string): string =>
  `output does not match ${String(CONFIG_REJECTION[host].diagnostic)}: ${output}`;

const ESLINT_ONLY_RULES: readonly string[] = [
  '@typescript-eslint/no-generated-empty-object-type',
  '@typescript-eslint/no-unsafe-class-instance-assignment',
  '@typescript-eslint/no-unsafe-enum-assignment',
];

const violationRuns = (): Readonly<Record<HostName, HostRun>> => ({
  oxlint: runFor(key('oxlint', 'violations')),
  rslint: runFor(key('rslint', 'violations')),
  eslint: runFor(key('eslint', 'violations')),
});

const ownershipVerdict = (
  expectation: Expectation,
  byHost: Readonly<Record<HostName, HostRun>>,
) => ({
  owner: violationVerdict(
    expectation.owner,
    byHost[expectation.owner],
    expectation.file,
    expectation[expectation.owner],
  ),
  others: HOSTS.filter((host) => host !== expectation.owner).map((host) => ({
    host,
    reported: byHost[host].findings.some(
      (finding) => finding.file === expectation.file && finding.rule === expectation[host],
    ),
  })),
});

const ownedViolation = (expectation: Expectation) => ({
  owner: completedViolation(expectation.owner),
  others: HOSTS.filter((host) => host !== expectation.owner).map((host) => ({
    host,
    reported: false,
  })),
});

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
    for (const host of HOSTS) {
      for (const folder of FOLDERS) {
        runs.set(key(host, folder), await runHost(host, `${fixturesRoot}/${folder}`));
      }
    }
  });

  for (const expectation of EXPECTED) {
    const titles: Record<string, string> = {
      'LH-01': 'export-star re-export is reported by its owning tool',
      'LH-02': 'namespace import is reported by its owning tool',
      'LH-03': 'inline type specifier is reported by its owning tool',
      'LH-04': 'value import used only as a type is reported by its owning tool',
      'LH-05': 'explicit any is reported by its owning tool',
      'LH-06': 'non-null assertion is reported by its owning tool',
      'LH-09': 'direct eval is reported by its owning tool',
      'LH-10': 'Function constructor is reported by its owning tool',
      'LH-11': 'string handler of setTimeout is reported by its owning tool',
      'LH-12': 'string handler of setInterval is reported by its owning tool',
    };
    it(`[${expectation.id}] ${titles[expectation.id] ?? expectation.file}`, () => {
      expect(ownershipVerdict(expectation, violationRuns())).toEqual(ownedViolation(expectation));
    });
  }

  it('[LH-13] string-typed handler of setTimeout is reported by rslint only', () => {
    const implied: Expectation = {
      id: 'LH-13',
      file: 'implied-eval-variable.ts',
      owner: 'rslint',
      oxlint: 'eslint(no-implied-eval)',
      rslint: '@typescript-eslint/no-implied-eval',
      eslint: '@typescript-eslint/no-implied-eval',
    };
    expect(ownershipVerdict(implied, violationRuns())).toEqual(ownedViolation(implied));
  });

  it('[LH-17][regression] a rule only oxlint has is reported by oxlint only', () => {
    const oxcOnly: Expectation = {
      id: 'LH-17',
      file: 'bad-char-at-comparison.ts',
      owner: 'oxlint',
      oxlint: 'oxc(bad-char-at-comparison)',
      rslint: 'oxc/bad-char-at-comparison',
      eslint: 'oxc/bad-char-at-comparison',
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

  const firstExpectation = (): Expectation =>
    EXPECTED.find((entry) => entry.id === 'LH-01') ?? unreachable('LH-01 is missing');

  const quiet = (): HostRun => ({ result: syntheticRun({}), findings: [] });

  it('[LH-19][regression] a host that reports a rule it does not own breaks the ownership check and is named', () => {
    const expectation = firstExpectation();
    const reporting = (rule: string): HostRun => ({
      result: syntheticRun({}),
      findings: [{ file: expectation.file, rule }],
    });
    const verdict = ownershipVerdict(expectation, {
      oxlint: quiet(),
      rslint: reporting(expectation.rslint),
      eslint: reporting(expectation.eslint),
    });
    expect(verdict).not.toEqual(ownedViolation(expectation));
    expect(verdict.others).toEqual([
      { host: 'oxlint', reported: false },
      { host: 'eslint', reported: true },
    ]);
  });

  it('[LH-20][regression] an owner that crashed with status 137 is not counted as having reported', () => {
    const expectation = firstExpectation();
    const verdict = ownershipVerdict(expectation, {
      oxlint: quiet(),
      rslint: {
        result: syntheticRun({ status: 137 }),
        findings: [{ file: expectation.file, rule: expectation.rslint }],
      },
      eslint: quiet(),
    });
    expect(verdict.owner.problems).toEqual(['exit status 137, expected 1']);
    expect(verdict).not.toEqual(ownedViolation(expectation));
  });
});
