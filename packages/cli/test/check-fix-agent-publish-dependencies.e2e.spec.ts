import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import {
  SUBJECT,
  committedFiles,
  drive,
  expectNoCheckout,
  fixBatch,
  git,
  lateName,
  subjects,
} from './support/fix-agent-publish-fixtures.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, writeTree } from './support/project.ts';

const MARKER = 'node_modules/marker/index.js';
const MARKER_SOURCE = 'export const marker = 1;\n';

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

describe('check --fix: the dependencies of the checkout', () => {
  const harnessKinds: readonly (readonly [string, (repo: string) => void])[] = [
    ['fixes its batch', () => undefined],
    [
      'also stages everything and commits',
      (repo) => {
        git(repo, 'add', '-A');
        git(repo, 'commit', '-q', '-m', 'harness commit');
      },
    ],
  ];

  for (const [title, after] of harnessKinds) {
    it(`[AG-35] a harness that ${title} leaves node_modules out of the commit`, async () => {
      const linked: boolean[] = [];
      const { dir, requests, outcome } = await drive({
        prepare: async (root) => writeTree(root, { [MARKER]: MARKER_SOURCE }),
        act: async (request) => {
          linked.push(existsSync(join(request.repo, MARKER)));
          await fixBatch(request);
          after(request.repo);
        },
      });
      expect([outcome.exitCode, linked]).toStrictEqual([0, [true]]);
      expect(committedFiles(dir)).toStrictEqual([lateName(1)]);
      expect(lstatSync(join(dir, 'node_modules')).isDirectory()).toBe(true);
      expect(readFileSync(join(dir, MARKER), 'utf8')).toBe(MARKER_SOURCE);
      expectNoCheckout(dir, requests);
    });
  }

  it('[AG-35] a project without node_modules gets none in the checkout', async () => {
    const present: boolean[] = [];
    const { dir, outcome } = await drive({
      act: async (request) => {
        present.push(existsSync(join(request.repo, 'node_modules')));
        await fixBatch(request);
      },
    });
    expect([outcome.exitCode, present, subjects(dir)]).toStrictEqual([
      0,
      [false],
      ['base', SUBJECT],
    ]);
  });
});
