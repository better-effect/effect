import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { parseJson } from '../../scripts/airlocks/script-io.ts';
import { hostRunProblems, runLintHost } from '../../scripts/lint-host-run.ts';
import type { HostExpectation, HostRunResult } from '../../scripts/lint-host-run.ts';

type HostName = 'oxlint' | 'rslint' | 'eslint';

interface Finding {
  readonly file: string;
  readonly rule: string;
}

interface HostRun {
  readonly result: HostRunResult;
  readonly findings: readonly Finding[];
}

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const fixturesRoot = 'tools/lint-fixtures';
const HOSTS: readonly HostName[] = ['oxlint', 'rslint', 'eslint'];

const idFor = (host: HostName, rule: string): string =>
  host === 'oxlint' ? `@better-effect(${rule})` : `@better-effect/${rule}`;

const PROBES: readonly {
  readonly id: string;
  readonly file: string;
  readonly rule: string;
  readonly owner: HostName;
}[] = [
  { id: 'YP-01', file: 'floating-op.ts', rule: 'no-floating-op', owner: 'eslint' },
  { id: 'YP-01', file: 'fail-without-return.ts', rule: 'no-fail-without-return', owner: 'oxlint' },
  { id: 'YP-01', file: 'duration-string.ts', rule: 'no-duration-string', owner: 'oxlint' },
  { id: 'YP-01', file: 'generic-error.ts', rule: 'no-generic-error', owner: 'oxlint' },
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

describe('lint hosts load the recommended preset', () => {
  beforeAll(async () => {
    for (const host of HOSTS) {
      runs.set(`${host}:violations`, await runHost(host, `${fixturesRoot}/violations`));
      runs.set(`${host}:clean`, await runHost(host, `${fixturesRoot}/clean`));
    }
  });

  for (const probe of PROBES) {
    it(`[${probe.id}] ${probe.rule} is reported on ${probe.file} by its owning tool only`, () => {
      const verdicts = HOSTS.map((host) =>
        violationVerdict(host, runFor(`${host}:violations`), probe.file, idFor(host, probe.rule)),
      );
      expect(verdicts).toEqual(
        HOSTS.map((host) =>
          host === probe.owner ? completedViolation(host) : { host, problems: [], reported: false },
        ),
      );
    });
  }

  it('[YP-03] only the oxlint root config switches no-generic-error off, with one block for exact files (until #609)', async () => {
    const eslintBlocks = offBlocks(await loadFlatConfig('eslint.config.ts'));
    const rslintBlocks = offBlocks(await loadFlatConfig('rslint.config.ts'));
    const oxlintConfig: unknown = await parsePayload(
      readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'),
    );
    const oxlintBlocks = offBlocks(isRecord(oxlintConfig) ? asList(oxlintConfig['overrides']) : []);
    expect([eslintBlocks.length, rslintBlocks.length, oxlintBlocks.length]).toEqual([0, 0, 1]);
    const listed = filesOfOnlyBlock(oxlintBlocks);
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
      const { result, findings } = runFor(`${host}:clean`);
      expect({ host, problems: hostRunProblems(result, CLEAN_RUN), findings }).toEqual({
        host,
        problems: [],
        findings: [],
      });
    }
  });
});

describe('preset host verdicts', () => {
  it('[YP-04] findings from a crashed engine are not a completed run', () => {
    const rule = idFor('rslint', 'no-floating-op');
    const verdict = (status: number) => {
      const run = {
        result: syntheticRun({ status }),
        findings: [{ file: 'floating-op.ts', rule }],
      };
      return violationVerdict('rslint', run, 'floating-op.ts', rule);
    };
    expect(verdict(1)).toEqual(completedViolation('rslint'));
    expect(verdict(137)).toEqual({
      host: 'rslint',
      problems: ['exit status 137, expected 1'],
      reported: true,
    });
  });
});
