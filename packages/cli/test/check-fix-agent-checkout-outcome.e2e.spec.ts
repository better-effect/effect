import { afterAll, describe, expect, it } from '@rstest/core';
import {
  AGENT_TEST_TIMEOUT_MS,
  FIXED_SOURCE,
  LATE_SOURCE,
  OTHER_SOURCE,
  batchSubject,
  checkAfter,
  committedFiles,
  drive,
  head,
  isCheckout,
  noProgressLine,
  status,
  subjects,
} from './support/fix-agent-fixtures.ts';
import {
  LATE_FIX,
  LATE_FILE,
  OTHER_FILE,
  PACKAGE_FILE,
  compiled,
  libFiles,
  writing,
} from './support/fix-agent-checkout-fixtures.ts';
import type { Driven } from './support/fix-agent-fixtures.ts';
import { cleanupProjects, writeTree } from './support/project.ts';

afterAll(cleanupProjects);

const BUILT_OUTPUT: Readonly<Record<string, string>> = {
  ...libFiles('dist'),
  [OTHER_FILE]:
    "import { built } from '../lib/dist/index.js';\nexport const other: number = built;\n",
};

const NESTED_MODULES: Readonly<Record<string, string>> = {
  [LATE_FILE]: LATE_SOURCE,
  'src/pkg/node_modules/dep/index.d.ts': 'export declare const dep: number;\n',
  [PACKAGE_FILE]: "import { dep } from 'dep';\nexport const used: number = dep;\n",
};

const TYPE_ERRORS = [
  "export const a: number = 'a';",
  "export const b: number = 'b';",
  "export const c: number = 'c';",
  '',
].join('\n');

function expectKept(run: Driven): void {
  expect(run.outcome.exitCode, run.text).toBe(0);
  expect(run.requests).toHaveLength(1);
  expect(status(run.dir)).toBe('');
  expect(subjects(run.dir)).toStrictEqual(['base', batchSubject(1, 2, 0)]);
}

function expectDropped(run: Driven, line: string): void {
  expect(
    run.outcome.lines.filter((entry) => entry.includes('no progress')),
    run.text,
  ).toStrictEqual([line]);
  expect(run.outcome.exitCode).toBe(1);
  expect(head(run.dir)).toBe(run.base);
  expect(status(run.dir)).toBe('');
}

describe('check --fix --agent measures a batch against its own checkout', () => {
  it(
    '[AG-41] ignored build output of a referenced project does not stop a good batch',
    async () => {
      const run = await drive({ files: BUILT_OUTPUT, act: LATE_FIX, ports: compiled });

      expectKept(run);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-42] a nested node_modules does not stop a good batch',
    async () => {
      const run = await drive({ files: NESTED_MODULES, act: LATE_FIX, ports: compiled });

      expectKept(run);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-43] a batch that adds type errors is dropped',
    async () => {
      const run = await drive({
        files: { [LATE_FILE]: LATE_SOURCE, [OTHER_FILE]: OTHER_SOURCE },
        act: writing({ [LATE_FILE]: FIXED_SOURCE, [OTHER_FILE]: TYPE_ERRORS }),
        ports: compiled,
      });

      expectDropped(run, noProgressLine(1, [2, 3], [LATE_FILE, OTHER_FILE]));
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-44] a batch that removes only an error of the checkout is rolled back',
    async () => {
      const run = await drive({
        files: BUILT_OUTPUT,
        act: writing({ [OTHER_FILE]: OTHER_SOURCE }),
        ports: compiled,
      });

      expectDropped(run, noProgressLine(1, [2, 2], [OTHER_FILE]));
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-46] [regression] the report that a check writes in the checkout is not committed',
    async () => {
      const run = await drive({
        files: {
          '.gitignore': 'node_modules/\n',
          'be-check.jsonl': '',
          [LATE_FILE]: LATE_SOURCE,
        },
        hooks: () => ({
          check: checkAfter(async (cwd) => {
            if (isCheckout(cwd)) await writeTree(cwd, { 'be-check.jsonl': 'from the checkout\n' });
          }),
        }),
      });

      expect(committedFiles(run.dir)).toStrictEqual([LATE_FILE]);
    },
    AGENT_TEST_TIMEOUT_MS,
  );
});
