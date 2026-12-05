import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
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

interface OwnedRow {
  readonly id: string;
  readonly file: string;
  readonly host: HostName;
  readonly rule: string;
  readonly title: string;
}

interface Expectation {
  readonly id: string;
  readonly file: string;
  readonly oxlint: string;
  readonly rslint: string;
  readonly eslint: string;
}

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const fixturesRoot = 'tools/lint-fixtures';
const HOSTS: readonly HostName[] = ['oxlint', 'rslint', 'eslint'];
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

const OWNED_BY_ONE_HOST: readonly OwnedRow[] = [
  {
    id: 'LH-1804-01',
    file: 'object-shorthand.ts',
    host: 'rslint',
    rule: 'object-shorthand',
    title: 'a property written name: name is reported by rslint',
  },
  {
    id: 'LH-1804-02',
    file: 'prefer-template.ts',
    host: 'rslint',
    rule: 'prefer-template',
    title: 'string concatenation with a variable is reported by rslint',
  },
  {
    id: 'LH-1804-03',
    file: 'object-has-own.ts',
    host: 'rslint',
    rule: 'prefer-object-has-own',
    title: 'hasOwnProperty through the prototype is reported by rslint',
  },
  {
    id: 'LH-1804-04',
    file: 'logical-assignment.ts',
    host: 'rslint',
    rule: 'logical-assignment-operators',
    title: 'a = a || b is reported by rslint',
  },
  {
    id: 'LH-1804-05',
    file: 'nested-ternary.ts',
    host: 'rslint',
    rule: 'no-nested-ternary',
    title: 'a nested conditional expression is reported by rslint',
  },
  {
    id: 'LH-1804-06',
    file: 'return-assign.ts',
    host: 'rslint',
    rule: 'no-return-assign',
    title: 'an assignment in a return statement is reported by rslint',
  },
  {
    id: 'LH-1804-07',
    file: 'sequences.ts',
    host: 'rslint',
    rule: 'no-sequences',
    title: 'the comma operator is reported by rslint',
  },
  {
    id: 'LH-1804-08',
    file: 'multi-assign.ts',
    host: 'rslint',
    rule: 'no-multi-assign',
    title: 'a chained assignment is reported by rslint',
  },
  {
    id: 'LH-1804-09',
    file: 'labels.ts',
    host: 'rslint',
    rule: 'no-labels',
    title: 'a labeled statement is reported by rslint',
  },
  {
    id: 'LH-1804-10',
    file: 'implicit-coercion.ts',
    host: 'rslint',
    rule: 'no-implicit-coercion',
    title: 'double negation is reported by rslint',
  },
  {
    id: 'LH-1804-11',
    file: 'yoda.ts',
    host: 'rslint',
    rule: 'yoda',
    title: 'a comparison with the literal first is reported by rslint',
  },
  {
    id: 'LH-1804-12',
    file: 'else-return.ts',
    host: 'rslint',
    rule: 'no-else-return',
    title: 'an else after a return is reported by rslint',
  },
  {
    id: 'LH-1804-13',
    file: 'lonely-if.ts',
    host: 'rslint',
    rule: 'no-lonely-if',
    title: 'an if alone in an else block is reported by rslint',
  },
  {
    id: 'LH-1804-14',
    file: 'useless-return.ts',
    host: 'rslint',
    rule: 'no-useless-return',
    title: 'a return with no value at the end of a function is reported by rslint',
  },
  {
    id: 'LH-1804-15',
    file: 'array-callback-return.ts',
    host: 'rslint',
    rule: 'array-callback-return',
    title: 'a map callback that returns nothing is reported by rslint',
  },
  {
    id: 'LH-1804-16',
    file: 'self-compare.ts',
    host: 'rslint',
    rule: 'no-self-compare',
    title: 'comparing a value with itself is reported by rslint',
  },
  {
    id: 'LH-1804-17',
    file: 'radix.ts',
    host: 'rslint',
    rule: 'radix',
    title: 'parseInt without a radix is reported by rslint',
  },
  {
    id: 'LH-1804-18',
    file: 'symbol-description.ts',
    host: 'rslint',
    rule: 'symbol-description',
    title: 'Symbol without a description is reported by rslint',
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

  for (const row of OWNED_BY_ONE_HOST) {
    it(`[${row.id}] ${row.title}`, () => {
      const run = runFor(key(row.host, 'violations'));
      expect(violationVerdict(row.host, run, row.file, row.rule)).toEqual(
        completedViolation(row.host),
      );
    });
  }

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
