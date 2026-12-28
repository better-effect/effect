import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand, sortFindings } from '../src/check.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects } from './support/project.ts';
import {
  LATE_SOURCE,
  LOCKFILE_RULE,
  MANIFEST_RULE,
  OUTPUT_LIMIT,
  SOURCE_RULE,
  WRITTEN,
  fixtureOf,
  jsonLine,
  noteOf,
  ports,
  printedOf,
  projectWith,
  rootSources,
} from './support/check-output-cap-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

describe('check text output cap and be-check.jsonl', () => {
  it(
    '[CO-03] 150 findings and 100 warnings print findings first, 50 warnings, and a note for the 50 left',
    async () => {
      const { project, result } = await projectWith(150, 100);
      const outcome = await valueOfOp(runCheckCommand([], project, ports));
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
      const outcome = await valueOfOp(runCheckCommand([], project, ports));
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
    '[CO-1417-1] [regression] rules with equal hidden counts are listed by rule id, not in the order they are found',
    async () => {
      const { project, result } = await fixtureOf({
        'package.json': JSON.stringify({ dependencies: { '@effect/platform': '1.0.0' } }),
        ...rootSources(OUTPUT_LIMIT),
        'z001.ts': LATE_SOURCE,
      });
      const hidden = sortFindings(result.findings).slice(OUTPUT_LIMIT);
      expect(hidden.map((finding) => finding.rule)).toStrictEqual([MANIFEST_RULE, SOURCE_RULE]);
      expect(result.warnings).toStrictEqual([]);
      const outcome = await valueOfOp(runCheckCommand([], project, ports));
      expect(outcome.lines[OUTPUT_LIMIT]).toBe(
        noteOf(2, WRITTEN, `${SOURCE_RULE} ×1, ${MANIFEST_RULE} ×1`),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CO-10] [regression] json prints all 300 findings and agent keeps its batch lines',
    async () => {
      const { project, result } = await projectWith(300, 0);
      const json = await valueOfOp(runCheckCommand(['--format=json'], project, ports));
      expect(json.lines).toStrictEqual([jsonLine(result)]);
      expect(Reflect.get(Object(JSON.parse(json.lines[0] ?? '{}')), 'findings')).toHaveLength(300);

      const agent = await valueOfOp(runCheckCommand(['--format=agent'], project, ports));
      expect(agent.lines).toHaveLength(11);
      expect(agent.lines.at(-1)).toBe(
        '290 more findings remain; fix this batch, commit, then run `better-effect check --format=agent` again.',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
