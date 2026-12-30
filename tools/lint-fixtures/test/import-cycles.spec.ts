import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { parseJson } from '@better-effect/tools-io/script-io';
import { runLintHost } from '@better-effect/tools-lint-rules/lint-host-run';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

const FIXTURES = 'tools/lint-fixtures/cycles';
const CYCLE_CODE = 'import(no-cycle)';
const CYCLE_RULE = 'import/no-cycle';
const MOVED_RULES: readonly string[] = [
  CYCLE_RULE,
  'import/default',
  'import/namespace',
  'unicorn/no-thenable',
];
const HOST_TIMEOUT_MS = 60_000;
const LINT_SOURCES = 'packages/lint/src';

interface Finding {
  readonly file: string;
  readonly code: string;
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
  }));

const reportLines = ({ messages }: ESLint.LintResult): readonly string[] =>
  messages.map(({ ruleId, message }) => `${ruleId ?? 'no rule'}: ${message}`);

const readRootConfig = async (): Promise<Record<string, unknown>> =>
  parsedRecord(readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'), '.oxlintrc.json');

describe('import resolution rules and no-thenable in ESLint', () => {
  const eslint = new ESLint({
    cwd: repoRoot,
    overrideConfigFile: path.join(repoRoot, 'eslint.config.ts'),
    overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
    ruleFilter: ({ ruleId }) => MOVED_RULES.includes(ruleId),
  });
  let reports: ReadonlyMap<string, readonly string[]> = new Map();

  const reportsOf = (name: string): readonly string[] | undefined =>
    reports.get(path.join(repoRoot, FIXTURES, name));

  const reportsOfText = async (lines: readonly string[]): Promise<readonly string[]> => {
    const results = await eslint.lintText(`${lines.join('\n')}\n`, {
      filePath: path.join(repoRoot, FIXTURES, 'probe.ts'),
    });
    expect(results).toHaveLength(1);
    return results.flatMap((result) => reportLines(result));
  };

  beforeAll(async () => {
    const results = await eslint.lintFiles([FIXTURES]);
    reports = new Map(results.map((result) => [result.filePath, reportLines(result)]));
  }, HOST_TIMEOUT_MS);

  it('[IC-01] a cycle of two modules is reported on both', () => {
    expect(reportsOf('runtime-a.ts')).toEqual(['import/no-cycle: Dependency cycle detected']);
    expect(reportsOf('runtime-b.ts')).toEqual(['import/no-cycle: Dependency cycle detected']);
  });

  it('[IC-02] a cycle of three modules is reported on each with the module between', () => {
    expect(reportsOf('ring-a.ts')).toEqual([
      'import/no-cycle: Dependency cycle via "./ring-c.ts:1"',
    ]);
    expect(reportsOf('ring-b.ts')).toEqual([
      'import/no-cycle: Dependency cycle via "./ring-a.ts:1"',
    ]);
    expect(reportsOf('ring-c.ts')).toEqual([
      'import/no-cycle: Dependency cycle via "./ring-b.ts:1"',
    ]);
  });

  it('[IC-03] [regression] modules that share an import are not a cycle', () => {
    expect(reportsOf('diamond-top.ts')).toEqual([]);
    expect(reportsOf('diamond-left.ts')).toEqual([]);
    expect(reportsOf('diamond-right.ts')).toEqual([]);
    expect(reportsOf('diamond-base.ts')).toEqual([]);
  });

  it('[IC-04] [regression] modules that only import types from each other are not reported', () => {
    expect(reportsOf('types-a.ts')).toEqual([]);
    expect(reportsOf('types-b.ts')).toEqual([]);
  });

  it('[IC-05] the root ESLint config turns the cycle rule on and the root oxlint config does not name it', async () => {
    const eslintConfig: unknown = await eslint.calculateConfigForFile(
      path.join(repoRoot, FIXTURES, 'ring-a.ts'),
    );
    const eslintRules = isRecord(eslintConfig) ? rulesOf(eslintConfig) : {};
    expect(eslintRules[CYCLE_RULE]).toEqual([2]);
    const oxlintConfig = await readRootConfig();
    const oxlintBlocks = [oxlintConfig, ...recordsOf(oxlintConfig['overrides'])];
    expect(Object.keys(rulesOf(oxlintConfig)).length).toBeGreaterThan(0);
    expect(oxlintBlocks.filter((block) => Object.hasOwn(rulesOf(block), CYCLE_RULE))).toEqual([]);
  });

  it('[IC-08] a default import of a package that only re-exports names is reported', async () => {
    const found = await reportsOfText([
      "import core from '@better-effect/core';",
      '',
      'export const value = core;',
    ]);
    expect(found).toEqual([
      'import/default: No default export found in imported module "@better-effect/core".',
    ]);
  });

  it('[IC-09] a member that the module does not export is reported on a namespace import', async () => {
    const found = await reportsOfText([
      "import * as diamond from './diamond-base.ts';",
      '',
      'export const value = diamond.missing;',
    ]);
    expect(found).toEqual([
      "import/namespace: 'missing' not found in imported namespace 'diamond'.",
    ]);
  });

  it('[IC-10] [regression] an object with a then method is reported', async () => {
    const found = await reportsOfText(['export const value = {', '  then(): void {},', '};']);
    expect(found).toEqual(['unicorn/no-thenable: Do not add `then` to an object.']);
  });

  it('[IC-11] [regression] a member that the module exports is not reported on a namespace import', async () => {
    const found = await reportsOfText([
      "import * as diamond from './diamond-base.ts';",
      '',
      'export const value = diamond.base();',
    ]);
    expect(found).toEqual([]);
  });
});

describe('type-only import cycles in @better-effect/lint', () => {
  let findings: readonly Finding[] = [];

  const cycleFiles = (prefix: string): readonly string[] =>
    findings
      .filter(({ code, file }) => code === CYCLE_CODE && file.startsWith(prefix))
      .map(({ file }) => file);

  beforeAll(async () => {
    const configDir = mkdtempSync(path.join(tmpdir(), 'type-cycles-'));
    try {
      const configPath = path.join(configDir, 'oxlintrc.json');
      writeFileSync(
        configPath,
        JSON.stringify({
          plugins: ['import'],
          rules: { [CYCLE_RULE]: ['error', { ignoreTypes: false }] },
        }),
      );
      const run = runLintHost({
        bin: path.join(repoRoot, 'node_modules/.bin/oxlint'),
        args: ['-c', configPath, '-f', 'json', LINT_SOURCES, FIXTURES],
        cwd: repoRoot,
        label: 'oxlint type-only import cycles',
      });
      findings = findingsOf(await parsedRecord(run.stdout, 'oxlint output'));
    } finally {
      rmSync(configDir, { recursive: true, force: true });
    }
  }, HOST_TIMEOUT_MS);

  it('[IC-06] no module of packages/lint/src is in a cycle, type imports included', () => {
    expect(cycleFiles(`${LINT_SOURCES}/`)).toEqual([]);
  });

  it('[IC-07] [regression] the same run reports two modules that import only types from each other', () => {
    expect(cycleFiles(`${FIXTURES}/types-`).toSorted()).toEqual([
      `${FIXTURES}/types-a.ts`,
      `${FIXTURES}/types-b.ts`,
    ]);
  });
});
