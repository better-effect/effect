import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';

type HostName = 'oxlint' | 'rslint' | 'eslint';
type Folder = 'violations' | 'clean';

interface Finding {
  readonly file: string;
  readonly rule: string;
}

interface HostRun {
  readonly status: number | null;
  readonly findings: readonly Finding[];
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
/** The hosts with type information. The oxlint rule for implied eval sees string literals only. */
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readString = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
};

const toFinding = (file: string | undefined, rule: string | undefined): Finding[] =>
  file === undefined || rule === undefined ? [] : [{ file: path.basename(file), rule }];

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const parseOxlint = (stdout: string): Finding[] => {
  const parsed = parseJson(stdout);
  if (!isRecord(parsed) || !Array.isArray(parsed['diagnostics'])) {
    return [];
  }
  const diagnostics: readonly unknown[] = parsed['diagnostics'];
  return diagnostics.flatMap((entry) =>
    isRecord(entry) ? toFinding(readString(entry, 'filename'), readString(entry, 'code')) : [],
  );
};

const parseRslint = (stdout: string): Finding[] =>
  stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .flatMap((line) => {
      const entry = parseJson(line);
      return isRecord(entry)
        ? toFinding(readString(entry, 'filePath'), readString(entry, 'ruleName'))
        : [];
    });

const parseEslint = (stdout: string): Finding[] => {
  const parsed = parseJson(stdout);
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

const parseFor = (host: HostName, stdout: string): Finding[] => {
  switch (host) {
    case 'oxlint':
      return parseOxlint(stdout);
    case 'rslint':
      return parseRslint(stdout);
    case 'eslint':
      return parseEslint(stdout);
  }
};

const runHost = (host: HostName, target: string, extra: readonly string[] = []): HostRun => {
  const bin = path.join(repoRoot, 'node_modules/.bin', host);
  const result = spawnSync(bin, argsFor(host, target, extra), {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status, findings: parseFor(host, result.stdout) };
};

const runs = new Map<string, HostRun>();
const key = (host: HostName, folder: Folder): string => `${host}:${folder}`;

const rulesFor = (host: HostName, file: string): string[] =>
  (runs.get(key(host, 'violations'))?.findings ?? [])
    .filter((finding) => finding.file === file)
    .map((finding) => finding.rule);

describe('lint hosts', () => {
  beforeAll(() => {
    for (const host of HOSTS) {
      for (const folder of FOLDERS) {
        runs.set(key(host, folder), runHost(host, `${fixturesRoot}/${folder}`));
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
        expect(rulesFor(host, expectation.file)).toContain(expectation[host]);
      }
    });
  }

  it('[LH-13] string-typed handler of setTimeout is reported by the typed hosts', () => {
    for (const host of TYPED_HOSTS) {
      expect(rulesFor(host, 'implied-eval-variable.ts')).toContain(
        '@typescript-eslint/no-implied-eval',
      );
    }
  });

  it('[LH-07] code that follows the rules passes every host', () => {
    for (const host of HOSTS) {
      const run = runs.get(key(host, 'clean'));
      expect({ host, status: run?.status, findings: run?.findings }).toEqual({
        host,
        status: 0,
        findings: [],
      });
    }
  });

  it('[LH-08] a host that cannot load its config fails loudly', () => {
    const missing: Record<HostName, readonly string[]> = {
      oxlint: ['-c', 'does-not-exist.json'],
      rslint: ['--config', 'does-not-exist.ts'],
      eslint: ['--config', 'does-not-exist.ts'],
    };
    for (const host of HOSTS) {
      const run = runHost(host, `${fixturesRoot}/clean`, missing[host]);
      expect({ host, failed: run.status !== 0 }).toEqual({ host, failed: true });
    }
  });
});
