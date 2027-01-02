import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand, sortFindings } from '../src/check.ts';
import type { CheckFixHooks, FixGenerator } from '../src/check/fix.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  listDir,
  readFileText,
  writeTree,
} from './support/project.ts';
import {
  CLEAN_SOURCE,
  LATE_SOURCE,
  MANIFEST_RULE,
  OUTPUT_LIMIT,
  REPORT_FILE,
  SOURCE_RULE,
  STALE_REPORT,
  UNAVAILABLE_RULE,
  WRITTEN,
  fixtureOf,
  noteOf,
  ports,
  printedOf,
  projectWith,
  reportOf,
  rootSources,
} from './support/check-output-cap-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

describe('check text output cap and be-check.jsonl', () => {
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

      const text = await valueOfOp(runCheckCommand([], project, ports));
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
        await valueOfOp(runCheckCommand([format], project, ports));
        expect(await reportOf(dir)).toStrictEqual(fromText);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-04] [regression] each line has whole-word keys, and line only when the finding has one',
    async () => {
      const { dir, project } = await fixtureOf({
        'package.json': JSON.stringify({
          name: 'fixture',
          dependencies: { '@better-effect/core': '1.0.0', '@effect/platform': '1.0.0' },
        }),
        'src/late.ts': LATE_SOURCE,
      });
      await valueOfOp(runCheckCommand([], project, ports));
      const entries = (await reportOf(dir)).map((line): Record<string, unknown> => {
        const parsed: unknown = JSON.parse(line);
        return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
      });
      const keysOf = (file: string): string[] =>
        Object.keys(
          entries.find((entry) => entry['file'] === file && entry['severity'] === 'error') ?? {},
        ).toSorted();
      expect(entries).toHaveLength(3);
      expect(keysOf('src/late.ts')).toStrictEqual(['file', 'line', 'message', 'rule', 'severity']);
      expect(keysOf('package.json')).toStrictEqual(['file', 'message', 'rule', 'severity']);
      const warning = entries.find((entry) => entry['severity'] === 'warn');
      expect(warning?.['rule']).toBe(UNAVAILABLE_RULE);
      expect(Object.keys(warning ?? {}).toSorted()).toStrictEqual(keysOf('package.json'));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-05] a project with no findings gets an empty file, and a stale file is replaced',
    async () => {
      const { dir, project, result } = await projectWith(0, 0);
      expect(result.clean).toBe(true);
      await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
      const outcome = await valueOfOp(runCheckCommand([], project, ports));
      expect(outcome.exitCode).toBe(0);
      await expect(readFileText(dir, REPORT_FILE)).resolves.toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-06] [regression] checking the same project twice writes byte-identical files',
    async () => {
      const { dir, project } = await projectWith(5, 3);
      await valueOfOp(runCheckCommand([], project, ports));
      const first = await readFileText(dir, REPORT_FILE);
      expect(first).not.toBe('');
      await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
      await valueOfOp(runCheckCommand([], project, ports));
      const second = await readFileText(dir, REPORT_FILE);
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-07] [regression] only warnings exit 0',
    async () => {
      const { project, result } = await projectWith(0, 3);
      expect(result.exitCode).toBe(0);
      const outcome = await valueOfOp(runCheckCommand([], project, ports));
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
        const before = await valueOfOp(runCheckCommand(args, project, ports));
        expect(before.exitCode).toBe(2);
        expect(await listDir(dir, '.')).not.toContain(REPORT_FILE);

        await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
        const after = await valueOfOp(runCheckCommand(args, project, ports));
        expect(after.exitCode).toBe(2);
        await expect(readFileText(dir, REPORT_FILE)).resolves.toBe(STALE_REPORT);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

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
      const outcome = await valueOfOp(runCheckCommand(['--fix', '--yes'], project, ports, hooks));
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
});
