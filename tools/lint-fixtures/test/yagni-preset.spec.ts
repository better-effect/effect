/*
Feature: Lint hosts load the better-effect recommended preset
  Scenario: [YP-01] the plugin's op-aware enforcers run in every host
    Given the fixtures "violations/floating-op.ts" (a dropped "use" call), "violations/fail-without-return.ts" (a "fail" call that is not returned) and "violations/duration-string.ts" (a delay written as the string "1 minute")
    When oxlint, rslint and eslint lint them with the root configs
    Then oxlint reports "@better-effect(no-floating-op)", "@better-effect(no-fail-without-return)" and "@better-effect(no-duration-string)" respectively
    And rslint and eslint report "@better-effect/no-floating-op", "@better-effect/no-fail-without-return" and "@better-effect/no-duration-string" respectively

  Scenario: [YP-02] clean fixtures stay clean with the preset enabled
    When each host lints "tools/lint-fixtures/clean"
    Then each host exits 0 with no diagnostics

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from '@rstest/core';

type HostName = 'oxlint' | 'rslint' | 'eslint';

interface Finding {
  readonly file: string;
  readonly rule: string;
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
  { id: 'YP-01', file: 'generic-error.ts', rule: 'no-generic-error' },
];

const OFF_RULE = '@better-effect/no-generic-error';
const GLOB_CHARACTERS: readonly string[] = ['*', '?', '[', '{'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readString = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
};

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const rulesOf = (block: Record<string, unknown>): Record<string, unknown> => {
  const rules = block['rules'];
  return isRecord(rules) ? rules : {};
};

const offBlocks = (blocks: readonly unknown[]): Record<string, unknown>[] =>
  blocks.filter(isRecord).filter((block) => rulesOf(block)[OFF_RULE] === 'off');

const filesOfOnlyBlock = (blocks: readonly Record<string, unknown>[]): readonly unknown[] =>
  blocks.length === 1 && blocks[0] !== undefined ? asList(blocks[0]['files']) : [];

const loadFlatConfig = async (file: string): Promise<readonly unknown[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, file)).href);
  return isRecord(loaded) ? asList(loaded['default']) : [];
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

  it('[YP-03] the three root configs switch no-generic-error off with one block each, for the same exact files (until #609)', async () => {
    const eslintBlocks = offBlocks(await loadFlatConfig('eslint.config.ts'));
    const rslintBlocks = offBlocks(await loadFlatConfig('rslint.config.ts'));
    const oxlintConfig: unknown = parseJson(
      readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'),
    );
    const oxlintBlocks = offBlocks(isRecord(oxlintConfig) ? asList(oxlintConfig['overrides']) : []);
    expect([eslintBlocks.length, rslintBlocks.length, oxlintBlocks.length]).toEqual([1, 1, 1]);
    const listed = filesOfOnlyBlock(eslintBlocks);
    expect(filesOfOnlyBlock(rslintBlocks)).toEqual(listed);
    expect(filesOfOnlyBlock(oxlintBlocks)).toEqual(listed);
    expect(listed.length).toBeGreaterThan(0);
    const notExactFiles = listed.filter(
      (entry) =>
        typeof entry !== 'string' ||
        GLOB_CHARACTERS.some((character) => entry.includes(character)) ||
        statSync(path.join(repoRoot, entry), { throwIfNoEntry: false })?.isFile() !== true,
    );
    expect(notExactFiles).toEqual([]);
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
