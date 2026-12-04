import { existsSync } from 'node:fs';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { CheckInteraction } from '../src/check/fix.ts';
import type { PolishRequest } from '../src/polish.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import {
  CONFINEMENT,
  DURATION_SOURCE,
  FIXED_SOURCE,
  IGNORED_OUTPUT,
  LATE_SOURCE,
  NAPPED_SOURCE,
  TEST_SOURCE,
  agentHooks,
  agentPrograms,
  checkAfter,
  commitAll,
  committedFiles,
  dogfoodLine,
  expectBytes,
  expectNoCheckout,
  filesOfBatch,
  fixBatch,
  git,
  gitProject,
  head,
  isCheckout,
  lateFiles,
  lateName,
  noProgressLine,
  pathWith,
  runAgent,
  scriptedHarness,
  staged,
  status,
  subjects,
} from './support/agent-project.ts';
import { fakeWorld } from './support/fake-ports.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  realPorts,
  writeTree,
} from './support/project.ts';

const AGENT = ['--fix', '--yes', '--agent=claude'];
const OTHER_SOURCE = 'export const other = 1;\n';
const USER_SOURCE = 'export const user = 1;\n';
const TEST_FILE = 'test/a.spec.ts';
const BETWEEN_LINE = 'check --fix: the working tree changed between batches; stopped';
const INTERNAL = 'better-effect check: internal error: ';

const duringLine = (batch: number): string =>
  `check --fix: the working tree changed during batch ${String(batch)}; the batch was not applied`;

const CHECKED_LINE =
  'check --fix: the working tree changed while batch 1 was checked; the batch was not applied';

const batchSubject = (batch: number, before: number, after: number): string =>
  `check --fix agent batch ${String(batch)}: ${String(before)} to ${String(after)} findings`;

afterAll(cleanupProjects);

function asking(answer: string, interactive = true): [string[], CheckInteraction] {
  const questions: string[] = [];
  const ask = (question: string): Promise<string> => {
    questions.push(question);
    return Promise.resolve(answer);
  };
  return [questions, { interactive, ask }];
}

function commitInCheckout(request: PolishRequest): void {
  git(request.repo, 'add', '-A');
  git(request.repo, 'commit', '-q', '-m', 'harness commit');
}

const twoDurations = {
  'src/one/a.ts': DURATION_SOURCE,
  'src/one/deep/c.ts': DURATION_SOURCE,
  'src/two/b.ts': DURATION_SOURCE,
};

describe('check --fix with a scope', () => {
  it.each<[string, string, readonly [string, string, string]]>([
    ['a file', 'src/one/a.ts', [NAPPED_SOURCE, DURATION_SOURCE, DURATION_SOURCE]],
    ['a folder', 'src/one', [NAPPED_SOURCE, NAPPED_SOURCE, DURATION_SOURCE]],
  ])(
    '[AG-05] step 1 writes only inside %s',
    async (_title, argument, [a, c, b]) => {
      const dir = await makeProject(twoDurations);
      await runAgent(dir, ['--fix', '--yes', argument], {});
      await expectBytes(dir, { 'src/one/a.ts': a, 'src/one/deep/c.ts': c, 'src/two/b.ts': b });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-05] [regression] without file arguments step 1 covers the project',
    async () => {
      const dir = await makeProject(twoDurations);
      await runAgent(dir, ['--fix', '--yes'], {});
      await expectBytes(dir, { 'src/one/a.ts': NAPPED_SOURCE, 'src/two/b.ts': NAPPED_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('check --fix: when the agent step runs', () => {
  it.each<[string, string, readonly string[], Record<string, string>, number]>([
    ['claude', 'claude', [], { 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) }, 1],
    ['codex', 'codex', ['claude'], lateFiles(1), 1],
    ['claude', 'claude', ['codex'], { 'src/a.ts': DURATION_SOURCE }, 0],
  ])(
    '[AG-06] %s that is not installed leaves step 1 only (%s, installed %j)',
    async (agent, program, installed, files, exitCode) => {
      const dir = await gitProject(files);
      const base = head(dir);
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(dir, ['--fix', '--yes', `--agent=${agent}`], {
        harness,
        env: await pathWith(installed),
      });
      expect(outcome.lines).toContain(
        `check --fix: agent ${agent} (${program}) not found in PATH; only step 1 ran`,
      );
      expect(outcome.lines.join('\n')).not.toContain(CONFINEMENT);
      expect(outcome.exitCode).toBe(exitCode);
      expect(requests).toEqual([]);
      expect(head(dir)).toBe(base);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-07] the question lists the installed agents and the answer codex runs codex',
    async () => {
      const dir = await gitProject(lateFiles(1));
      const [questions, interaction] = asking('codex');
      const { calls, ports } = agentPrograms();
      const env = await pathWith(['claude', 'codex']);
      const outcome = await runAgent(dir, ['--fix'], { env, interaction }, ports);
      expect(questions).toHaveLength(1);
      for (const choice of ['claude', 'codex', 'none']) expect(questions[0]).toContain(choice);
      expect(calls.map((call) => call.command)).toEqual(['codex']);
      expect(outcome.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each(['none', 'maybe', ''])(
    '[AG-07] the answer "%s" runs step 1 only',
    async (answer) => {
      const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) });
      const base = head(dir);
      const [questions, interaction] = asking(answer);
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(
        dir,
        ['--fix', '--yes'],
        await agentHooks(harness, { interaction }),
      );
      expect(questions).toHaveLength(1);
      expect(requests).toEqual([]);
      expect(outcome.exitCode).toBe(1);
      expect(head(dir)).toBe(base);
      await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each<[string, boolean, readonly string[]]>([
    ['without a terminal', false, ['claude', 'codex']],
    ['with no agent installed', true, []],
  ])(
    '[AG-07] [regression] %s no question is asked and no agent starts',
    async (_title, interactive, installed) => {
      const dir = await gitProject(lateFiles(1));
      const [questions, interaction] = asking('claude', interactive);
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(dir, ['--fix'], {
        harness,
        interaction,
        env: await pathWith(installed),
      });
      expect(questions).toEqual([]);
      expect(requests).toEqual([]);
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each<[string, (dir: string) => Promise<void>]>([
    ['a modified file', (dir) => writeTree(dir, { 'src/other.ts': USER_SOURCE })],
    ['an untracked file', (dir) => writeTree(dir, { 'src/new.ts': USER_SOURCE })],
    [
      'a staged file',
      async (dir) => {
        await writeTree(dir, { 'src/other.ts': USER_SOURCE });
        git(dir, 'add', 'src/other.ts');
      },
    ],
  ])(
    '[AG-08] %s stops the agent step before anything is written',
    async (_title, dirty) => {
      const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, 'src/other.ts': OTHER_SOURCE });
      await dirty(dir);
      const [base, before] = [head(dir), status(dir)];
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.exitCode).toBe(2);
      expect(outcome.lines.join('\n')).toContain('commit or stash');
      expect(outcome.lines.join('\n')).toContain('rolls back with git');
      expect([head(dir), status(dir)]).toEqual([base, before]);
      await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
      expect(requests).toEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-08] an untracked be-check.jsonl is refused with how to clear it',
    async () => {
      const dir = await gitProject({ '.gitignore': 'node_modules/\n', ...lateFiles(1) });
      await writeTree(dir, { 'be-check.jsonl': '{}\n' });
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.exitCode).toBe(2);
      const text = outcome.lines.join('\n');
      expect(text).toContain('be-check.jsonl');
      expect(text).toContain('.gitignore');
      expect(text).toContain('remove');
      await expectBytes(dir, { 'be-check.jsonl': '{}\n' });
      expect(requests).toEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-08] a dirty tree is fine when the answer chooses no agent',
    async () => {
      const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) });
      await writeTree(dir, { 'src/new.ts': USER_SOURCE });
      const [questions, interaction] = asking('none');
      const { harness } = scriptedHarness();
      const outcome = await runAgent(
        dir,
        ['--fix', '--yes'],
        await agentHooks(harness, { interaction }),
      );
      expect(questions).toHaveLength(1);
      expect(outcome.exitCode).toBe(1);
      await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE, 'src/new.ts': USER_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-09] when step 1 leaves nothing its changes are committed and the agent is not called',
    async () => {
      const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE });
      const base = head(dir);
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.exitCode).toBe(0);
      expect(requests).toEqual([]);
      expect(git(dir, 'rev-parse', 'HEAD~1').trim()).toBe(base);
      expect(committedFiles(dir)).toEqual(['src/a.ts']);
      expect(status(dir)).toBe('');
      expect(outcome.lines.join('\n')).not.toContain(CONFINEMENT);
      expect(outcome.lines.at(-1)).toBe(dogfoodLine([1, 1, 0, 0]));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('check --fix: the agent loop', () => {
  it(
    '[AG-10] the step-1 commit holds only what step 1 wrote',
    async () => {
      const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE });
      const { harness } = scriptedHarness();
      const stageUserFile = {
        id: 'user-stages',
        generate: async (): Promise<readonly []> => {
          await writeTree(dir, { 'src/user.ts': USER_SOURCE });
          git(dir, 'add', 'src/user.ts');
          return [];
        },
      };
      const hooks = await agentHooks(harness, { generators: [stageUserFile] });
      const outcome = await runAgent(dir, AGENT, hooks);
      expect(outcome.exitCode).toBe(0);
      expect(committedFiles(dir)).toEqual(['src/a.ts']);
      expect(status(dir)).toBe('A  src/user.ts\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-10] a rolled-back batch leaves the step-1 commit in place',
    async () => {
      const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) });
      const { harness } = scriptedHarness(() => Promise.resolve());
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.lines).toContain(noProgressLine(1));
      expect(subjects(dir)).toHaveLength(2);
      expect(committedFiles(dir)).toEqual(['src/a.ts']);
      expect(status(dir)).toBe('');
      await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-11] 25 findings take three batches with one commit each',
    async () => {
      const dir = await gitProject(lateFiles(25));
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(requests.map((request) => request.batch.split('\n').at(-1))).toEqual([
        '10 of 25 findings shown, 15 left. Fix these, commit, run again.',
        '10 of 15 findings shown, 5 left. Fix these, commit, run again.',
        '5 of 5 findings shown, 0 left. Fix these, commit, run again.',
      ]);
      expect(requests.map((request) => filesOfBatch(request.batch).length)).toEqual([10, 10, 5]);
      expect(requests.map((request) => request.round)).toEqual([1, 2, 3]);
      expect(requests.map((request) => isCheckout(request.repo))).toEqual([true, true, true]);
      expect(subjects(dir)).toEqual([
        'base',
        batchSubject(1, 25, 15),
        batchSubject(2, 15, 5),
        batchSubject(3, 5, 0),
      ]);
      expect(outcome.exitCode).toBe(0);
      expect(status(dir)).toBe('');
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each<[string, (request: PolishRequest) => Promise<void>]>([
    ['changes nothing', () => Promise.resolve()],
    ['adds a finding', (request) => writeTree(request.repo, { 'src/extra.ts': LATE_SOURCE })],
  ])(
    '[AG-12] a batch that %s never reaches the tree and stops the loop',
    async (_title, act) => {
      const dir = await gitProject(lateFiles(1));
      const base = head(dir);
      const { harness, requests } = scriptedHarness(act);
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.lines).toContain(noProgressLine(1));
      expect(outcome.exitCode).toBe(1);
      expect(requests).toHaveLength(1);
      expect([head(dir), status(dir)]).toEqual([base, '']);
      expect(existsSync(join(dir, 'src/extra.ts'))).toBe(false);
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each<[string, readonly string[], (repo: string) => Promise<void>, string]>([
    ['deletes a test', [], (repo) => rm(join(repo, TEST_FILE)), `fence violated: ${TEST_FILE}`],
    [
      'skips a test',
      [],
      (repo) => writeTree(repo, { [TEST_FILE]: TEST_SOURCE.replace('it(', 'it.skip(') }),
      `fence violated: ${TEST_FILE}`,
    ],
    [
      'loosens a matcher',
      [],
      (repo) => writeTree(repo, { [TEST_FILE]: TEST_SOURCE.replace('toEqual(2)', 'toBeTruthy()') }),
      `fence violated: ${TEST_FILE}`,
    ],
    [
      'edits a file outside the scope',
      [lateName(1)],
      (repo) => writeTree(repo, { 'src/other.ts': USER_SOURCE }),
      'outside the scope: src/other.ts',
    ],
  ])(
    '[AG-13] a batch that %s is dropped with the reason',
    async (_title, scope, tamper, reason) => {
      const dir = await gitProject({
        ...lateFiles(1),
        'src/other.ts': OTHER_SOURCE,
        [TEST_FILE]: TEST_SOURCE,
      });
      const base = head(dir);
      const { harness, requests } = scriptedHarness(async (request) => {
        await fixBatch(request);
        await tamper(request.repo);
      });
      const outcome = await runAgent(dir, [...AGENT, ...scope], await agentHooks(harness));
      expect(outcome.lines.join('\n')).toContain(reason);
      expect(outcome.exitCode).toBe(1);
      expect(requests).toHaveLength(1);
      expect([head(dir), status(dir)]).toEqual([base, '']);
      await expectBytes(dir, {
        [lateName(1)]: LATE_SOURCE,
        'src/other.ts': OTHER_SOURCE,
        [TEST_FILE]: TEST_SOURCE,
      });
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-14] an agent that fails leaves the tree untouched',
    async () => {
      const dir = await gitProject(lateFiles(1));
      const base = head(dir);
      const { harness, requests } = scriptedHarness(async (request) => {
        await fixBatch(request);
        throw new Error('boom');
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.lines.join('\n')).toContain('agent failed: boom');
      expect(outcome.exitCode).toBe(1);
      expect([head(dir), status(dir)]).toEqual([base, '']);
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-15] the last line gives the counts of both steps',
    async () => {
      const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, ...lateFiles(2) });
      const { harness } = scriptedHarness();
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.lines.at(-1)).toBe(dogfoodLine([3, 1, 2, 0]));
      expect(outcome.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-15] a run that stops early counts what is left',
    async () => {
      const dir = await gitProject(lateFiles(2));
      const { harness, requests } = scriptedHarness(async (request) => {
        if (request.round === 1) await writeTree(request.repo, { [lateName(1)]: FIXED_SOURCE });
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(requests).toHaveLength(2);
      expect(outcome.lines).toContain(noProgressLine(2));
      expect(outcome.lines.at(-1)).toBe(dogfoodLine([2, 0, 1, 1]));
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-16] a check that throws in the checkout applies nothing and exits 7',
    async () => {
      const dir = await gitProject(lateFiles(1));
      const base = head(dir);
      const { harness, requests } = scriptedHarness();
      const check = checkAfter((cwd) => {
        if (isCheckout(cwd) && requests.length > 0) throw new Error('checkout boom');
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness, { check }));
      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines.join('\n')).toContain(`${INTERNAL}checkout boom`);
      expect([head(dir), status(dir)]).toEqual([base, '']);
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-16] a live check that throws after publication keeps the batch commit and exits 7',
    async () => {
      const dir = await gitProject(lateFiles(1));
      const base = head(dir);
      const { harness, requests } = scriptedHarness();
      const check = checkAfter((cwd) => {
        if (!isCheckout(cwd) && head(dir) !== base) throw new Error('live boom');
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness, { check }));
      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines.join('\n')).toContain(`${INTERNAL}live boom`);
      expect(subjects(dir)).toEqual(['base', batchSubject(1, 1, 0)]);
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-17] findings outside the scope only do not start the agent step',
    async () => {
      const dir = await gitProject({ 'src/clean.ts': OTHER_SOURCE, ...lateFiles(1) });
      const base = head(dir);
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(dir, [...AGENT, 'src/clean.ts'], await agentHooks(harness));
      expect(requests).toEqual([]);
      expect(outcome.exitCode).toBe(0);
      expect(outcome.lines.join('\n')).not.toContain(CONFINEMENT);
      expect(outcome.lines.at(-1)).toBe(dogfoodLine([0, 0, 0, 0]));
      expect(head(dir)).toBe(base);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-18] without a git repository nothing is written and git is asked for',
    async () => {
      const dir = await makeProject({ 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) });
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.exitCode).toBe(2);
      expect(outcome.lines.join('\n')).toContain('git is needed');
      await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
      expect(requests).toEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[AG-20] [regression] the polish launcher keeps its default arguments', async () => {
    const { ports, execCalls } = fakeWorld();
    await launcherFor('codex', ports).fix({ batch: 'b', repo: '/repo', round: 1 });
    await launcherFor('claude-code', ports).fix({ batch: 'b', repo: '/repo', round: 1 });
    expect(execCalls.map((call) => call.args.slice(0, -1))).toEqual([
      ['exec', '--full-auto'],
      ['-p', '--permission-mode', 'acceptEdits'],
    ]);
  });
});

describe('check --fix: what a batch may bring back', () => {
  it.each<[string, Readonly<Record<string, string>>, string]>([
    [
      'a file outside the scope',
      { 'src/other.ts': USER_SOURCE },
      'outside the scope: src/other.ts',
    ],
    [
      'a weakened test',
      { [TEST_FILE]: TEST_SOURCE.replace('toEqual(2)', 'toBeTruthy()') },
      `fence violated: ${TEST_FILE}`,
    ],
  ])(
    '[AG-23] a harness that commits %s is still seen',
    async (title, edit, reason) => {
      const dir = await gitProject({
        ...lateFiles(1),
        'src/other.ts': OTHER_SOURCE,
        [TEST_FILE]: TEST_SOURCE,
      });
      const base = head(dir);
      const { harness } = scriptedHarness(async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, edit);
        commitInCheckout(request);
      });
      const scope = title === 'a weakened test' ? [] : [lateName(1)];
      const outcome = await runAgent(dir, [...AGENT, ...scope], await agentHooks(harness));
      expect(outcome.lines.join('\n')).toContain(reason);
      expect([head(dir), status(dir)]).toEqual([base, '']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-23] a good edit that the harness committed is published as one commit of this command',
    async () => {
      const dir = await gitProject(lateFiles(1));
      const base = head(dir);
      const { harness } = scriptedHarness(async (request) => {
        await fixBatch(request);
        commitInCheckout(request);
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.exitCode).toBe(0);
      expect(subjects(dir)).toEqual(['base', batchSubject(1, 1, 0)]);
      expect(git(dir, 'rev-list', '--parents', '-n', '1', 'HEAD').trim()).toBe(
        `${head(dir)} ${base}`,
      );
      await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-24] a batch that turns a file into a link out of the project is dropped',
    async () => {
      const outside = await makeProject({ 'out.ts': FIXED_SOURCE });
      const dir = await gitProject(lateFiles(1));
      const base = head(dir);
      const { harness, requests } = scriptedHarness(async (request) => {
        await rm(join(request.repo, lateName(1)));
        await symlink(join(outside, 'out.ts'), join(request.repo, lateName(1)));
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(requests).toHaveLength(1);
      expect(outcome.lines.join('\n')).toContain('batch 1');
      expect(outcome.exitCode).toBe(1);
      expect([head(dir), status(dir)]).toEqual([base, '']);
      await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('check --fix: a tree that changes under the loop', () => {
  it(
    '[AG-25] an edit between two batches stops the loop and is left alone',
    async () => {
      const dir = await gitProject(lateFiles(11));
      const base = head(dir);
      const { harness, requests } = scriptedHarness();
      const check = checkAfter(async (cwd) => {
        if (!isCheckout(cwd) && head(dir) !== base) {
          await writeTree(dir, { 'src/notes.ts': USER_SOURCE });
        }
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness, { check }));
      expect(outcome.lines).toContain(BETWEEN_LINE);
      expect(requests).toHaveLength(1);
      expect(subjects(dir)).toEqual(['base', batchSubject(1, 11, 1)]);
      expect(status(dir)).toBe('?? src/notes.ts\n');
      await expectBytes(dir, { 'src/notes.ts': USER_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-27] a harness that writes into the live project loses its batch',
    async () => {
      const dir = await gitProject(lateFiles(1));
      const base = head(dir);
      const { harness, requests } = scriptedHarness(() =>
        writeTree(dir, { 'be-sentinel.txt': 'sentinel\n' }),
      );
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.lines).toContain(duringLine(1));
      expect(outcome.exitCode).toBe(1);
      expect([head(dir), status(dir), staged(dir)]).toEqual([base, '?? be-sentinel.txt\n', '']);
      await expectBytes(dir, { 'be-sentinel.txt': 'sentinel\n', [lateName(1)]: LATE_SOURCE });
      expectNoCheckout(dir, requests);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each<[string, (request: PolishRequest) => Promise<void>]>([
    ['a batch that would be accepted', fixBatch],
    ['a batch that would be rejected', () => Promise.resolve()],
  ])(
    '[AG-27] a user edit while the harness runs drops %s',
    async (_title, act) => {
      const dir = await gitProject(lateFiles(1));
      const base = head(dir);
      const { harness } = scriptedHarness(async (request) => {
        await act(request);
        await writeTree(dir, { 'src/user.ts': USER_SOURCE });
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.lines).toContain(duringLine(1));
      expect([head(dir), status(dir)]).toEqual([base, '?? src/user.ts\n']);
      await expectBytes(dir, { 'src/user.ts': USER_SOURCE, [lateName(1)]: LATE_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-27] an edit during the second batch keeps the first batch commit',
    async () => {
      const dir = await gitProject(lateFiles(11));
      const { harness } = scriptedHarness(async (request) => {
        await fixBatch(request);
        if (request.round === 2) await writeTree(dir, { 'src/user.ts': USER_SOURCE });
      });
      const outcome = await runAgent(dir, AGENT, await agentHooks(harness));
      expect(outcome.lines).toContain(duringLine(2));
      expect(subjects(dir)).toEqual(['base', batchSubject(1, 11, 1)]);
      await expectBytes(dir, { 'src/user.ts': USER_SOURCE, [lateName(11)]: LATE_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const changes: readonly (readonly [string, string, boolean])[] = [
    ['an edit to a file the batch changes', lateName(1), false],
    ['an unstaged edit to another file', 'src/other.ts', false],
    ['a staged edit to another file', 'src/other.ts', true],
    ['a new untracked file', 'src/new.ts', false],
  ];

  async function changedWhileChecked(
    file: string,
    stage: boolean,
    act: (request: PolishRequest) => Promise<void>,
  ): Promise<{ lines: readonly string[]; exitCode: number }> {
    const dir = await gitProject({ ...lateFiles(1), 'src/other.ts': OTHER_SOURCE });
    const base = head(dir);
    const { harness, requests } = scriptedHarness(act);
    let seen: readonly string[] | undefined;
    const check = checkAfter(async (cwd) => {
      if (!isCheckout(cwd) || requests.length === 0 || seen !== undefined) return;
      await writeTree(dir, { [file]: USER_SOURCE });
      if (stage) git(dir, 'add', file);
      seen = [status(dir), staged(dir)];
    });
    const outcome = await runAgent(dir, AGENT, await agentHooks(harness, { check }));
    expect([status(dir), staged(dir)]).toEqual(seen);
    expect(head(dir)).toBe(base);
    await expectBytes(dir, { [file]: USER_SOURCE });
    expectNoCheckout(dir, requests);
    return outcome;
  }

  it.each(changes)(
    '[AG-29] %s made while the batch is checked drops an accepted batch',
    async (_title, file, stage) => {
      const outcome = await changedWhileChecked(file, stage, fixBatch);
      expect(outcome.lines).toContain(CHECKED_LINE);
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-29] an edit made while a useless batch is checked is left alone',
    async () => {
      const outcome = await changedWhileChecked(lateName(1), false, () => Promise.resolve());
      expect(outcome.lines).toContain(noProgressLine(1));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('check --fix: the agent and the output', () => {
  it(
    '[AG-28] the normal output of the whole project comes before the counts of the scope',
    async () => {
      const dir = await gitProject(lateFiles(2));
      const { harness } = scriptedHarness();
      const outcome = await runAgent(dir, [...AGENT, lateName(1)], await agentHooks(harness));
      const confinement = outcome.lines.findIndex((line) => line.includes(CONFINEMENT));
      const outside = outcome.lines.findIndex((line) => line.startsWith(`${lateName(2)}:1: `));
      const summary = outcome.lines.findIndex((line) =>
        line.includes('files still use Effect; 1 findings'),
      );
      expect(confinement).toBeGreaterThanOrEqual(0);
      expect(outside).toBeGreaterThan(confinement);
      expect(summary).toBeGreaterThan(outside);
      expect(outcome.lines.slice(summary + 1)).toEqual([dogfoodLine([1, 0, 1, 0])]);
      expect(outcome.exitCode).toBe(0);
      await expectBytes(dir, { [lateName(2)]: LATE_SOURCE });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each([
    ['claude', ['-p', '--permission-mode', 'acceptEdits']],
    ['codex', ['exec', '--sandbox', 'workspace-write']],
  ])(
    '[AG-30] %s is started with its confinement flags inside the isolated checkout',
    async (agent, flags) => {
      const dir = await gitProject(lateFiles(1));
      const { calls, ports } = agentPrograms();
      const env = await pathWith(['claude', 'codex']);
      const outcome = await runAgent(dir, ['--fix', '--yes', `--agent=${agent}`], { env }, ports);
      expect(calls.map((call) => [call.command, ...call.args.slice(0, -1)])).toEqual([
        [agent, ...flags],
      ]);
      expect(calls[0]?.args.at(-1)).toContain(lateName(1));
      expect(calls.map((call) => isCheckout(call.cwd) && call.cwd !== dir)).toEqual([true]);
      expect(outcome.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each([
    ['claude', 'claude-code', '--permission-mode acceptEdits'],
    ['codex', 'codex', '--sandbox workspace-write'],
  ] as const)(
    '[AG-31] %s is announced once with the sandbox it runs under',
    async (agent, name, flags) => {
      const dir = await gitProject(lateFiles(11));
      const { harness } = scriptedHarness(fixBatch, name);
      const args = ['--fix', '--yes', `--agent=${agent}`];
      const outcome = await runAgent(dir, args, await agentHooks(harness));
      expect(outcome.lines.filter((line) => line.includes(CONFINEMENT))).toEqual([
        `check --fix: ${agent} ${CONFINEMENT} under its own sandbox (${flags}); better-effect commits only a verified change`,
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AG-36] a folder below the root of its repository is refused before anything is written',
    async () => {
      const root = await makeProject({
        '.gitignore': IGNORED_OUTPUT,
        'pkg/tsconfig.json': FIXTURE_TSCONFIG,
        'pkg/src/a.ts': DURATION_SOURCE,
      });
      commitAll(root);
      const base = head(root);
      const { harness, requests } = scriptedHarness();
      const outcome = await runAgent(
        join(root, 'pkg'),
        AGENT,
        await agentHooks(harness),
        realPorts,
      );
      expect(outcome.exitCode).toBe(2);
      expect(outcome.lines.join('\n')).toMatch(
        /check --fix: the agent step runs from the root of the git repository, not from pkg\/?; run it there and name the files/,
      );
      expect([head(root), status(root)]).toEqual([base, '']);
      await expectBytes(root, { 'pkg/src/a.ts': DURATION_SOURCE });
      expect(requests).toEqual([]);
      expectNoCheckout(root);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
