import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';

type HostName = 'oxlint' | 'rslint' | 'eslint';

interface Finding {
  readonly file: string;
  readonly rule: string;
  readonly message?: string;
  readonly range?: unknown;
}

interface HostRun {
  readonly status: number | null;
  readonly findings: readonly Finding[];
}

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const fixturesRoot = 'tools/lint-fixtures';
const HOSTS: readonly HostName[] = ['oxlint', 'rslint', 'eslint'];

/** Rule id as each host prints it; oxlint wraps the plugin prefix in parentheses. */
const idFor = (host: HostName, rule: string): string =>
  host === 'oxlint' ? `@better-effect(${rule})` : `@better-effect/${rule}`;

const PROBES: readonly { readonly id: string; readonly file: string; readonly rule: string }[] = [
  { id: 'YP-01', file: 'floating-op.ts', rule: 'no-floating-op' },
  { id: 'YP-01', file: 'fail-without-return.ts', rule: 'no-fail-without-return' },
  { id: 'YP-01', file: 'duration-string.ts', rule: 'no-duration-string' },
  { id: 'YP-03', file: 'raw-library-call.ts', rule: 'no-raw-library-call' },
];

const RAW_LIBRARY_MESSAGE =
  "Inside an op, a promise from an npm package is awaited directly, so its errors are untyped and the signal is not passed. Fix: Wrap it in the library's airlock so errors are typed and the signal is passed: reuse one from `airlocks/`, copy the recipe from the agent guide when one exists, or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))`";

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
      if (!isRecord(entry)) return [];
      const message = readString(entry, 'message');
      return toFinding(readString(entry, 'filePath'), readString(entry, 'ruleName')).map(
        (finding) => ({
          ...finding,
          ...(message === undefined ? {} : { message }),
          range: entry['range'],
        }),
      );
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

describe('lint hosts load the recommended preset', () => {
  beforeAll(() => {
    for (const host of HOSTS) {
      runs.set(`${host}:violations`, runHost(host, `${fixturesRoot}/violations`));
      runs.set(`${host}:clean`, runHost(host, `${fixturesRoot}/clean`));
    }
  });

  for (const probe of PROBES) {
    it(`[${probe.id}] ${probe.rule} is reported on ${probe.file} by every host`, () => {
      for (const host of HOSTS) {
        const rules = (runs.get(`${host}:violations`)?.findings ?? [])
          .filter((finding) => finding.file === probe.file)
          .map((finding) => finding.rule);
        expect({ host, reported: rules.includes(idFor(host, probe.rule)) }).toEqual({
          host,
          reported: true,
        });
      }
    });
  }

  it('[YP-03] rslint reports the raw library call once, with its text and the span of the call', () => {
    const findings = (runs.get('rslint:violations')?.findings ?? []).filter(
      (finding) =>
        finding.file === 'raw-library-call.ts' &&
        finding.rule === idFor('rslint', 'no-raw-library-call'),
    );

    expect(findings).toEqual([
      {
        file: 'raw-library-call.ts',
        rule: idFor('rslint', 'no-raw-library-call'),
        message: RAW_LIBRARY_MESSAGE,
        range: { start: { line: 5, column: 9 }, end: { line: 5, column: 24 } },
      },
    ]);
    for (const host of HOSTS) {
      const reportedRules = (runs.get(`${host}:violations`)?.findings ?? []).map(
        (finding) => finding.rule,
      );
      expect(reportedRules).not.toContain(idFor(host, 'no-raw-throwing-call'));
    }
  });

  it('[YP-02] clean fixtures stay clean with the preset enabled', () => {
    for (const host of HOSTS) {
      const run = runs.get(`${host}:clean`);
      expect({ host, status: run?.status, findings: run?.findings }).toEqual({
        host,
        status: 0,
        findings: [],
      });
    }
  });
});
