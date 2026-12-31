import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { expect } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { hostRunProblems, runLintHost } from '@better-effect/tools-lint-rules/lint-host-run';
import type { HostExpectation, HostRunResult } from '@better-effect/tools-lint-rules/lint-host-run';

export type HostName = 'oxlint' | 'eslint';
export type Folder = 'violations' | 'clean';

interface Finding {
  readonly file: string;
  readonly rule: string;
}

const WARNING_ONLY_RULES = /kernel-boundary|no-comments|suggest-extract|naming-convention/;

export function blockingFindings(findings: readonly Finding[]): readonly Finding[] {
  return findings.filter(({ rule }) => !WARNING_ONLY_RULES.test(rule));
}

export interface HostRun {
  readonly result: HostRunResult;
  readonly findings: readonly Finding[];
}

export interface HostRow {
  readonly id: string;
  readonly file: string;
  readonly title: string;
  readonly owner: HostName;
  readonly rules: Partial<Record<HostName, string>>;
}

export interface HostVerdict {
  readonly host: HostName;
  readonly problems: readonly string[];
  readonly reported: boolean;
}

export interface NonOwnerVerdict {
  readonly host: HostName;
  readonly problems: readonly string[];
  readonly reportedRules: readonly string[];
}

export interface OwnershipVerdict {
  readonly owner: HostVerdict;
  readonly others: readonly NonOwnerVerdict[];
}

export const repoRoot = path.resolve(import.meta.dirname, '../../../..');
export const fixturesRoot = 'tools/lint-fixtures';
export const HOSTS: readonly HostName[] = ['oxlint', 'eslint'];
export const TYPED_HOSTS: readonly HostName[] = ['eslint'];
export const FOLDERS: readonly Folder[] = ['violations', 'clean'];

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readString = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
};

const toFinding = (file: string | undefined, rule: string | undefined): Finding[] =>
  file === undefined || rule === undefined ? [] : [{ file: path.basename(file), rule }];

export const parsePayload = async (text: string): Promise<unknown> => {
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
    case 'eslint':
      return ['-f', 'json', ...extra, target];
  }
};

const parseFor = async (host: HostName, stdout: string): Promise<Finding[]> => {
  switch (host) {
    case 'oxlint':
      return parseOxlint(stdout);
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

const runs = new Map<string, HostRun>();
export const key = (host: HostName, folder: Folder): string => `${host}:${folder}`;

const VIOLATION_RUN: HostExpectation = { status: 1 };
export const CLEAN_RUN: HostExpectation = { status: 0 };

export const loadRuns = async (
  hosts: readonly HostName[],
  folders: readonly Folder[],
): Promise<void> => {
  for (const host of hosts) {
    for (const folder of folders) {
      runs.set(key(host, folder), await runHost(host, `${fixturesRoot}/${folder}`));
    }
  }
};

export const runFor = (name: string): HostRun =>
  runs.get(name) ?? unreachable(`no host run for ${name}`);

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

export const violationVerdict = (
  host: HostName,
  run: HostRun,
  file: string,
  rule: string,
): HostVerdict => ({
  host,
  problems: hostRunProblems(run.result, VIOLATION_RUN),
  reported: run.findings.some((finding) => finding.file === file && finding.rule === rule),
});

export const completedViolation = (host: HostName): HostVerdict => ({
  host,
  problems: [],
  reported: true,
});

export const CONFIG_REJECTION: Readonly<Record<HostName, HostExpectation>> = {
  oxlint: { status: 1, attempts: 1, diagnostic: /Failed to parse config .*does-not-exist\.json/ },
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

export const violationRuns = (): Readonly<Record<HostName, HostRun>> => ({
  oxlint: runFor(key('oxlint', 'violations')),
  eslint: runFor(key('eslint', 'violations')),
});

const bareRuleName = (rule: string): string =>
  rule.replaceAll(/^[^(]*\(|^(?:@[^/]+|[^/@]+)\/|\)$/g, '');

const reportedRulesOf = (row: HostRow, run: HostRun): readonly string[] => {
  const names = HOSTS.flatMap((host) => {
    const rule = row.rules[host];
    return rule === undefined ? [] : [bareRuleName(rule)];
  });
  return run.findings
    .filter((finding) => finding.file === row.file && names.includes(bareRuleName(finding.rule)))
    .map((finding) => finding.rule);
};

export const ownershipVerdict = (
  expectation: HostRow,
  byHost: Readonly<Record<HostName, HostRun>>,
): OwnershipVerdict => ({
  owner: violationVerdict(
    expectation.owner,
    byHost[expectation.owner],
    expectation.file,
    expectation.rules[expectation.owner] ?? unreachable(`${expectation.id} has no owner rule`),
  ),
  others: HOSTS.filter((host) => host !== expectation.owner).map((host) => ({
    host,
    problems: hostRunProblems(byHost[host].result, VIOLATION_RUN),
    reportedRules: reportedRulesOf(expectation, byHost[host]),
  })),
});

export const ownedViolation = (expectation: HostRow): OwnershipVerdict => ({
  owner: completedViolation(expectation.owner),
  others: HOSTS.filter((host) => host !== expectation.owner).map((host) => ({
    host,
    problems: [],
    reportedRules: [],
  })),
});

export const expectRowReported = (row: HostRow): void => {
  expect(ownershipVerdict(row, violationRuns())).toEqual(ownedViolation(row));
};
