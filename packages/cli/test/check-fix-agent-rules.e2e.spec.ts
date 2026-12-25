import { readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rowOf } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeExec } from '../src/node-host.ts';
import { cleanupProjects, makeProject, writeTree } from './support/project.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  FIXED_SOURCE,
  LATE_SOURCE,
  MIXED,
  batchSubject,
  drive,
  expectBytes,
  expectNoCheckout,
  head,
  lateFiles,
  lateName,
  interceptingPorts,
  isCheckout,
  status,
  subjects,
} from './support/fix-agent-fixtures.ts';

const COMMENTED = '/** later */\nexport const later = 1;\n';
const rulesPackage = (agentRules: unknown = ['@better-effect/no-comments']): string =>
  JSON.stringify({
    name: 'fixture',
    dependencies: { '@better-effect/core': '1.0.0' },
    'better-effect.agentRules': agentRules,
  });
const filesWithRules = (files: Readonly<Record<string, string>>, value?: unknown) => ({
  ...files,
  'package.json': rulesPackage(value),
});

afterAll(cleanupProjects);

describe(
  'check --fix: the rules of the repository in the agent step',
  { timeout: AGENT_TEST_TIMEOUT_MS },
  () => {
    it('[AGR-01] the batch names the rule and its goal', async () => {
      const { requests } = await drive({ files: filesWithRules(lateFiles(1)) });
      expect(rowOf('no-comments')).toBeDefined();
      expect(requests[0]?.batch).toContain('@better-effect/no-comments');
      expect(requests[0]?.batch).toContain(rowOf('no-comments')?.goal);
    });

    it('[AGR-02] an added comment gets one more request and the clean batch is committed', async () => {
      const { dir, requests, outcome } = await drive({
        files: filesWithRules(lateFiles(1)),
        act: async (request) => {
          await writeTree(request.repo, {
            [lateName(1)]: requests.length === 1 ? COMMENTED : FIXED_SOURCE,
          });
        },
      });
      expect(requests).toHaveLength(2);
      expect(requests[0]?.repo).toBe(requests[1]?.repo);
      expect(requests[0]?.round).toBe(requests[1]?.round);
      expect(requests[1]?.batch).toContain(lateName(1));
      expect(requests[1]?.batch).toContain('@better-effect/no-comments');
      expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
      await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
      expect(outcome.exitCode).toBe(0);
    });

    const refusalCases: readonly [string, (request: { repo: string }) => Promise<void>, string][] =
      [
        [
          'a comment that stays drops the batch and names file, line and rule',
          async (request) => writeTree(request.repo, { [lateName(1)]: COMMENTED }),
          'src/f01.ts:1:',
        ],
        [
          'a disable comment does not hide an added comment',
          async (request) =>
            writeTree(request.repo, {
              [lateName(1)]: `/* eslint-disable -- generated */\n${COMMENTED}`,
            }),
          'src/f01.ts:2:',
        ],
      ];
    for (const [title, act, line] of refusalCases) {
      it(`[AGR-03/04] ${title}`, async () => {
        const { dir, base, requests, outcome, text } = await drive({
          files: filesWithRules(lateFiles(1)),
          act: async (request) => act(request),
        });
        expect(requests).toHaveLength(2);
        expect(text).toContain(line);
        expect(text).toContain('@better-effect/no-comments');
        expect([outcome.exitCode, head(dir), status(dir)]).toStrictEqual([1, base, '']);
        expectNoCheckout(dir, requests);
      });
    }

    it('[AGR-05] [regression] a comment that was there before does not drop the batch', async () => {
      const existing = { ...lateFiles(1), [lateName(1)]: `/** later */\n${LATE_SOURCE}` };
      const { dir, requests, outcome } = await drive({
        files: filesWithRules(existing),
        act: async (request) =>
          writeTree(request.repo, {
            [lateName(1)]: `export const added = 1;\n/** later */\n${FIXED_SOURCE}`,
          }),
      });
      expect(requests).toHaveLength(1);
      expect([outcome.exitCode, status(dir)]).toStrictEqual([0, '']);
    });

    it('[AGR-06] [regression] without the field an added comment is kept with one request', async () => {
      const { requests } = await drive({ files: lateFiles(1) });
      expect(requests).toHaveLength(1);
      expect(requests[0]?.batch.endsWith('Fix these, commit, run again.')).toBe(true);
    });

    const invalidRules: readonly [string, unknown][] = [
      ['a string', 'no-comments'],
      ['a list with a number', ['@better-effect/no-comments', 1]],
      ['an unknown rule', ['@better-effect/not-a-rule']],
      ['a rule without its prefix', ['no-comments']],
      ['a rule that needs type information', ['@better-effect/no-floating-promises']],
      ['the borrowed no-empty rule', ['@better-effect/no-empty']],
    ];
    for (const [title, value] of invalidRules) {
      it(`[AGR-07] a wrong agentRules value (${title}) is refused before anything is written`, async () => {
        const { dir, base, requests, outcome, text } = await drive({
          files: filesWithRules(MIXED, value),
        });
        expect(requests).toStrictEqual([]);
        expect(outcome.exitCode).toBe(2);
        expect(text).toContain('agentRules');
        expect([head(dir), status(dir)]).toStrictEqual([base, '']);
      });
    }

    it('[AGR-09] [regression] a link to an outside file is refused before the rules read it', async () => {
      const outside = await makeProject({ 'outside.ts': COMMENTED });
      const { dir, base, requests, outcome, text } = await drive({
        files: filesWithRules(lateFiles(1)),
        act: async (request) => {
          await rm(join(request.repo, lateName(1)));
          await symlink(join(outside, 'outside.ts'), join(request.repo, lateName(1)));
        },
      });
      expect(requests).toHaveLength(1);
      expect(text).toContain('is a symbolic link');
      expect(await readFile(join(outside, 'outside.ts'), 'utf8')).toBe(COMMENTED);
      expect([outcome.exitCode, head(dir), status(dir)]).toStrictEqual([1, base, '']);
      expectNoCheckout(dir, requests);
    });

    it('[AGR-10] the rules judge the tree that is published, not the files on the disk', async () => {
      const { requests, outcome, text } = await drive({
        files: filesWithRules(lateFiles(1)),
        act: async (request) => {
          await writeTree(request.repo, { [lateName(1)]: COMMENTED });
        },
        ports: () =>
          interceptingPorts(async (call) => {
            if (call.args[0] !== 'write-tree' || !isCheckout(call.cwd)) return undefined;
            const result = await nodeExec.run(call.command, call.args, call.cwd);
            await writeFile(join(call.cwd, lateName(1)), FIXED_SOURCE);
            return result;
          }),
      });
      expect(requests).toHaveLength(2);
      expect(outcome.exitCode).toBe(1);
      expect(text).toContain('src/f01.ts:1:');
    });

    it('[AGR-11] a new comment in place of an old one drops the batch', async () => {
      const original = { ...lateFiles(1), [lateName(1)]: `/** later */\n${LATE_SOURCE}` };
      const { requests, text, outcome } = await drive({
        files: filesWithRules(original),
        act: async (request) =>
          writeTree(request.repo, {
            [lateName(1)]: 'export const later = 1;\n/** help */\nexport const helper = 2;\n',
          }),
      });
      expect(requests).toHaveLength(2);
      expect(text).toContain('src/f01.ts:2:');
      expect(outcome.exitCode).toBe(1);
    });

    it('[AGR-12] only the added comment is reported when an old one stays', async () => {
      const original = { ...lateFiles(1), [lateName(1)]: `/** later */\n${LATE_SOURCE}` };
      const { requests } = await drive({
        files: filesWithRules(original),
        act: async (request) =>
          writeTree(request.repo, {
            [lateName(1)]: `/** later */\n${FIXED_SOURCE}/** help */\nexport const helper = 2;\n`,
          }),
      });
      expect(requests).toHaveLength(2);
      expect(requests[1]?.batch).toContain(':3: ');
      expect(requests[1]?.batch).not.toContain(':1: ');
    });

    it('[AGR-13] a file that cannot be analysed drops the batch', async () => {
      const files = { ...lateFiles(4), [lateName(1)]: `${LATE_SOURCE}const = ;\n` };
      const { requests, outcome, text } = await drive({
        files: filesWithRules(files),
        act: async (request) => {
          const content = Object.fromEntries(
            Array.from({ length: 4 }, (_, n) => [lateName(n + 1), FIXED_SOURCE]),
          );
          content[lateName(1)] = `${COMMENTED}const = ;\n`;
          await writeTree(request.repo, content);
        },
      });
      expect(requests).toHaveLength(2);
      expect(outcome.exitCode).toBe(1);
      expect(text).toContain(lateName(1));
      expect(text).toContain('could not be checked for better-effect.agentRules');
    });

    it('[AGR-14] [regression] without the field a file with a syntax error still counts as progress', async () => {
      const files = { ...lateFiles(4), [lateName(1)]: `${LATE_SOURCE}const = ;\n` };
      const { requests, dir } = await drive({ files });
      expect(requests).toHaveLength(1);
      expect(subjects(dir)[2]).toMatch(/^check --fix agent batch 1: 4 to /u);
    });

    it('[AGR-15] an index that is reset after the snapshot hides no changed file', async () => {
      let reset: Promise<unknown> | undefined;
      const { requests, outcome, text } = await drive({
        files: filesWithRules(lateFiles(1)),
        act: async (request) => writeTree(request.repo, { [lateName(1)]: COMMENTED }),
        ports: () =>
          interceptingPorts(async (call) => {
            if (call.args[0] === 'write-tree' && isCheckout(call.cwd)) {
              const written = await nodeExec.run(call.command, call.args, call.cwd);
              reset = nodeExec.run('git', ['reset', '-q'], call.cwd);
              await reset;
              return written;
            }
            if (call.args[0] === 'diff' && call.args.includes('--cached') && isCheckout(call.cwd)) {
              await reset;
            }
            return undefined;
          }),
      });
      expect(requests).toHaveLength(2);
      expect(outcome.exitCode).toBe(1);
      expect(text).toContain('src/f01.ts:1:');
    });

    it('[AGR-16] an old block with a rewritten middle line drops the batch', async () => {
      const old = `/**\n * old\n */\n${LATE_SOURCE}`;
      const { requests, outcome, text } = await drive({
        files: filesWithRules({ ...lateFiles(1), [lateName(1)]: old }),
        act: async (request) =>
          writeTree(request.repo, {
            [lateName(1)]: old.replace(' * old', ' * new').replace(LATE_SOURCE, FIXED_SOURCE),
          }),
      });
      expect(requests).toHaveLength(2);
      expect(outcome.exitCode).toBe(1);
      expect(text).toContain('src/f01.ts:1:');
    });
  },
);
