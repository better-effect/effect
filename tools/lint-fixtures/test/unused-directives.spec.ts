import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { hostRunProblems, runLintHost } from '../../scripts/lint-host-run.ts';
import type { HostRunResult } from '../../scripts/lint-host-run.ts';

type HostName = 'oxlint' | 'eslint';

interface Message {
  readonly text: string;
  readonly rule: string | undefined;
}

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const violations = 'tools/lint-fixtures/violations';
const UNUSED_PREFIX: Readonly<Record<HostName, string>> = {
  oxlint: 'Unused oxlint-disable directive',
  eslint: 'Unused eslint-disable directive',
};
const OXLINT_OPTIONS: Readonly<Record<string, unknown>> = {
  reportUnusedDisableDirectives: 'error',
  respectEslintDisableDirectives: false,
};
const ESLINT_OPTION = 'reportUnusedDisableDirectives';
const CRASH_STATUS = 137;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const parseOutput = (stdout: string): unknown => {
  try {
    const parsed: unknown = JSON.parse(stdout);
    return parsed;
  } catch {
    return undefined;
  }
};

const messageOf = (entry: unknown, ruleKey: string): readonly Message[] =>
  isRecord(entry) ? [{ text: textOf(entry['message']) ?? '', rule: textOf(entry[ruleKey]) }] : [];

const messagesOf = (host: HostName, stdout: string): readonly Message[] => {
  const parsed = parseOutput(stdout);
  if (host === 'oxlint') {
    const diagnostics = isRecord(parsed) ? asList(parsed['diagnostics']) : [];
    return diagnostics.flatMap((entry) => messageOf(entry, 'code'));
  }
  return asList(parsed).flatMap((file) =>
    isRecord(file) ? asList(file['messages']).flatMap((entry) => messageOf(entry, 'ruleId')) : [],
  );
};

const lint = (host: HostName, fixture: string) => {
  const target = `${violations}/${fixture}`;
  const result = runLintHost({
    bin: path.join(repoRoot, 'node_modules/.bin', host),
    args: ['-f', 'json', target],
    cwd: repoRoot,
    label: `${host} ${target}`,
  });
  return { result, messages: messagesOf(host, result.stdout) };
};

const verdictOf = (host: HostName, fixture: string, rule: string | undefined) => {
  const { result, messages } = lint(host, fixture);
  return {
    problems: hostRunProblems(result, { status: 1 }),
    unused: messages.some((message) => message.text.startsWith(UNUSED_PREFIX[host])),
    reported: rule !== undefined && messages.some((message) => message.rule === rule),
  };
};

const loadFlatConfig = async (file: string): Promise<readonly unknown[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, file)).href);
  return isRecord(loaded) ? asList(loaded['default']) : [];
};

const crashedRun = (): HostRunResult => ({
  status: CRASH_STATUS,
  signal: null,
  errorCode: undefined,
  stdout: '',
  stderr: '',
  attempts: 1,
  crash: undefined,
});

describe('unused disable directives are errors', () => {
  it('[UD-01] an oxlint directive that suppresses nothing is an error', () => {
    expect(verdictOf('oxlint', 'unused-oxlint-directive.ts', undefined)).toEqual({
      problems: [],
      unused: true,
      reported: false,
    });
  });

  it('[UD-02] an eslint directive that suppresses nothing is an error', () => {
    expect(verdictOf('eslint', 'unused-eslint-directive.ts', undefined)).toEqual({
      problems: [],
      unused: true,
      reported: false,
    });
  });

  it('[UD-03] oxlint does not read an eslint-disable for a rule it owns', () => {
    const verdict = verdictOf(
      'oxlint',
      'foreign-eslint-directive.ts',
      '@better-effect(no-generic-error)',
    );
    expect(verdict).toEqual({ problems: [], unused: false, reported: true });
  });

  it('[UD-04] [regression] eslint does not read an oxlint-disable for a rule it owns', () => {
    const verdict = verdictOf(
      'eslint',
      'foreign-oxlint-directive.ts',
      '@better-effect/no-floating-op',
    );
    expect(verdict).toEqual({ problems: [], unused: false, reported: true });
  });

  it('[UD-05] the oxlint config sets both directive options', () => {
    const parsed = parseOutput(readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'));
    const options = isRecord(parsed) && isRecord(parsed['options']) ? parsed['options'] : {};
    const wrong = Object.keys(OXLINT_OPTIONS).filter(
      (name) => options[name] !== OXLINT_OPTIONS[name],
    );
    expect(wrong.map((name) => `options.${name}`)).toEqual([]);
  });

  it('[UD-06] the eslint config reports unused directives as errors', async () => {
    const blocks = await loadFlatConfig('eslint.config.ts');
    const levels = blocks
      .filter(isRecord)
      .flatMap((block) => (isRecord(block['linterOptions']) ? [block['linterOptions']] : []))
      .map((options) => options[ESLINT_OPTION]);
    expect({ option: `linterOptions.${ESLINT_OPTION}`, levels }).toEqual({
      option: `linterOptions.${ESLINT_OPTION}`,
      levels: ['error'],
    });
  });

  it('[UD-07] [regression] a host that crashed is not a verdict', () => {
    expect(hostRunProblems(crashedRun(), { status: 1 })).toEqual([
      `exit status ${String(CRASH_STATUS)}, expected 1`,
    ]);
  });
});
