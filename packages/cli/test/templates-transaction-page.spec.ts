import { afterAll, describe, expect, it } from '@rstest/core';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';
import {
  LIBRARIES,
  PAGE,
  pageTextOf,
  repositoryText,
  runSavepointExample,
} from './support/templates-transaction-fixture.ts';

const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });
const SECTIONS = [
  'Savepoints',
  'Ended handles',
  'When a rollback fails',
  'Aborting while the pool is busy',
  'Drivers without transactions',
];

const fences = (text: string): readonly string[] =>
  [...text.matchAll(/^```ts(?: reference)?\n([\s\S]*?)^```$/gmu)].map((match) => match[1] ?? '');

afterAll(cleanupProjects);

describe('cli/templates-transaction: the page of the contract', () => {
  it(
    '[TXS-17] the page shows both files, has each section and runs its savepoint example',
    TIMEOUT,
    async () => {
      const page = await repositoryText(PAGE);
      const headings = page.split('\n').filter((line) => line.startsWith('## '));
      const section = page.split('\n## Savepoints\n')[1]?.split('\n## ')[0] ?? '';

      expect(fences(page).slice(0, 2)).toStrictEqual(await Promise.all(LIBRARIES.map(pageTextOf)));
      expect(headings).toStrictEqual(
        expect.arrayContaining(SECTIONS.map((title) => `## ${title}`)),
      );

      const example = await runSavepointExample(fences(section)[0] ?? '');

      expect(example.tsc.output).toBe('');
      expect(example.runs).toStrictEqual({
        kind: 'ok',
        begins: 1,
        commits: 1,
        savepointRollbacks: 1,
      });
    },
  );
});
