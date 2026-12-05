import path from 'node:path';
import { parseJson } from '../../../scripts/airlocks/script-io.ts';
import { hostRunProblems, runLintHost } from '../../../scripts/lint-host-run.ts';
import type { HostExpectation, HostRunResult } from '../../../scripts/lint-host-run.ts';

export type HostName = 'oxlint' | 'rslint' | 'eslint';
export type Folder = 'violations' | 'clean';

export interface Finding {
  readonly file: string;
  readonly rule: string;
}

export interface HostRun {
  readonly result: HostRunResult;
  readonly findings: readonly Finding[];
}

export const repoRoot = path.resolve(import.meta.dirname, '../../../..');
export const fixturesRoot = 'tools/lint-fixtures';
export const HOSTS: readonly HostName[] = ['oxlint', 'rslint', 'eslint'];

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const readString = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
};

const toFinding = (file: string | undefined, rule: string | undefined): Finding[] =>
  file === undefined || rule === undefined ? [] : [{ file: path.basename(file), rule }];

export const parsePayload = async (text: string): Promise<unknown> => {
  const parsed = await parseJson(text, 'lint host output');
  return parsed.kind === 'ok' ? parsed.value : undefined;
};

export const parseOxlint = async (stdout: string): Promise<Finding[]> => {
  const parsed = await parsePayload(stdout);
  if (!isRecord(parsed) || !Array.isArray(parsed['diagnostics'])) {
    return [];
  }
  const diagnostics: readonly unknown[] = parsed['diagnostics'];
  return diagnostics.flatMap((entry) =>
    isRecord(entry) ? toFinding(readString(entry, 'filename'), readString(entry, 'code')) : [],
  );
};

export const parseRslint = async (stdout: string): Promise<Finding[]> => {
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

export const parseEslint = async (stdout: string): Promise<Finding[]> => {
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

export const runHost = async (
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

export const VIOLATION_RUN: HostExpectation = { status: 1 };
export const CLEAN_RUN: HostExpectation = { status: 0 };

export const syntheticRun = (fields: Partial<HostRunResult>): HostRunResult => ({
  status: 1,
  signal: null,
  errorCode: undefined,
  stdout: '',
  stderr: '',
  attempts: 1,
  crash: undefined,
  ...fields,
});

export const violationVerdict = (host: HostName, run: HostRun, file: string, rule: string) => ({
  host,
  problems: hostRunProblems(run.result, VIOLATION_RUN),
  reported: run.findings.some((finding) => finding.file === file && finding.rule === rule),
});

export const completedViolation = (host: HostName) => ({ host, problems: [], reported: true });

export const CONFIG_REJECTION: Readonly<Record<HostName, HostExpectation>> = {
  oxlint: { status: 1, attempts: 1, diagnostic: /Failed to parse config .*does-not-exist\.json/ },
  rslint: { status: 1, attempts: 1, diagnostic: /config file not found: .*does-not-exist\.ts/ },
  eslint: {
    status: 2,
    attempts: 1,
    diagnostic: /ENOENT: no such file or directory, stat '.*does-not-exist\.ts'/,
  },
};

export const rejectionProblems = (
  host: HostName,
  fields: Partial<HostRunResult>,
): readonly string[] => hostRunProblems(syntheticRun(fields), CONFIG_REJECTION[host]);

export const noDiagnostic = (host: HostName, output: string): string =>
  `output does not match ${String(CONFIG_REJECTION[host].diagnostic)}: ${output}`;
