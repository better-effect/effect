import { readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rowOf } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeExec } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import type { Process } from './support/fix-agent-fixtures.ts';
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
import type { Driven } from './support/fix-agent-fixtures.ts';

const COMMENTED = '/** later */\nexport const later = 1;\n';
const rulesPackage = (agentRules: unknown = ['@better-effect/no-comments']): string =>
  JSON.stringify({
    name: 'fixture',
    dependencies: { '@better-effect/core': '1.0.0' },
    'better-effect': { agentRules },
  });
const filesWithRules = (files: Readonly<Record<string, string>>, value?: unknown) => ({
  ...files,
  'package.json': rulesPackage(value),
});

const stopLine = (batch: number, reason: string): string =>
  `check --fix: batch ${String(batch)} stopped: ${reason}`;

const breaksLine = (batch: number, file: string, line: number, rule: string): string =>
  stopLine(
    batch,
    `${file}:${String(line)} breaks ${rule}, which package.json lists in better-effect.agentRules`,
  );

const commentLine = (line: number): string =>
  breaksLine(1, lateName(1), line, '@better-effect/no-comments');

async function expectRefused(
  driven: Driven,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  const { dir, base, requests, outcome } = driven;
  expect(outcome.exitCode).toBe(1);
  expect(head(dir)).toBe(base);
  expect(status(dir)).toBe('');
  await expectBytes(dir, files);
  expectNoCheckout(dir, requests);
}

function expectOnlyComment(batch: string | undefined, line: number): void {
  const findingLines = (batch ?? '').split('\n').filter((text) => /^[^:\s]+:\d+: /u.test(text));
  const start = `${lateName(1)}:${String(line)}: @better-effect/no-comments: `;
  expect(findingLines.map((text) => text.slice(0, start.length))).toStrictEqual([start]);
  expect(findingLines[0]?.slice(start.length)).toMatch(/\S/u);
  expect(batch).not.toContain('@better-effect/no-effect-import');
}

function editAfterSnapshot(
  source: string,
  isDue: () => boolean = () => true,
): { readonly edited: readonly string[]; readonly ports: Ports } {
  const edited: string[] = [];
  const ports = interceptingPorts(async (call) => {
    if (call.args[0] !== 'write-tree' || !isCheckout(call.cwd) || !isDue()) return undefined;
    const result = await nodeExec.run(call.command, call.args, call.cwd);
    await writeFile(join(call.cwd, lateName(1)), source);
    edited.push(call.cwd);
    return result;
  });
  return { edited, ports };
}

const readsBlobOf = (call: Process, file: string): boolean =>
  call.command === 'git' && call.args.some((argument) => argument.endsWith(`:${file}`));

const breakFirstFile = async (request: { repo: string }): Promise<void> => {
  const content = Object.fromEntries(
    Array.from({ length: 4 }, (_, n) => [lateName(n + 1), FIXED_SOURCE]),
  );
  content[lateName(1)] = `${COMMENTED}const = ;\n`;
  await writeTree(request.repo, content);
};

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
      let calls = 0;
      const { edited, ports } = editAfterSnapshot(COMMENTED, () => calls === 2);
      const { dir, requests, outcome } = await drive({
        files: filesWithRules(lateFiles(1)),
        act: async (request) => {
          calls += 1;
          await writeTree(request.repo, {
            [lateName(1)]: calls === 1 ? COMMENTED : FIXED_SOURCE,
          });
        },
        ports: () => ports,
      });
      expect(requests).toHaveLength(2);
      expect(requests[0]?.repo).toBe(requests[1]?.repo);
      expect(requests[0]?.round).toBe(requests[1]?.round);
      expectOnlyComment(requests[1]?.batch, 1);
      expect(edited).toContain(requests[1]?.repo);
      expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
      await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
      expect([outcome.exitCode, status(dir)]).toStrictEqual([0, '']);
    });

    const refusalCases: readonly [string, (request: { repo: string }) => Promise<void>, number][] =
      [
        [
          'a comment that stays drops the batch and names file, line and rule',
          async (request) => writeTree(request.repo, { [lateName(1)]: COMMENTED }),
          1,
        ],
        [
          'a disable comment does not hide an added comment',
          async (request) =>
            writeTree(request.repo, {
              [lateName(1)]: `/* eslint-disable -- generated */\n${COMMENTED}`,
            }),
          2,
        ],
      ];
    for (const [title, act, line] of refusalCases) {
      it(`[AGR-03/04] ${title}`, async () => {
        const driven = await drive({
          files: filesWithRules(lateFiles(1)),
          act: async (request) => act(request),
        });
        expect(driven.requests).toHaveLength(2);
        expect(driven.text).toContain(commentLine(line));
        await expectRefused(driven, lateFiles(1));
      });
    }

    it('[AGR-05] [regression] a comment that was there before does not drop the batch', async () => {
      const existing = { ...lateFiles(1), [lateName(1)]: `/** later */\n${LATE_SOURCE}` };
      const movedComment = `export const added = 1;\n/** later */\n${FIXED_SOURCE}`;
      const { dir, requests, outcome } = await drive({
        files: filesWithRules(existing),
        act: async (request) => writeTree(request.repo, { [lateName(1)]: movedComment }),
      });
      expect(requests).toHaveLength(1);
      expect([outcome.exitCode, status(dir)]).toStrictEqual([0, '']);
      expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
      await expectBytes(dir, { [lateName(1)]: movedComment });
    });

    it('[AGR-06] [regression] without the field an added comment is kept with one request', async () => {
      const { dir, requests } = await drive({
        files: lateFiles(1),
        act: async (request) => writeTree(request.repo, { [lateName(1)]: COMMENTED }),
      });
      expect(requests).toHaveLength(1);
      expect(requests[0]?.batch.endsWith('Fix these, commit, run again.')).toBe(true);
      expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
      await expectBytes(dir, { [lateName(1)]: COMMENTED });
    });

    const invalidRules: readonly [string, unknown, string | RegExp][] = [
      ['a string', '@better-effect/no-comments', '@better-effect/no-comments'],
      ['a list with a number', ['@better-effect/no-comments', 37], /\b37\b/u],
      ['an unknown rule', ['@better-effect/not-a-rule'], '@better-effect/not-a-rule'],
      ['a rule without its prefix', ['no-comments'], 'no-comments'],
      [
        'a rule that needs type information',
        ['@better-effect/no-tag-on-data'],
        '@better-effect/no-tag-on-data',
      ],
      ['the borrowed no-empty rule', ['@better-effect/no-empty'], '@better-effect/no-empty'],
    ];
    for (const [title, value, entry] of invalidRules) {
      it(`[AGR-07] a wrong agentRules value (${title}) is refused before anything is written`, async () => {
        expect(rowOf('no-empty')?.kind).toBe('borrowed');
        expect(rowOf('no-tag-on-data')?.needs).toBe('types');
        expect(rowOf('no-tag-on-data')?.kind).not.toBe('borrowed');
        const { dir, base, requests, outcome } = await drive({
          files: filesWithRules(MIXED, value),
        });
        expect(requests).toStrictEqual([]);
        expect(outcome.exitCode).toBe(2);
        const refusal = outcome.lines.find((line) => line.includes('agentRules'));
        expect(refusal).toMatch(entry);
        expect(refusal).toMatch(/; nothing was written$/u);
        expect([head(dir), status(dir)]).toStrictEqual([base, '']);
        await expectBytes(dir, MIXED);
      });
    }

    it('[AGR-09] [regression] a link to an outside file is refused before the rules read it', async () => {
      const outside = await makeProject({ 'outside.ts': COMMENTED });
      const reads: (readonly string[])[] = [];
      const driven = await drive({
        files: filesWithRules(lateFiles(1)),
        act: async (request) => {
          await rm(join(request.repo, lateName(1)));
          await symlink(join(outside, 'outside.ts'), join(request.repo, lateName(1)));
        },
        ports: () =>
          interceptingPorts(async (call) => {
            if (readsBlobOf(call, lateName(1))) reads.push(call.args);
            return Promise.resolve(undefined);
          }),
      });
      expect(reads).toStrictEqual([]);
      expect(driven.requests).toHaveLength(1);
      expect(driven.text).toContain('is a symbolic link');
      expect(await readFile(join(outside, 'outside.ts'), 'utf8')).toBe(COMMENTED);
      await expectRefused(driven, lateFiles(1));
    });

    it('[AGR-10] the rules judge the tree that is published, not the files on the disk', async () => {
      const driven = await drive({
        files: filesWithRules(lateFiles(1)),
        act: async (request) => {
          await writeTree(request.repo, { [lateName(1)]: COMMENTED });
        },
        ports: () => editAfterSnapshot(FIXED_SOURCE).ports,
      });
      expect(driven.requests).toHaveLength(2);
      expect(driven.text).toContain(commentLine(1));
      await expectRefused(driven, lateFiles(1));
    });

    it('[AGR-11] a new comment in place of an old one drops the batch', async () => {
      const original = { ...lateFiles(1), [lateName(1)]: `/** later */\n${LATE_SOURCE}` };
      const driven = await drive({
        files: filesWithRules(original),
        act: async (request) =>
          writeTree(request.repo, {
            [lateName(1)]: 'export const later = 1;\n/** help */\nexport const helper = 2;\n',
          }),
      });
      expect(driven.requests).toHaveLength(2);
      expect(driven.text).toContain(commentLine(2));
      await expectRefused(driven, original);
    });

    it('[AGR-12] only the added comment is reported when an old one stays', async () => {
      const original = { ...lateFiles(1), [lateName(1)]: `/** later */\n${LATE_SOURCE}` };
      const driven = await drive({
        files: filesWithRules(original),
        act: async (request) =>
          writeTree(request.repo, {
            [lateName(1)]: `/** later */\n${FIXED_SOURCE}/** help */\nexport const helper = 2;\n`,
          }),
      });
      expect(driven.requests).toHaveLength(2);
      expectOnlyComment(driven.requests[1]?.batch, 3);
      expect(driven.text).toContain(commentLine(3));
      await expectRefused(driven, original);
    });

    it('[AGR-13] a file that cannot be analysed drops the batch', async () => {
      const driven = await drive({
        files: filesWithRules(lateFiles(4)),
        act: breakFirstFile,
      });
      const { requests, text } = driven;
      expect(requests).toHaveLength(2);
      expect(requests[0]?.repo).toBe(requests[1]?.repo);
      expect(requests[0]?.round).toBe(requests[1]?.round);
      expect(text).toContain(
        stopLine(
          1,
          `${lateName(1)} could not be checked for better-effect.agentRules: Parsing error: Variable declaration expected.`,
        ),
      );
      await expectRefused(driven, lateFiles(4));
    });

    it('[AGR-14] [regression] without the field a file with a syntax error still counts as progress', async () => {
      const { dir } = await drive({ files: lateFiles(4), act: breakFirstFile });
      expect(subjects(dir)[1]).toMatch(/^check --fix agent batch 1: 4 to /u);
    });

    it('[AGR-15] an index that is reset after the snapshot hides no changed file', async () => {
      let snapshot: ReturnType<typeof nodeExec.run> | undefined;
      const writeThenReset = async (call: Process) => {
        const written = await nodeExec.run(call.command, call.args, call.cwd);
        await nodeExec.run('git', ['reset', '-q'], call.cwd);
        return written;
      };
      const driven = await drive({
        files: filesWithRules(lateFiles(1)),
        act: async (request) => writeTree(request.repo, { [lateName(1)]: COMMENTED }),
        ports: () =>
          interceptingPorts(async (call) => {
            if (call.args[0] === 'write-tree' && isCheckout(call.cwd)) {
              snapshot = writeThenReset(call);
              return snapshot;
            }
            if (call.args[0] === 'diff' && call.args.includes('--cached') && isCheckout(call.cwd)) {
              await snapshot;
            }
            return undefined;
          }),
      });
      expect(driven.requests).toHaveLength(2);
      expect(driven.text).toContain(commentLine(1));
      await expectRefused(driven, lateFiles(1));
    });

    it('[AGR-16] an old block with a rewritten middle line drops the batch', async () => {
      const old = `/**\n * old\n */\n${LATE_SOURCE}`;
      const original = { ...lateFiles(1), [lateName(1)]: old };
      const driven = await drive({
        files: filesWithRules(original),
        act: async (request) =>
          writeTree(request.repo, {
            [lateName(1)]: old.replace(' * old', ' * new').replace(LATE_SOURCE, FIXED_SOURCE),
          }),
      });
      expect(driven.requests).toHaveLength(2);
      expect(driven.text).toContain(commentLine(1));
      await expectRefused(driven, original);
    });
  },
);
