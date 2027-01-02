import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  check,
  checkWithLookup,
  formatFinding,
  runCheckCommand,
  sortFindings,
  textReport,
} from '../src/check.ts';
import {
  autofixableCount,
  catalogueMissingFindings,
  withCatalogueCheck,
} from '../src/check/catalogue.ts';
import type { CatalogueLookup } from '../src/check/catalogue.ts';
import type { CheckFinding, CheckResult } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  quietTscPorts,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const MISSING_RULE = 'be/catalogue-missing';

const NO_FLAGS = { strict: false, json: false } as const;

const CLEAN_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const noop = op<{ errors: never }>('noop')(async () => 1);",
  '',
].join('\n');

const LATE_SOURCE = [
  "import { Schedule } from 'effect/Schedule';",
  'export const later = Schedule;',
  '',
].join('\n');

const TAG_SOURCE = 'export const read = (value: { _tag: string }): string => value._tag;\n';

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const PLATFORM_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0', '@effect/platform': '0.1.0' },
});

const LOCKFILE = [
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    dependencies:',
  '      some-lib:',
  '        specifier: 1.0.0',
  '        version: 1.0.0',
  'packages:',
  '  some-lib@1.0.0:',
  '    resolution: {integrity: sha512-aaa}',
  "  '@effect/platform@0.1.0':",
  '    resolution: {integrity: sha512-bbb}',
  'snapshots:',
  '  some-lib@1.0.0:',
  '    dependencies:',
  "      '@effect/platform': 0.1.0",
  "  '@effect/platform@0.1.0': {}",
  '',
].join('\n');

const LATE_PROJECT: Readonly<Record<string, string>> = {
  'src/late.ts': LATE_SOURCE,
  'package.json': CLEAN_PACKAGE,
};

const UNORDERED_PROJECT: Readonly<Record<string, string>> = {
  'src/a.ts': CLEAN_SOURCE,
  'src/late.ts': LATE_SOURCE,
  'package.json': PLATFORM_PACKAGE,
  'pnpm-lock.yaml': LOCKFILE,
};

const NO_ROWS: CatalogueLookup = () => undefined;

function lookupOf(fixes: Readonly<Record<string, string>>): CatalogueLookup {
  const rows = new Map(Object.entries(fixes));
  return (id) => {
    const fix = rows.get(id);
    return fix === undefined ? undefined : { fix };
  };
}

function finding(rule: string, file = 'src/a.ts', line = 1, message = 'm'): CheckFinding {
  return { rule, file, line, message };
}

function summaryOfPlace(found: CheckFinding): string {
  return `${found.file}:${String(found.line ?? 0)} ${found.rule} ${found.message}`;
}

function asSet(findings: readonly CheckFinding[]): readonly string[] {
  return findings.map(summaryOfPlace).toSorted();
}

const isFinding = (value: unknown): value is CheckFinding =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'rule') === 'string' &&
  typeof Reflect.get(value, 'file') === 'string' &&
  typeof Reflect.get(value, 'message') === 'string';

function parseFindings(line: string | undefined): readonly CheckFinding[] {
  const parsed: unknown = JSON.parse(String(line));
  const findings: unknown = Reflect.get(Object(parsed), 'findings');
  if (!Array.isArray(findings) || !findings.every(isFinding)) {
    return unreachable('the json output has no list of findings');
  }
  return findings;
}

afterAll(cleanupProjects);

describe('check sorted output and summary', () => {
  it(
    '[CS-01] the text output orders errors by file and prints warnings after them',
    async () => {
      const dir = await makeProject(UNORDERED_PROJECT);
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings.map((found) => found.file)).toStrictEqual([
        'src/late.ts',
        'package.json',
      ]);
      expect(result.warnings.map((warning) => warning.rule)).toStrictEqual(['CK-03']);
      const outcome = await valueOfOp(runCheckCommand([], await projectInfo(dir), quietTscPorts));
      expect(outcome.lines[0]).toMatch(/^package\.json: CK-02: /);
      expect(outcome.lines[1]).toMatch(/^src\/late\.ts:1: @better-effect\/no-effect-import: /);
      expect(outcome.lines[2]).toMatch(/^warning: pnpm-lock\.yaml: CK-03: /);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CS-02] findings are ordered by file, line, rule and message without changing the input', () => {
    const input = [
      finding('B', 'src/b.ts', 1),
      finding('B', 'src/a.ts', 9),
      finding('B', 'src/a.ts', 3),
      finding('A', 'src/a.ts', 3, 'z'),
      finding('A', 'src/a.ts', 3, 'k'),
    ];
    const before = input.map(summaryOfPlace);
    expect(sortFindings(input).map(summaryOfPlace)).toStrictEqual([
      'src/a.ts:3 A k',
      'src/a.ts:3 A z',
      'src/a.ts:3 B m',
      'src/a.ts:9 B m',
      'src/b.ts:1 B m',
    ]);
    expect(input.map(summaryOfPlace)).toStrictEqual(before);
  });

  it(
    '[CS-03] the output ends with the progress line and a summary without a next step',
    async () => {
      const dir = await makeProject(LATE_PROJECT);
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      const outcome = await valueOfOp(runCheckCommand([], await projectInfo(dir), quietTscPorts));
      expect(outcome.lines.slice(-2)).toStrictEqual([
        `1 of ${String(result.progress.files)} files still use Effect`,
        '1 errors, 0 warnings, 0 autofixable.',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CS-03] the summary names the fix command when a finding is autofixable and no file uses Effect',
    async () => {
      const dir = await makeProject({ 'src/tag.ts': TAG_SOURCE, 'package.json': CLEAN_PACKAGE });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings.map((found) => found.rule)).toStrictEqual([
        '@better-effect/no-underscore-tag',
      ]);
      const outcome = await valueOfOp(runCheckCommand([], await projectInfo(dir), quietTscPorts));
      expect(outcome.lines.slice(-2)).toStrictEqual([
        `0 of ${String(result.progress.files)} files still use Effect`,
        '1 errors, 0 warnings, 1 autofixable. Next: better-effect check --fix',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CS-04] a clean project prints the progress line and an empty summary',
    async () => {
      const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
      const outcome = await valueOfOp(runCheckCommand([], await projectInfo(dir), quietTscPorts));
      expect(outcome).toStrictEqual({
        exitCode: 0,
        lines: [
          'presets: strict',
          '0 of 1 files still use Effect',
          '0 errors, 0 warnings, 0 autofixable.',
        ],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CS-05] only findings whose catalogue row says fix are autofixable', () => {
    const lookup = lookupOf({ fixable: 'fix', suggested: 'suggestion', plain: 'none' });
    const findings = [
      finding('@better-effect/fixable'),
      finding('@better-effect/fixable', 'src/b.ts'),
      finding('@better-effect/suggested'),
      finding('@better-effect/plain'),
      finding('@better-effect/unknown'),
      finding('CK-02', 'package.json'),
    ];
    expect(autofixableCount(findings, lookup)).toBe(2);
    expect(autofixableCount([], lookup)).toBe(0);
  });

  it(
    '[CS-06] the json output is sorted like the text output',
    async () => {
      const dir = await makeProject(UNORDERED_PROJECT);
      const outcome = await valueOfOp(
        runCheckCommand(['--format=json'], await projectInfo(dir), quietTscPorts),
      );
      expect(parseFindings(outcome.lines[0]).map((found) => found.file)).toStrictEqual([
        'package.json',
        'src/late.ts',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CS-06b] [regression] the json output holds the findings of the check',
    async () => {
      const dir = await makeProject(UNORDERED_PROJECT);
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      const outcome = await valueOfOp(
        runCheckCommand(['--format=json'], await projectInfo(dir), quietTscPorts),
      );
      expect(outcome.lines).toHaveLength(1);
      expect(asSet(parseFindings(outcome.lines[0]))).toStrictEqual(asSet(result.findings));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CS-07] [regression] each rule without a catalogue row gives one finding that says to add the row', () => {
    const missing = catalogueMissingFindings(
      [
        finding('@better-effect/made-up'),
        finding('@better-effect/made-up', 'src/b.ts'),
        finding('@better-effect/made-up', 'src/c.ts'),
        finding('@better-effect/made-up-too'),
      ],
      NO_ROWS,
    );
    expect(missing.map((found) => `${found.rule} ${found.file}`).toSorted()).toStrictEqual([
      `${MISSING_RULE} @better-effect/made-up`,
      `${MISSING_RULE} @better-effect/made-up-too`,
    ]);
    for (const found of missing) {
      expect(found.message).toBe(
        `Rule ${found.file} has no row in the catalogue of @better-effect/lint, so it has no agreed message. Add a row for it to the catalogue.`,
      );
    }
  });

  it('[CS-08] other tools and known rules need no catalogue row', () => {
    const findings = [
      finding('CK-02', 'package.json'),
      finding('be/no-top-level-await'),
      finding('jscpd/duplicate'),
      finding('@better-effect/no-effect-import'),
    ];
    expect(
      catalogueMissingFindings(findings, lookupOf({ 'no-effect-import': 'none' })),
    ).toStrictEqual([]);
  });

  it('[CS-09] an empty list gives nothing and a bare package prefix counts as a missing rule', () => {
    expect(catalogueMissingFindings([], NO_ROWS)).toStrictEqual([]);
    const missing = catalogueMissingFindings([finding('@better-effect/')], NO_ROWS);
    expect(missing.map((found) => `${found.rule} ${found.file}`)).toStrictEqual([
      `${MISSING_RULE} @better-effect/`,
    ]);
  });

  it(
    '[CS-10] a check whose catalogue lacks the rule of a finding fails with one more error',
    async () => {
      const dir = await makeProject(LATE_PROJECT);
      const result = await valueOfOp(
        checkWithLookup(await projectInfo(dir), NO_FLAGS, realPorts, undefined, NO_ROWS),
      );
      expect(result.findings.map((found) => found.rule)).toStrictEqual([
        '@better-effect/no-effect-import',
        MISSING_RULE,
      ]);
      expect(result.findings[1]?.file).toBe('@better-effect/no-effect-import');
      expect(result.warnings).toStrictEqual([]);
      expect(autofixableCount(result.findings, NO_ROWS)).toBe(0);
      expect(result.clean).toBe(false);
      expect(result.exitCode).toBe(1);
      const report = textReport(result, NO_ROWS);
      expect(report).toHaveLength(5);
      expect(report.slice(-2)).toStrictEqual([
        `1 of ${String(result.progress.files)} files still use Effect`,
        '2 errors, 0 warnings, 0 autofixable.',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CS-11a] [regression] the agent output keeps its batch and last line',
    async () => {
      const dir = await makeProject(UNORDERED_PROJECT);
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      const outcome = await valueOfOp(
        runCheckCommand(['--format=agent'], await projectInfo(dir), quietTscPorts),
      );
      expect(outcome.lines).toStrictEqual([
        ...result.findings.map(formatFinding).toSorted(),
        'This batch holds the last 2 findings; fix them, commit, then run `better-effect check --format=agent` again to confirm that none remain.',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CS-11b] [regression] a run whose rules are all in the catalogue reports no missing row',
    async () => {
      const dir = await makeProject(LATE_PROJECT);
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings.map((found) => found.rule)).toStrictEqual([
        '@better-effect/no-effect-import',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CS-13] a warning of a rule without a catalogue row fails the run and stays a warning', () => {
    const warning = finding('@better-effect/made-up');
    const result: CheckResult = {
      findings: [],
      warnings: [warning],
      clean: true,
      progress: { files: 1, filesWithEffect: 0 },
      exitCode: 0,
    };
    const checked = withCatalogueCheck(result, { findings: [], warnings: [warning] }, NO_ROWS);
    expect(checked.findings.map((found) => `${found.rule} ${found.file}`)).toStrictEqual([
      `${MISSING_RULE} @better-effect/made-up`,
    ]);
    expect(checked.warnings).toStrictEqual([warning]);
    expect(checked.clean).toBe(false);
    expect(checked.exitCode).toBe(1);
  });

  it('[CS-13] a rule found as an error and as a warning is reported missing once', () => {
    const error = finding('@better-effect/made-up');
    const warning = finding('@better-effect/made-up', 'src/b.ts');
    const result: CheckResult = {
      findings: [error],
      warnings: [warning],
      clean: false,
      progress: { files: 2, filesWithEffect: 2 },
      exitCode: 1,
    };
    const checked = withCatalogueCheck(result, { findings: [error], warnings: [warning] }, NO_ROWS);
    expect(checked.findings.map((found) => found.rule)).toStrictEqual([error.rule, MISSING_RULE]);
    expect(checked.warnings).toStrictEqual([warning]);
  });

  it('[CS-13] a result whose rules all have rows is returned unchanged', () => {
    const warning = finding('@better-effect/made-up');
    const result: CheckResult = {
      findings: [],
      warnings: [warning],
      clean: true,
      progress: { files: 1, filesWithEffect: 0 },
      exitCode: 0,
    };
    const known = lookupOf({ 'made-up': 'none' });
    expect(withCatalogueCheck(result, { findings: [], warnings: [warning] }, known)).toStrictEqual(
      result,
    );
  });
});
