import { afterAll, describe, expect, it } from '@rstest/core';
import type { PolishRequest } from '../src/polish.ts';
import type { Ports } from '../src/ports.ts';
import { cleanupProjects, writeTree } from './support/project.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  LATE_SOURCE,
  USER_SOURCE,
  lateName,
  lateFiles,
  git,
  head,
  status,
  staged,
  subjects,
  fixBatch,
  isCheckout,
  expectNoCheckout,
  interceptingPorts,
  expectBytes,
  checkAfter,
  noProgressLine,
  drive,
  idle,
  OTHER_SOURCE,
  batchSubject,
} from './support/fix-agent-fixtures.ts';

const USER_LATE = `${LATE_SOURCE}${USER_SOURCE}`;

const userTextFor = (file: string): string => (file === lateName(1) ? USER_LATE : USER_SOURCE);

const BETWEEN_LINE = 'check --fix: the working tree changed between batches; stopped';

const CHECKED_LINE =
  'check --fix: the working tree changed while batch 1 was checked; the batch was not applied';

const duringLine = (batch: number): string =>
  `check --fix: the working tree changed during batch ${String(batch)}; the batch was not applied`;

afterAll(cleanupProjects);

async function commitUserNotes(root: string): Promise<string> {
  await writeTree(root, { 'src/notes.ts': USER_SOURCE });
  git(root, 'add', '--', 'src/notes.ts');
  git(root, 'commit', '-q', '-m', 'user notes');
  expect([status(root), staged(root)]).toStrictEqual(['', '']);
  return head(root);
}

function recordPublication(commands: string[]): Ports {
  return interceptingPorts(async (call) => {
    const [verb] = call.args;
    if (
      call.command === 'git' &&
      (verb === 'commit-tree' || verb === 'read-tree' || verb === 'update-ref')
    ) {
      commands.push(verb);
    }
    return Promise.resolve(undefined);
  });
}

describe(
  'check --fix: a tree that changes under the loop',
  { timeout: AGENT_TEST_TIMEOUT_MS },
  () => {
    it('[AG-25] an edit between two batches stops the loop and is left alone', async () => {
      const { dir, requests, outcome } = await drive({
        files: lateFiles(11),
        hooks: (root) => {
          const base = head(root);
          return {
            check: checkAfter(async (cwd) => {
              if (!isCheckout(cwd) && head(root) !== base) {
                await writeTree(root, { 'src/notes.ts': USER_SOURCE });
              }
            }),
          };
        },
      });
      expect(outcome.lines).toContain(BETWEEN_LINE);
      expect([requests.length, status(dir)]).toStrictEqual([1, '?? src/notes.ts\n']);
      expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 11, 1)]);
      await expectBytes(dir, { 'src/notes.ts': USER_SOURCE });
    });

    it('[AG-27] a harness that writes into the live project loses its batch', async () => {
      const { dir, base, requests, outcome } = await drive({
        act: async (_request, root) => writeTree(root, { 'be-sentinel.txt': 'sentinel\n' }),
      });
      expect(outcome.lines).toContain(duringLine(1));
      expect([outcome.exitCode, head(dir), staged(dir)]).toStrictEqual([1, base, '']);
      expect(status(dir)).toBe('?? be-sentinel.txt\n');
      await expectBytes(dir, { 'be-sentinel.txt': 'sentinel\n', [lateName(1)]: LATE_SOURCE });
      expectNoCheckout(dir, requests);
    });

    const ag27Cases: readonly [string, (request: PolishRequest) => Promise<void>][] = [
      ['accepted', fixBatch],
      ['rejected', idle],
    ];

    for (const [title, act] of ag27Cases) {
      it(`[AG-27] a user edit while the harness runs drops a would-be ${title} batch`, async () => {
        const { dir, base, outcome } = await drive({
          act: async (request, root) => {
            await act(request);
            await writeTree(root, { 'src/user.ts': USER_SOURCE });
          },
        });
        expect(outcome.lines).toContain(duringLine(1));
        expect([head(dir), status(dir)]).toStrictEqual([base, '?? src/user.ts\n']);
        await expectBytes(dir, { 'src/user.ts': USER_SOURCE, [lateName(1)]: LATE_SOURCE });
      });
    }

    it('[AG-27] an edit during the second batch keeps the first batch commit', async () => {
      const { dir, outcome } = await drive({
        files: lateFiles(11),
        act: async (request, root) => {
          await fixBatch(request);
          if (request.round === 2) await writeTree(root, { 'src/user.ts': USER_SOURCE });
        },
      });
      expect(outcome.lines).toContain(duringLine(2));
      expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 11, 1)]);
      await expectBytes(dir, { 'src/user.ts': USER_SOURCE, [lateName(11)]: LATE_SOURCE });
    });

    it('[AG-27] a clean user commit during the harness drops the batch', async () => {
      let userHead: string | undefined;
      const publishingCommands: string[] = [];
      const { dir, base, outcome } = await drive({
        act: async (request, root) => {
          await fixBatch(request);
          userHead = await commitUserNotes(root);
        },
        ports: () => recordPublication(publishingCommands),
      });
      expect(outcome.lines).toContain(duringLine(1));
      expect(head(dir)).toBe(userHead);
      expect(git(dir, 'rev-parse', 'HEAD^').trim()).toBe(base);
      expect([outcome.exitCode, status(dir), staged(dir), publishingCommands]).toStrictEqual([
        1,
        '',
        '',
        [],
      ]);
      await expectBytes(dir, { 'src/notes.ts': USER_SOURCE, [lateName(1)]: LATE_SOURCE });
    });

    async function changedWhileChecked(file: string, stage: boolean, act = fixBatch) {
      let seen: readonly string[] | undefined;
      const run = await drive({
        files: { ...lateFiles(1), 'src/other.ts': OTHER_SOURCE },
        act,
        hooks: (root, requests) => ({
          check: checkAfter(async (cwd) => {
            if (!isCheckout(cwd) || requests.length === 0 || seen !== undefined) return;
            await writeTree(root, { [file]: userTextFor(file) });
            if (stage) git(root, 'add', file);
            seen = [status(root), staged(root)];
          }),
        }),
      });
      expect([status(run.dir), staged(run.dir)]).toStrictEqual(seen);
      expect(head(run.dir)).toBe(run.base);
      await expectBytes(run.dir, { [file]: userTextFor(file) });
      expectNoCheckout(run.dir, run.requests);
      return run.outcome;
    }

    const ag29Cases: readonly [string, string, boolean][] = [
      ['an edit to a file the batch changes', lateName(1), false],
      ['an unstaged edit to another file', 'src/other.ts', false],
      ['a staged edit to another file', 'src/other.ts', true],
      ['a new untracked file', 'src/new.ts', false],
    ];

    for (const [title, file, stage] of ag29Cases) {
      it(`[AG-29] ${title} made during the check drops an accepted batch`, async () => {
        const outcome = await changedWhileChecked(file, stage);
        expect(outcome.lines).toContain(CHECKED_LINE);
        expect(outcome.exitCode).toBe(1);
      });
    }

    it('[AG-29] an edit made during the check of a useless batch is left alone', async () => {
      const outcome = await changedWhileChecked(lateName(1), false, idle);
      expect(outcome.lines).toContain(noProgressLine(1, [1, 1]));
    });

    it('[AG-29] a clean user commit during checkout validation drops the batch', async () => {
      let userHead: string | undefined;
      const publishingCommands: string[] = [];
      const { dir, base, outcome } = await drive({
        hooks: (root, requests) => ({
          check: checkAfter(async (cwd) => {
            if (isCheckout(cwd) && requests.length > 0 && userHead === undefined) {
              userHead = await commitUserNotes(root);
            }
          }),
        }),
        ports: () => recordPublication(publishingCommands),
      });
      expect(outcome.lines).toContain(CHECKED_LINE);
      expect(head(dir)).toBe(userHead);
      expect(git(dir, 'rev-parse', 'HEAD^').trim()).toBe(base);
      expect([outcome.exitCode, status(dir), staged(dir), publishingCommands]).toStrictEqual([
        1,
        '',
        '',
        [],
      ]);
      await expectBytes(dir, { 'src/notes.ts': USER_SOURCE, [lateName(1)]: LATE_SOURCE });
    });
  },
);
