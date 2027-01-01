import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { hostRunProblems, runLintHost } from '@better-effect/tools-lint-rules/lint-host-run';
import type { HostRunResult } from '@better-effect/tools-lint-rules/lint-host-run';
import { parsePayload } from './hosts/expectations.ts';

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

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const lintMessagesOf = (entry: unknown, ruleKey: string): readonly Message[] =>
  isRecord(entry) ? [{ text: textOf(entry['message']) ?? '', rule: textOf(entry[ruleKey]) }] : [];

const messagesOf = async (host: HostName, stdout: string): Promise<readonly Message[]> => {
  const parsed = await parsePayload(stdout);
  if (host === 'oxlint') {
    const diagnostics = isRecord(parsed) ? asList(parsed['diagnostics']) : [];
    return diagnostics.flatMap((entry) => lintMessagesOf(entry, 'code'));
  }
  return asList(parsed).flatMap((file) =>
    isRecord(file)
      ? asList(file['messages']).flatMap((entry) => lintMessagesOf(entry, 'ruleId'))
      : [],
  );
};

const lint = async (host: HostName, fixture: string) => {
  const target = `${violations}/${fixture}`;
  const result = runLintHost({
    bin: path.join(repoRoot, 'node_modules/.bin', host),
    args: ['-f', 'json', target],
    cwd: repoRoot,
    label: `${host} ${target}`,
  });
  return { result, messages: await messagesOf(host, result.stdout) };
};

const verdictOf = async (host: HostName, fixture: string, rule: string | undefined) => {
  const { result, messages } = await lint(host, fixture);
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
  it('[UD-01] an oxlint directive that suppresses nothing is an error', async () => {
    expect(await verdictOf('oxlint', 'unused-oxlint-directive.ts', undefined)).toStrictEqual({
      problems: [],
      unused: true,
      reported: false,
    });
  });

  it('[UD-02] an eslint directive that suppresses nothing is an error', async () => {
    expect(await verdictOf('eslint', 'unused-eslint-directive.ts', undefined)).toStrictEqual({
      problems: [],
      unused: true,
      reported: false,
    });
  });

  it('[UD-03] oxlint does not read an eslint-disable for a rule it owns', async () => {
    const verdict = await verdictOf(
      'oxlint',
      'foreign-eslint-directive.ts',
      '@better-effect(no-generic-error)',
    );
    expect(verdict).toStrictEqual({ problems: [], unused: false, reported: true });
  });

  it('[UD-04] [regression] eslint does not read an oxlint-disable for a rule it owns', async () => {
    const verdict = await verdictOf(
      'eslint',
      'foreign-oxlint-directive.ts',
      '@better-effect/no-floating-op',
    );
    expect(verdict).toStrictEqual({ problems: [], unused: false, reported: true });
  });

  it('[UD-05] the oxlint config sets both directive options', async () => {
    const parsed = await parsePayload(readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'));
    const options = isRecord(parsed) && isRecord(parsed['options']) ? parsed['options'] : {};
    const wrong = Object.keys(OXLINT_OPTIONS).filter(
      (name) => options[name] !== OXLINT_OPTIONS[name],
    );
    expect(wrong.map((name) => `options.${name}`)).toStrictEqual([]);
  });

  it('[UD-06] the eslint config reports unused directives as errors', async () => {
    const blocks = await loadFlatConfig('eslint.config.ts');
    const levels = blocks
      .filter(isRecord)
      .flatMap((block) => (isRecord(block['linterOptions']) ? [block['linterOptions']] : []))
      .map((options) => options[ESLINT_OPTION]);
    expect({ option: `linterOptions.${ESLINT_OPTION}`, levels }).toStrictEqual({
      option: `linterOptions.${ESLINT_OPTION}`,
      levels: ['error'],
    });
  });

  it('[UD-07] [regression] a host that crashed is not a verdict', () => {
    expect(hostRunProblems(crashedRun(), { status: 1 })).toStrictEqual([
      `exit status ${String(CRASH_STATUS)}, expected 1`,
    ]);
  });
});
