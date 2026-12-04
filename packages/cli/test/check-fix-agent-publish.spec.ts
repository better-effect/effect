import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { check } from '../src/check.ts';
import type { PolishRequest } from '../src/polish.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import {
  FIXED_SOURCE,
  LATE_SOURCE,
  USER_LATE,
  USER_SOURCE,
  committedFiles,
  drive,
  expectBytes,
  expectNoCheckout,
  fixBatch,
  git,
  head,
  idle,
  interceptingPorts,
  isCheckout,
  lateFiles,
  lateName,
  noProgressLine,
  staged,
  status,
  subjects,
  userTextFor,
  AGENT_TEST_TIMEOUT_MS,
} from './support/agent-project.ts';
import { cleanupProjects, writeTree } from './support/project.ts';

const FILES = { ...lateFiles(1), 'src/other.ts': 'export const other = 1;\n' };
const SUBJECT = 'check --fix agent batch 1: 1 to 0 findings';
const REFUSED: ExecResult = { code: 128, stdout: '', stderr: 'fatal: boom\nhint: more\n' };
const COULD_NOT_APPLY = /^check --fix: could not apply batch 1: .+; the batch was not applied$/;
const MARKER = 'node_modules/marker/index.js';
const MARKER_SOURCE = 'export const marker = 1;\n';

const failureLine = (start: string, end: string): string =>
  `check --fix: ${start}: fatal: boom; ${end}`;

rs.setConfig({ testTimeout: AGENT_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

type Step = (dir: string) => Promise<ExecResult | undefined>;

const atGit =
  (command: string, ...steps: readonly Step[]) =>
  (dir: string): Ports => {
    let seen = 0;
    return interceptingPorts(async (call) => {
      if (call.command !== 'git' || call.args[0] !== command) return undefined;
      const step = steps[seen];
      seen += 1;
      return step?.(dir);
    });
  };

const passing: Step = () => Promise.resolve(undefined);

const failing: Step = () => Promise.resolve(REFUSED);

const editing =
  (file: string, stage: boolean, then: Step = passing): Step =>
  async (dir) => {
    await writeTree(dir, { [file]: userTextFor(file) });
    if (stage) git(dir, 'add', file);
    return then(dir);
  };

describe('check --fix: publishing a batch beside user changes', () => {
  it.each(['read-tree', 'update-ref'])(
    '[AG-32] a file staged just before git %s stays staged and out of the batch commit',
    async (command) => {
      const { dir, requests, outcome } = await drive({
        files: FILES,
        ports: atGit(command, editing('src/other.ts', true)),
      });
      expect([outcome.exitCode, subjects(dir)]).toEqual([0, ['base', SUBJECT]]);
      expect(committedFiles(dir)).toEqual([lateName(1)]);
      expect(status(dir)).toBe('M  src/other.ts\n');
      await expectBytes(dir, { 'src/other.ts': USER_SOURCE, [lateName(1)]: FIXED_SOURCE });
      expectNoCheckout(dir, requests);
    },
  );

  it.each<[string, string, boolean, (request: PolishRequest) => Promise<void>]>([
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
  ])('[AG-32] %s makes git refuse the batch', async (_title, file, stage, act) => {
    let seen: readonly string[] = [];
    const record: Step = (root) => {
      seen = [status(root), staged(root)];
      return Promise.resolve(undefined);
    };
    const { dir, base, requests, outcome } = await drive({
      files: FILES,
      act,
      ports: atGit('read-tree', editing(file, stage, record)),
    });
    expect(outcome.lines.filter((line) => COULD_NOT_APPLY.test(line))).toHaveLength(1);
    expect([outcome.exitCode, head(dir), status(dir), staged(dir)]).toEqual([1, base, ...seen]);
    await expectBytes(dir, { [file]: userTextFor(file) });
    expectNoCheckout(dir, requests);
  });
});

describe('check --fix: a publication command that fails', () => {
  it.each([
    ['commit-tree', 'could not apply batch 1'],
    ['update-ref', 'could not commit batch 1'],
  ])('[AG-33] a failed git %s leaves the tree at its start', async (command, start) => {
    const ports = atGit(command, failing);
    const { dir, base, requests, outcome } = await drive({ files: FILES, ports });
    expect(outcome.lines).toContain(failureLine(start, 'the batch was not applied'));
    expect([outcome.exitCode, head(dir), status(dir), staged(dir)]).toEqual([1, base, '', '']);
    await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
    expectNoCheckout(dir, requests);
  });

  it('[AG-33] a restore that git refuses is not forced', async () => {
    const ports = atGit('update-ref', editing(lateName(1), false, failing));
    const { dir, base, requests, outcome } = await drive({ files: FILES, ports });
    expect(outcome.lines).toContain(
      failureLine('batch 1 is in the working tree but not committed', 'see git status'),
    );
    expect([outcome.exitCode, head(dir)]).toEqual([1, base]);
    await expectBytes(dir, { [lateName(1)]: USER_LATE });
    expectNoCheckout(dir, requests);
  });
});

function staleLiveCheck(dir: string): typeof check {
  const base = head(dir);
  let first: CheckResult | undefined;
  return async (project, options, ports, plugin) => {
    const result = await check(project, options, ports, plugin);
    if (isCheckout(project.cwd)) return result;
    if (head(dir) !== base) return first ?? result;
    first ??= result;
    return result;
  };
}

const fewerInCheckout: typeof check = async (project, options, ports, plugin) => {
  const result = await check(project, options, ports, plugin);
  return isCheckout(project.cwd) ? { ...result, findings: result.findings.slice(1) } : result;
};

describe('check --fix: progress is counted alike on both sides', () => {
  it('[AG-34] a checkout that sees fewer findings does not make an idle batch pass', async () => {
    const { dir, base, requests, outcome } = await drive({
      files: lateFiles(2),
      act: idle,
      hooks: () => ({ check: fewerInCheckout }),
    });
    expect(outcome.lines).toContain(noProgressLine(1));
    expect([requests.length, head(dir), status(dir)]).toEqual([1, base, '']);
  });

  it('[AG-34] a batch that does not lower the live count is rolled back', async () => {
    const hooks = (root: string) => ({ check: staleLiveCheck(root) });
    const { dir, base, requests, outcome } = await drive({ files: FILES, hooks });
    expect(outcome.lines).toContain(noProgressLine(1));
    expect([outcome.exitCode, requests.length, head(dir), status(dir)]).toEqual([1, 1, base, '']);
    await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
  });

  it('[AG-34] a rollback that git refuses leaves the batch committed and says so', async () => {
    const { dir, outcome } = await drive({
      files: FILES,
      hooks: (root) => ({ check: staleLiveCheck(root) }),
      ports: atGit('update-ref', passing, failing),
    });
    expect(outcome.lines).toContain(
      failureLine('batch 1 made no progress and is still committed', 'see git log'),
    );
    expect(subjects(dir)).toEqual(['base', SUBJECT]);
    await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
  });
});

describe('check --fix: the dependencies of the checkout', () => {
  it.each<[string, (repo: string) => void]>([
    ['fixes its batch', () => undefined],
    [
      'also stages everything and commits',
      (repo) => {
        git(repo, 'add', '-A');
        git(repo, 'commit', '-q', '-m', 'harness commit');
      },
    ],
  ])('[AG-35] a harness that %s leaves node_modules out of the commit', async (_title, after) => {
    const linked: boolean[] = [];
    const { dir, requests, outcome } = await drive({
      prepare: (root) => writeTree(root, { [MARKER]: MARKER_SOURCE }),
      act: async (request) => {
        linked.push(existsSync(join(request.repo, MARKER)));
        await fixBatch(request);
        after(request.repo);
      },
    });
    expect([outcome.exitCode, linked]).toEqual([0, [true]]);
    expect(committedFiles(dir)).toEqual([lateName(1)]);
    expect(lstatSync(join(dir, 'node_modules')).isDirectory()).toBe(true);
    expect(readFileSync(join(dir, MARKER), 'utf8')).toBe(MARKER_SOURCE);
    expectNoCheckout(dir, requests);
  });

  it('[AG-35] a project without node_modules gets none in the checkout', async () => {
    const present: boolean[] = [];
    const { dir, outcome } = await drive({
      act: async (request) => {
        present.push(existsSync(join(request.repo, 'node_modules')));
        await fixBatch(request);
      },
    });
    expect([outcome.exitCode, present, subjects(dir)]).toEqual([0, [false], ['base', SUBJECT]]);
  });
});
