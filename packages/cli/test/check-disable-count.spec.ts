// `better-effect check` counts the lint disable comments of the files it lints (DL-249, #337).
//
// This BDD description is the source the unit tests are written from. Each case is one
// criterion of issue #337 (DC-01 to DC-04). Valid: a disable with a rule and with no reason is
// counted in every file; prose and strings are not counted; the count is printed on the progress
// line. Invalid: a bare disable is two findings and does not mark the file as using Effect.

import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
} from './support/project.ts';

const NO_FLAGS = { strict: false, json: false } as const;

const PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const SOURCE_A = [
  "import { op } from '@better-effect/core';",
  '// eslint-disable-next-line no-console -- the CLI prints to stdout',
  'console.log(1);',
  '/* oxlint-disable no-console -- a debug script */',
  "export const noop = op<{ errors: never }>('noop')(async () => 1);",
  '',
].join('\n');

const SOURCE_B = [
  '/* eslint-disable */',
  "import { op } from '@better-effect/core';",
  "export const other = op<{ errors: never }>('other')(async () => 2);",
  '',
].join('\n');

const PROSE_ONLY = [
  "import { op } from '@better-effect/core';",
  '// an eslint-disable comment needs a reason',
  "export const text = '// eslint-disable-next-line';",
  "export const noop = op<{ errors: never }>('noop')(async () => 1);",
  '',
].join('\n');

afterAll(cleanupProjects);

describe('check counts the lint disable comments', () => {
  it(
    '[DC-01] two forms, with and without a reason, in two files give progress.disables 3',
    async () => {
      const dir = await makeProject({
        'src/a.ts': SOURCE_A,
        'src/b.ts': SOURCE_B,
        'package.json': PACKAGE,
      });
      const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
      expect(result.progress.disables).toBe(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DC-02] prose and strings are not counted',
    async () => {
      const dir = await makeProject({ 'src/a.ts': PROSE_ONLY, 'package.json': PACKAGE });
      const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
      expect(result.progress.disables).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DC-03] a bare disable is two findings and does not mark the file as using Effect',
    async () => {
      const dir = await makeProject({ 'src/b.ts': SOURCE_B, 'package.json': PACKAGE });
      const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
      expect(result.findings.map((finding) => [finding.file, finding.rule])).toStrictEqual([
        ['src/b.ts', '@better-effect/disable-needs-reason'],
        ['src/b.ts', '@better-effect/disable-needs-reason'],
      ]);
      expect(result.progress.filesWithEffect).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DC-04] the text report prints the count on its progress line',
    async () => {
      const dir = await makeProject({ 'src/a.ts': SOURCE_A, 'package.json': PACKAGE });
      const outcome = await runCheckCommand([], await projectInfo(dir), realPorts);
      expect(outcome.lines.slice(-2)).toStrictEqual([
        '0 of 1 files still use Effect, 2 lint disables',
        '0 errors, 0 warnings, 0 autofixable.',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
