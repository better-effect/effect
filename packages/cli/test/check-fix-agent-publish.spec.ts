import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import type { PolishRequest } from '../src/polish.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import {
  FIXED_SOURCE,
  LATE_SOURCE,
  agentHooks,
  committedFiles,
  expectBytes,
  expectNoCheckout,
  fixBatch,
  git,
  gitProject,
  head,
  interceptingPorts,
  isCheckout,
  lateFiles,
  lateName,
  noProgressLine,
  runAgent,
  scriptedHarness,
  staged,
  status,
  subjects,
} from './support/agent-project.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, writeTree } from './support/project.ts';

const AGENT = ['--fix', '--yes', '--agent=claude'];
const OTHER_SOURCE = 'export const other = 1;\n';
const USER_SOURCE = 'export const user = 1;\n';
const ADDED_SOURCE = 'export const added = 1;\n';
const SUBJECT = 'check --fix agent batch 1: 1 to 0 findings';
const REFUSED: ExecResult = { code: 128, stdout: '', stderr: 'fatal: boom\nhint: more\n' };

const COULD_NOT_APPLY = /^check --fix: could not apply batch 1: .+; the batch was not applied$/;

const failureLine = (start: string, end: string): string =>
  `check --fix: ${start}: fatal: boom; ${end}`;

afterAll(cleanupProjects);

function atGit(
  command: string,
  actions: readonly ((dir: string) => Promise<ExecResult | undefined>)[],
  dir: string,
): Ports {
  let seen = 0;
  return interceptingPorts(async (call) => {
    if (call.command !== 'git' || call.args[0] !== command) return undefined;
    const action = actions[seen];
    seen += 1;
    return action === undefined ? undefined : action(dir);
  });
}

const passing = (): Promise<undefined> => Promise.resolve(undefined);

const failing = (): Promise<ExecResult> => Promise.resolve(REFUSED);

const editing =
  (file: string, stage: boolean) =>
  async (dir: string): Promise<undefined> => {
    await writeTree(dir, { [file]: USER_SOURCE });
    if (stage) git(dir, 'add', file);
    return undefined;
  };

async function oneFinding(): Promise<{ dir: string; base: string }> {
  const dir = await gitProject({ ...lateFiles(1), 'src/other.ts': OTHER_SOURCE });
  return { dir, base: head(dir) };
}

describe('check --fix: publishing a batch beside user changes', () => {
  it.each(['read-tree', 'update-ref'])(
    '[AG-32] a file staged just before git %s stays staged and out of the batch commit',
    async (command) => {
      const { dir } = await oneFinding();
      const { harness, requests } = scriptedHarness();
      const ports = atGit(command, [editing('src/other.ts', true)], dir);
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness), ports);
      expect(outcome.exitCode).toBe(0);
      expect(subjects(dir)).toEqual(['base', SUBJECT]);
      expect(committedFiles(dir)).toEqual([lateName(1)]);
      expect(status(dir)).toBe('M  src/other.ts\n');
      await expectBytes(dir, { 'src/other.ts': USER_SOURCE, [lateName(1)]: FIXED_SOURCE });
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each<[string, string, boolean, (request: PolishRequest) => Promise<void>]>([
    ['a staged edit to a file of the batch', lateName(1), true, fixBatch],
    [
      'an untracked file where the batch adds one',
      'src/added.ts',
      false,
      async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, { 'src/added.ts': ADDED_SOURCE });
      },
    ],
  ])(
    '[AG-32] %s makes git refuse the batch',
    async (_title, file, stage, act) => {
      const { dir, base } = await oneFinding();
      const { harness, requests } = scriptedHarness(act);
      let before: readonly string[] = [];
      const ports = atGit(
        'read-tree',
        [
          async () => {
            await editing(file, stage)(dir);
            before = [status(dir), staged(dir)];
            return undefined;
          },
        ],
        dir,
      );
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness), ports);
      expect(outcome.lines.filter((line) => COULD_NOT_APPLY.test(line))).toHaveLength(1);
      expect(outcome.exitCode).toBe(1);
      expect([head(dir), status(dir), staged(dir)]).toEqual([base, ...before]);
      await expectBytes(dir, { [file]: USER_SOURCE });
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('check --fix: a publication command that fails', () => {
  it.each([
    ['commit-tree', failureLine('could not apply batch 1', 'the batch was not applied')],
    ['update-ref', failureLine('could not commit batch 1', 'the batch was not applied')],
  ])(
    '[AG-33] a failed git %s leaves the tree at its start',
    async (command, line) => {
      const { dir, base } = await oneFinding();
      const { harness, requests } = scriptedHarness();
      const ports = atGit(command, [failing], dir);
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness), ports);
      expect(outcome.lines).toContain(line);
      expect(outcome.exitCode).toBe(1);
      expect([head(dir), status(dir), staged(dir)]).toEqual([base, '', '']);
      await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-33] a restore that git refuses is not forced',
    async () => {
      const { dir, base } = await oneFinding();
      const { harness, requests } = scriptedHarness();
      const ports = atGit(
        'update-ref',
        [
          async () => {
            await editing(lateName(1), false)(dir);
            return REFUSED;
          },
        ],
        dir,
      );
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness), ports);
      expect(outcome.lines).toContain(
        failureLine('batch 1 is in the working tree but not committed', 'see git status'),
      );
      expect(outcome.exitCode).toBe(1);
      expect(head(dir)).toBe(base);
      await expectBytes(dir, { [lateName(1)]: USER_SOURCE });
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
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

describe('check --fix: progress is counted alike on both sides', () => {
  it(
    '[AG-34] a checkout that sees fewer findings does not make an idle batch pass',
    async () => {
      const dir = await gitProject(lateFiles(2));
      const base = head(dir);
      const { harness, requests } = scriptedHarness(() => Promise.resolve());
      const fewer: typeof check = async (project, options, ports, plugin) => {
        const result = await check(project, options, ports, plugin);
        if (!isCheckout(project.cwd)) return result;
        return { ...result, findings: result.findings.slice(1) };
      };
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness, { check: fewer }));
      expect(outcome.lines).toContain(noProgressLine(1));
      expect(requests).toHaveLength(1);
      expect([head(dir), status(dir)]).toEqual([base, '']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-34] a batch that does not lower the live count is rolled back',
    async () => {
      const { dir, base } = await oneFinding();
      const { harness, requests } = scriptedHarness();
      const hooks = await agentHooks(harness, { check: staleLiveCheck(dir) });
      const outcome = await runAgent(dir, AGENT, hooks);
      expect(outcome.lines).toContain(noProgressLine(1));
      expect(outcome.exitCode).toBe(1);
      expect(requests).toHaveLength(1);
      expect([head(dir), status(dir)]).toEqual([base, '']);
      await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-34] a rollback that git refuses leaves the batch committed and says so',
    async () => {
      const { dir } = await oneFinding();
      const { harness } = scriptedHarness();
      const hooks = await agentHooks(harness, { check: staleLiveCheck(dir) });
      const ports = atGit('update-ref', [passing, failing], dir);
      const outcome = await runAgent(dir, AGENT, hooks, ports);
      expect(outcome.lines).toContain(
        failureLine('batch 1 made no progress and is still committed', 'see git log'),
      );
      expect(subjects(dir)).toEqual(['base', SUBJECT]);
      await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

const MARKER = 'node_modules/marker/index.js';
const MARKER_SOURCE = 'export const marker = 1;\n';

describe('check --fix: the dependencies of the checkout', () => {
  it.each<[string, (request: PolishRequest) => void]>([
    ['fixes its batch', () => undefined],
    [
      'also stages everything and commits',
      (request) => {
        git(request.repo, 'add', '-A');
        git(request.repo, 'commit', '-q', '-m', 'harness commit');
      },
    ],
  ])(
    '[AG-35] a harness that %s leaves node_modules out of the batch commit',
    async (_title, after) => {
      const dir = await gitProject(lateFiles(1));
      await writeTree(dir, { [MARKER]: MARKER_SOURCE });
      const linked: boolean[] = [];
      const { harness, requests } = scriptedHarness(async (request) => {
        linked.push(existsSync(join(request.repo, MARKER)));
        await fixBatch(request);
        after(request);
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.exitCode).toBe(0);
      expect(linked).toEqual([true]);
      expect(committedFiles(dir)).toEqual([lateName(1)]);
      expect(lstatSync(join(dir, 'node_modules')).isDirectory()).toBe(true);
      expect(readFileSync(join(dir, MARKER), 'utf8')).toBe(MARKER_SOURCE);
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-35] a project without node_modules gets none in the checkout',
    async () => {
      const dir = await gitProject(lateFiles(1));
      const present: boolean[] = [];
      const { harness } = scriptedHarness(async (request) => {
        present.push(existsSync(join(request.repo, 'node_modules')));
        await fixBatch(request);
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.exitCode).toBe(0);
      expect(present).toEqual([false]);
      expect(subjects(dir)).toEqual(['base', SUBJECT]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
