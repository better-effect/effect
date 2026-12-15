import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects } from './support/project.ts';
import {
  OUTPUT_LIMIT,
  SOURCE_RULE,
  WRITTEN,
  footerOf,
  noteOf,
  ports,
  printedOf,
  projectWith,
} from './support/check-output-cap-fixtures.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

describe('check text output cap and be-check.jsonl', () => {
  it(
    '[CO-01] 300 findings print 200 lines, one note with per-rule counts and a summary that counts all',
    async () => {
      const { project, result } = await projectWith(300, 0);
      const outcome = await promiseOfOp(runCheckCommand([], project, ports));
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
      const full = await promiseOfOp(runCheckCommand([], exact.project, ports));
      expect(full.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(printedOf(exact.result));
      expect(full.lines).toHaveLength(OUTPUT_LIMIT + 3);
      expect(full.lines.some((line) => line.includes('more not shown'))).toBe(false);

      const over = await projectWith(OUTPUT_LIMIT + 1, 0);
      const capped = await promiseOfOp(runCheckCommand([], over.project, ports));
      expect(capped.lines.slice(0, OUTPUT_LIMIT)).toStrictEqual(
        printedOf(over.result).slice(0, OUTPUT_LIMIT),
      );
      expect(capped.lines[OUTPUT_LIMIT]).toBe(noteOf(1, WRITTEN, `${SOURCE_RULE} ×1`));
      expect(capped.lines).toHaveLength(OUTPUT_LIMIT + 4);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
