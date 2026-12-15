import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  readFileText,
  writeTree,
} from './support/project.ts';
import {
  NOT_WRITTEN,
  OUTPUT_LIMIT,
  REPORT_FILE,
  SOURCE_RULE,
  STALE_REPORT,
  WRITE_WARNING,
  failingReport,
  footerOf,
  jsonLine,
  noteOf,
  ports,
  printedOf,
  projectWith,
} from './support/check-output-cap-fixtures.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

describe('check text output cap and be-check.jsonl', () => {
  it(
    '[CO-09] a file that cannot be written leaves findings and exit code alone and adds one warning line',
    async () => {
      const { dir, project, result } = await projectWith(5, 0);
      const plain = await promiseOfOp(runCheckCommand([], project, ports));
      await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
      const asked: string[] = [];
      const outcome = await promiseOfOp(runCheckCommand([], project, failingReport(asked)));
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
      const plain = await promiseOfOp(runCheckCommand(['--format=agent'], project, ports));
      const asked: string[] = [];
      const outcome = await promiseOfOp(
        runCheckCommand(['--format=agent'], project, failingReport(asked)),
      );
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
      const outcome = await promiseOfOp(
        runCheckCommand(['--format=json'], project, failingReport(asked)),
      );
      expect(outcome.exitCode).toBe(1);
      expect(outcome.lines).toStrictEqual([jsonLine(result)]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-13] a failed write never points the note at the file, and a stale file is left as it was',
    async () => {
      const { dir, project, result } = await projectWith(300, 0);
      await writeTree(dir, { [REPORT_FILE]: STALE_REPORT });
      const asked: string[] = [];
      const outcome = await promiseOfOp(runCheckCommand([], project, failingReport(asked)));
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

      const json = await promiseOfOp(
        runCheckCommand(['--format=json'], project, failingReport([])),
      );
      expect(json.lines).toStrictEqual([jsonLine(result)]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
