import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { parseJson } from '../../scripts/airlocks/script-io.ts';
import { runLintHost } from '../../scripts/lint-host-run.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

const FIXTURES = 'tools/lint-fixtures/cycles';
const CYCLE_CODE = 'import(no-cycle)';
const CYCLE_RULE = 'import/no-cycle';
const HOST_TIMEOUT_MS = 60_000;

interface Finding {
  readonly file: string;
  readonly code: string;
  readonly note: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

const recordsOf = (value: unknown): readonly Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((entry: unknown) => isRecord(entry)) : [];

const rulesOf = (block: Record<string, unknown>): Record<string, unknown> => {
  const rules = block['rules'];
  return isRecord(rules) ? rules : {};
};

const parsedRecord = async (text: string, label: string): Promise<Record<string, unknown>> => {
  const parsed = await parseJson(text, label);
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
};

const findingsOf = (report: Record<string, unknown>): readonly Finding[] =>
  recordsOf(report['diagnostics']).map((diagnostic) => ({
    file: textOf(diagnostic['filename']),
    code: textOf(diagnostic['code']),
    note: textOf(diagnostic['note']),
  }));

const readRootConfig = async (): Promise<Record<string, unknown>> =>
  parsedRecord(readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'), '.oxlintrc.json');

describe('import cycles', () => {
  let status: number | null = null;
  let findings: readonly Finding[] = [];

  const cycleFindings = (name: string): readonly Finding[] =>
    findings.filter(({ code, file }) => code === CYCLE_CODE && file === `${FIXTURES}/${name}`);

  const noteOf = (name: string): string =>
    cycleFindings(name)
      .map(({ note }) => note)
      .join('\n');

  beforeAll(async () => {
    const run = runLintHost({
      bin: path.join(repoRoot, 'node_modules/.bin/oxlint'),
      args: ['-f', 'json', FIXTURES],
      cwd: repoRoot,
      label: 'oxlint import cycles',
    });
    status = run.status;
    findings = findingsOf(await parsedRecord(run.stdout, 'oxlint output'));
  }, HOST_TIMEOUT_MS);

  it('[IC-01] a cycle of two modules is reported on both with its path', () => {
    expect(cycleFindings('runtime-a.ts')).toHaveLength(1);
    expect(cycleFindings('runtime-b.ts')).toHaveLength(1);
    expect(noteOf('runtime-a.ts')).toContain(`${FIXTURES}/runtime-a.ts`);
    expect(noteOf('runtime-a.ts')).toContain(`${FIXTURES}/runtime-b.ts`);
  });

  it('[IC-02] a cycle of three modules is reported with every module on the path', () => {
    expect(cycleFindings('ring-a.ts')).toHaveLength(1);
    expect(noteOf('ring-a.ts')).toContain(`${FIXTURES}/ring-a.ts`);
    expect(noteOf('ring-a.ts')).toContain(`${FIXTURES}/ring-b.ts`);
    expect(noteOf('ring-a.ts')).toContain(`${FIXTURES}/ring-c.ts`);
  });

  it('[IC-03] modules that share an import are not a cycle', () => {
    expect(status).toBe(1);
    expect(cycleFindings('diamond-top.ts')).toEqual([]);
    expect(cycleFindings('diamond-left.ts')).toEqual([]);
    expect(cycleFindings('diamond-right.ts')).toEqual([]);
    expect(cycleFindings('diamond-base.ts')).toEqual([]);
  });

  it('[IC-04] modules that only import types from each other are not reported', () => {
    expect(status).toBe(1);
    expect(cycleFindings('types-a.ts')).toEqual([]);
    expect(cycleFindings('types-b.ts')).toEqual([]);
  });

  it('[IC-05] the root config turns the cycle rule on for every file', async () => {
    const config = await readRootConfig();
    expect(rulesOf(config)[CYCLE_RULE]).toEqual(['error', { ignoreTypes: true }]);
    expect(
      recordsOf(config['overrides']).filter((block) => Object.hasOwn(rulesOf(block), CYCLE_RULE)),
    ).toEqual([]);
  });
});
