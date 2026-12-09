import { afterAll, describe, expect, it } from '@rstest/core';
import { check, formatFinding, runCheckCommand, sortFindings } from '../src/check.ts';
import type { CheckFixHooks, FixGenerator } from '../src/check/fix.ts';
import type { Exec, ExecResult, Ports } from '../src/ports.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from '../src/types.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  failingWritePorts,
  listDir,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const OUTPUT_LIMIT = 200;
const REPORT_FILE = 'be-check.jsonl';
const SOURCE_RULE = '@better-effect/no-effect-import';
const LOCKFILE_RULE = 'CK-03';
const MANIFEST_RULE = 'CK-02';
const UNAVAILABLE_RULE = 'jscpd/unavailable';

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});
const LATE_SOURCE = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";
const CLEAN_SOURCE = 'export const clean = 1;\n';
const STALE_REPORT = '{"severity":"error","rule":"stale","file":"gone.ts","message":"old"}\n';

const idleExec: Exec = {
  run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};
const ports: Ports = { ...realPorts, exec: idleExec };

afterAll(cleanupProjects);

function lockfileOf(libs: number): string {
  const lines = ["lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:'];
  for (let n = 1; n <= libs; n += 1) {
    lines.push(`      lib-${String(n)}:`, '        specifier: 1.0.0', '        version: 1.0.0');
  }
  lines.push('packages:');
  for (let n = 1; n <= libs; n += 1) {
    lines.push(`  lib-${String(n)}@1.0.0:`, '    resolution: {integrity: sha512-aaa}');
    lines.push(`  '@effect/pkg-${String(n)}@0.1.0':`, '    resolution: {integrity: sha512-bbb}');
  }
  lines.push('snapshots:');
  for (let n = 1; n <= libs; n += 1) {
    lines.push(
      `  lib-${String(n)}@1.0.0:`,
      '    dependencies:',
      `      '@effect/pkg-${String(n)}': 0.1.0`,
    );
    lines.push(`  '@effect/pkg-${String(n)}@0.1.0': {}`);
  }
  lines.push('');
  return lines.join('\n');
}

function rootSources(count: number, from = 1): Record<string, string> {
  const files: Record<string, string> = {};
  for (let n = from; n < from + count; n += 1) {
    files[`f${String(n).padStart(3, '0')}.ts`] = LATE_SOURCE;
  }
  return files;
}

interface Fixture {
  readonly dir: string;
  readonly project: ProjectInfo;
  readonly result: CheckResult;
}

async function fixtureOf(files: Readonly<Record<string, string>>): Promise<Fixture> {
  const dir = await makeProject(files);
  const project = await projectInfo(dir);
  const result = await check(project, { strict: false, json: false }, ports);
  return { dir, project, result };
}

async function projectWith(findings: number, warnings: number): Promise<Fixture> {
  const files: Record<string, string> = {
    'package.json': CLEAN_PACKAGE,
    'clean.ts': CLEAN_SOURCE,
    ...rootSources(findings),
  };
  if (warnings > 0) files['pnpm-lock.yaml'] = lockfileOf(warnings);
  const fixture = await fixtureOf(files);
  expect(fixture.result.findings).toHaveLength(findings);
  expect(fixture.result.warnings).toHaveLength(warnings);
  return fixture;
}

function textLine(finding: CheckFinding, severity: 'error' | 'warn'): string {
  return severity === 'warn' ? `warning: ${formatFinding(finding)}` : formatFinding(finding);
}

function printedOf(result: CheckResult): string[] {
  return [
    ...sortFindings(result.findings).map((finding) => textLine(finding, 'error')),
    ...sortFindings(result.warnings).map((finding) => textLine(finding, 'warn')),
  ];
}

function jsonLine(result: CheckResult): string {
  return JSON.stringify({ presets: result.presets, findings: result.findings });
}

function footerOf(lines: readonly string[]): readonly string[] {
  return lines.slice(-2);
}

function reportLines(text: string): string[] {
  expect(text.endsWith('\n')).toBe(true);
  return text.slice(0, -1).split('\n');
}

async function reportOf(dir: string): Promise<string[]> {
  return reportLines(await readFileText(dir, REPORT_FILE));
}

function noteOf(hidden: number, where: string, counts: string): string {
  return `${String(hidden)} more not shown; ${where} (${counts})`;
}

const WRITTEN = 'the full list is in be-check.jsonl';
const NOT_WRITTEN = 'the full list could not be written, see the warning below';

const WRITE_WARNING =
  /^warning: be-check\.jsonl was not written: .+; an existing be-check\.jsonl is from an earlier run$/;

function failingReport(asked: string[]): Ports {
  const failing = failingWritePorts((path) => {
    asked.push(path);
    return path.includes('be-check.jsonl');
  });
  return { ...failing, exec: idleExec };
}

describe('check text output cap and be-check.jsonl', () => {
  it(
    '[CO-01] 300 findings print 200 lines, one note with per-rule counts and a summary that counts all',
    async () => {
      const { project, result } = await projectWith(300, 0);
      const outcome = await runCheckCommand([], project, ports);
      const printed = printedOf(result);
      expect(outcome.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(printed.slice(0, OUTPUT_LIMIT));
      expect(outcome.lines[OUTPUT_LIMIT]).toBe(noteOf(100, WRITTEN, `${SOURCE_RULE} ×100`));
      expect(outcome.lines).toHaveLength(OUTPUT_LIMIT + 4);
      expect(footerOf(outcome.lines)[0]).toMatch(/ of \d+ files still use Effect$/);
      expect(footerOf(outcome.lines)[1]).toBe('300 errors, 0 warnings, 0 autofixable.');
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-02] exactly 200 findings print with no note, and 201 print 200 with a note for the one left',
    async () => {
      const exact = await projectWith(OUTPUT_LIMIT, 0);
      const full = await runCheckCommand([], exact.project, ports);
      expect(full.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(printedOf(exact.result));
      expect(full.lines).toHaveLength(OUTPUT_LIMIT + 3);
      expect(full.lines.some((line) => line.includes('more not shown'))).toBe(false);

      const over = await projectWith(OUTPUT_LIMIT + 1, 0);
      const capped = await runCheckCommand([], over.project, ports);
      expect(capped.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(
        printedOf(over.result).slice(0, OUTPUT_LIMIT),
      );
      expect(capped.lines[OUTPUT_LIMIT]).toBe(noteOf(1, WRITTEN, `${SOURCE_RULE} ×1`));
      expect(capped.lines).toHaveLength(OUTPUT_LIMIT + 4);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-03] 150 findings and 100 warnings print findings first, 50 warnings, and a note for the 50 left',
    async () => {
      const { project, result } = await projectWith(150, 100);
      const outcome = await runCheckCommand([], project, ports);
      const printed = printedOf(result);
      expect(outcome.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(printed.slice(0, OUTPUT_LIMIT));
      expect(outcome.lines.slice(0, 150).some((line) => line.startsWith('warning: '))).toBe(false);
      expect(
        outcome.lines.slice(150, OUTPUT_LIMIT).every((line) => line.startsWith('warning: ')),
      ).toBe(true);
      expect(outcome.lines[OUTPUT_LIMIT]).toBe(noteOf(50, WRITTEN, `${LOCKFILE_RULE} ×50`));
      expect(outcome.lines).toHaveLength(OUTPUT_LIMIT + 4);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-03] hidden entries are counted per rule, most first, then by rule id',
    async () => {
      const { project, result } = await projectWith(203, 4);
      const outcome = await runCheckCommand([], project, ports);
      expect(outcome.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(
        printedOf(result).slice(0, OUTPUT_LIMIT),
      );
      expect(outcome.lines[OUTPUT_LIMIT]).toBe(
        noteOf(7, WRITTEN, `${LOCKFILE_RULE} ×4, ${SOURCE_RULE} ×3`),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-04] the file holds every finding and warning in the order the text prints them, in every format',
    async () => {
      const files = {
        'package.json': JSON.stringify({
          name: 'fixture',
          dependencies: { '@better-effect/core': '1.0.0', '@effect/platform': '1.0.0' },
        }),
        'src/late.ts': LATE_SOURCE,
        ...rootSources(199),
      };
      const { dir, project, result } = await fixtureOf(files);
      expect(result.findings).toHaveLength(201);
      expect(result.findings.at(-1)?.rule).toBe(MANIFEST_RULE);
      expect(result.warnings.map((warning) => warning.rule)).toStrictEqual([UNAVAILABLE_RULE]);
      expect(sortFindings(result.findings).at(-1)?.file).toBe('src/late.ts');
      const expected = [
        ...sortFindings(result.findings).map((finding) => ({ severity: 'error', ...finding })),
        ...sortFindings(result.warnings).map((warning) => ({ severity: 'warn', ...warning })),
      ];

      const text = await runCheckCommand([], project, ports);
      const fromText = await reportOf(dir);
      expect(fromText.map((line): unknown => JSON.parse(line))).toStrictEqual(expected);
      expect(text.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(
        printedOf(result).slice(0, OUTPUT_LIMIT),
      );
      expect(text.lines[OUTPUT_LIMIT]).toBe(
        noteOf(2, WRITTEN, `${SOURCE_RULE} ×1, ${UNAVAILABLE_RULE} ×1`),
      );
      const hiddenFromFile = fromText.slice(OUTPUT_LIMIT).map((line): unknown => JSON.parse(line));
      expect(hiddenFromFile).toStrictEqual(expected.slice(OUTPUT_LIMIT));

      for (const format of ['--format=json', '--format=agent']) {
        await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
        await runCheckCommand([format], project, ports);
        expect(await reportOf(dir)).toStrictEqual(fromText);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-04] each line has whole-word keys, and line only when the finding has one',
    async () => {
      const { dir, project } = await fixtureOf({
        'package.json': JSON.stringify({
          name: 'fixture',
          dependencies: { '@better-effect/core': '1.0.0', '@effect/platform': '1.0.0' },
        }),
        'src/late.ts': LATE_SOURCE,
      });
      await runCheckCommand([], project, ports);
      const entries = (await reportOf(dir)).map((line): Record<string, unknown> => {
        const parsed: unknown = JSON.parse(line);
        return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
      });
      const keysOf = (file: string): string[] =>
        Object.keys(
          entries.find((entry) => entry['file'] === file && entry['severity'] === 'error') ?? {},
        );
      expect(keysOf('src/late.ts')).toStrictEqual(['severity', 'rule', 'file', 'line', 'message']);
      expect(keysOf('package.json')).toStrictEqual(['severity', 'rule', 'file', 'message']);
      const warning = entries.find((entry) => entry['severity'] === 'warn');
      expect(warning?.['rule']).toBe(UNAVAILABLE_RULE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-05] a project with no findings gets an empty file, and a stale file is replaced',
    async () => {
      const { dir, project, result } = await projectWith(0, 0);
      expect(result.clean).toBe(true);
      await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
      const outcome = await runCheckCommand([], project, ports);
      expect(outcome.exitCode).toBe(0);
      await expect(readFileText(dir, REPORT_FILE)).resolves.toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-06] checking the same project twice writes byte-identical files',
    async () => {
      const { dir, project } = await projectWith(5, 3);
      await runCheckCommand([], project, ports);
      const first = await readFileText(dir, REPORT_FILE);
      await runCheckCommand([], project, ports);
      const second = await readFileText(dir, REPORT_FILE);
      expect(first).not.toBe('');
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-07] [regression] only warnings exit 0',
    async () => {
      const { project, result } = await projectWith(0, 3);
      expect(result.exitCode).toBe(0);
      const outcome = await runCheckCommand([], project, ports);
      expect(outcome.exitCode).toBe(0);
      expect(outcome.lines.filter((line) => line.startsWith('warning: '))).toHaveLength(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const REJECTED_ARGUMENTS: readonly (readonly [string, readonly string[]])[] = [
    ['a batch size of zero', ['--batch-size', '0']],
    ['an unknown option', ['--no-such-option']],
  ];
  for (const [name, args] of REJECTED_ARGUMENTS) {
    it(
      `[CO-08] [regression] ${name} exits 2 and neither writes nor changes the file`,
      async () => {
        const { dir, project } = await projectWith(3, 0);
        const before = await runCheckCommand(args, project, ports);
        expect(before.exitCode).toBe(2);
        expect(await listDir(dir, '.')).not.toContain(REPORT_FILE);

        await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
        const after = await runCheckCommand(args, project, ports);
        expect(after.exitCode).toBe(2);
        await expect(readFileText(dir, REPORT_FILE)).resolves.toBe(STALE_REPORT);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[CO-09] a file that cannot be written leaves findings and exit code alone and adds one warning line',
    async () => {
      const { dir, project, result } = await projectWith(5, 0);
      const plain = await runCheckCommand([], project, ports);
      await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
      const asked: string[] = [];
      const outcome = await runCheckCommand([], project, failingReport(asked));
      expect(asked.length).toBeGreaterThan(0);
      expect(asked.some((path) => path.includes(REPORT_FILE))).toBe(true);
      expect(outcome.exitCode).toBe(plain.exitCode);
      expect(outcome.lines.slice(0, 5)).toStrictEqual(printedOf(result));
      expect(footerOf(outcome.lines)).toStrictEqual(footerOf(plain.lines));
      expect(outcome.lines.at(-3)).toMatch(WRITE_WARNING);
      expect(outcome.lines).toHaveLength(plain.lines.length + 1);
      await expect(readFileText(dir, REPORT_FILE)).resolves.toBe(STALE_REPORT);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-09] agent output ends with the same warning line after its last line',
    async () => {
      const { project } = await projectWith(5, 0);
      const plain = await runCheckCommand(['--format=agent'], project, ports);
      const asked: string[] = [];
      const outcome = await runCheckCommand(['--format=agent'], project, failingReport(asked));
      expect(asked.some((path) => path.includes(REPORT_FILE))).toBe(true);
      expect(outcome.exitCode).toBe(plain.exitCode);
      expect(outcome.lines.slice(0, -1)).toStrictEqual(plain.lines);
      expect(outcome.lines.at(-1)).toMatch(WRITE_WARNING);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-09b] [regression] json output stays one object when the file cannot be written',
    async () => {
      const { project, result } = await projectWith(5, 0);
      const asked: string[] = [];
      const outcome = await runCheckCommand(['--format=json'], project, failingReport(asked));
      expect(outcome.exitCode).toBe(1);
      expect(outcome.lines).toStrictEqual([jsonLine(result)]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-10] [regression] json prints all 300 findings and agent keeps its batch lines',
    async () => {
      const { project, result } = await projectWith(300, 0);
      const json = await runCheckCommand(['--format=json'], project, ports);
      expect(json.lines).toStrictEqual([jsonLine(result)]);
      expect(Reflect.get(Object(JSON.parse(json.lines[0] ?? '{}')), 'findings')).toHaveLength(300);

      const agent = await runCheckCommand(['--format=agent'], project, ports);
      expect(agent.lines).toHaveLength(11);
      expect(agent.lines.at(-1)).toBe(
        '290 more findings remain; fix this batch, commit, then run `better-effect check --format=agent` again.',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-11] --fix lines come first, the cap counts only findings and warnings, and the file lists what remains',
    async () => {
      const { dir, project } = await projectWith(202, 0);
      const drop: FixGenerator = {
        id: 'drop',
        generate: async ({ read }) => [
          {
            file: 'f001.ts',
            text: (await read('f001.ts'))?.replace(LATE_SOURCE, CLEAN_SOURCE) ?? '',
          },
        ],
      };
      const hooks: CheckFixHooks = { generators: [drop] };
      const outcome = await runCheckCommand(['--fix', '--yes'], project, ports, hooks);
      expect(outcome.lines[0]).toBe('fixed: f001.ts (drop)');
      expect(outcome.lines.slice(1, OUTPUT_LIMIT + 1).every((line) => line.startsWith('f'))).toBe(
        true,
      );
      expect(outcome.lines[OUTPUT_LIMIT + 1]).toBe(noteOf(1, WRITTEN, `${SOURCE_RULE} ×1`));
      expect(outcome.lines).toHaveLength(OUTPUT_LIMIT + 5);
      const remaining = await reportOf(dir);
      expect(remaining).toHaveLength(201);
      expect(remaining.some((line) => line.includes('"file":"f001.ts"'))).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-13] a failed write never points the note at the file, and a stale file is left as it was',
    async () => {
      const { dir, project, result } = await projectWith(300, 0);
      await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
      const asked: string[] = [];
      const outcome = await runCheckCommand([], project, failingReport(asked));
      expect(asked.some((path) => path.includes(REPORT_FILE))).toBe(true);
      expect(outcome.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(
        printedOf(result).slice(0, OUTPUT_LIMIT),
      );
      expect(outcome.lines[OUTPUT_LIMIT]).toBe(noteOf(100, NOT_WRITTEN, `${SOURCE_RULE} ×100`));
      expect(outcome.lines.at(-3)).toMatch(WRITE_WARNING);
      expect(outcome.lines.at(-2)).toMatch(/ of \d+ files still use Effect$/);
      expect(outcome.lines.at(-1)).toBe('300 errors, 0 warnings, 0 autofixable.');
      expect(outcome.exitCode).toBe(1);
      await expect(readFileText(dir, REPORT_FILE)).resolves.toBe(STALE_REPORT);

      const json = await runCheckCommand(['--format=json'], project, failingReport([]));
      expect(json.lines).toStrictEqual([jsonLine(result)]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
