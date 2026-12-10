import { afterAll, describe, expect, it, rs } from '@rstest/core';
import type { PolishRequest } from '../src/polish.ts';
import {
  FILES,
  FIXED_SOURCE,
  SUBJECT,
  USER_SOURCE,
  atGit,
  committedFiles,
  drive,
  editing,
  expectBytes,
  expectNoCheckout,
  fixBatch,
  head,
  lateName,
  staged,
  status,
  subjects,
  userTextFor,
} from './support/fix-agent-publish-fixtures.ts';
import type { Step } from './support/fix-agent-publish-fixtures.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, writeTree } from './support/project.ts';

const COULD_NOT_APPLY = /^check --fix: could not apply batch 1: .+; the batch was not applied$/;

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

describe('check --fix: publishing a batch beside user changes', () => {
  for (const command of ['read-tree', 'update-ref']) {
    it(`[AG-32] a file staged just before git ${command} stays staged and out of the batch commit`, async () => {
      const { dir, requests, outcome } = await drive({
        files: FILES,
        ports: atGit(command, editing('src/other.ts', true)),
      });
      expect([outcome.exitCode, subjects(dir)]).toStrictEqual([0, ['base', SUBJECT]]);
      expect(committedFiles(dir)).toStrictEqual([lateName(1)]);
      expect(status(dir)).toBe('M  src/other.ts\n');
      await expectBytes(dir, { 'src/other.ts': USER_SOURCE, [lateName(1)]: FIXED_SOURCE });
      expectNoCheckout(dir, requests);
    });
  }

  const refusedCases: readonly (readonly [
    string,
    string,
    boolean,
    (request: PolishRequest) => Promise<void>,
  ])[] = [
    ['a staged edit to a file of the batch', lateName(1), true, fixBatch],
    [
      'an untracked file where the batch adds one',
      'src/added.ts',
      false,
      async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, { 'src/added.ts': 'export const added = 1;\n' });
      },
    ],
  ];

  for (const [title, file, stage, act] of refusedCases) {
    it(`[AG-32] ${title} makes git refuse the batch`, async () => {
      let seen: readonly string[] = [];
      const record: Step = async (root) => {
        seen = [status(root), staged(root)];
        return Promise.resolve(undefined);
      };
      const { dir, base, requests, outcome } = await drive({
        files: FILES,
        act,
        ports: atGit('read-tree', editing(file, stage, record)),
      });
      expect(outcome.lines.filter((line) => COULD_NOT_APPLY.test(line))).toHaveLength(1);
      expect([outcome.exitCode, head(dir), status(dir), staged(dir)]).toStrictEqual([
        1,
        base,
        ...seen,
      ]);
      await expectBytes(dir, { [file]: userTextFor(file) });
      expectNoCheckout(dir, requests);
    });
  }
});
