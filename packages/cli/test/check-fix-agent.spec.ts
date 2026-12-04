import { existsSync } from 'node:fs';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import type { CheckInteraction } from '../src/check/fix.ts';
import type { PolishRequest } from '../src/polish.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import {
  AGENT_ARGS,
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
  drive,
  expectBytes,
  expectNoCheckout,
  filesOfBatch,
  fixBatch,
  git,
  gitProject,
  head,
  idle,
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
  writeTree,
} from './support/project.ts';

const OTHER_SOURCE = 'export const other = 1;\n';
const USER_SOURCE = 'export const user = 1;\n';
const TEST_FILE = 'test/a.spec.ts';
const WEAKENED = TEST_SOURCE.replace('toEqual(2)', 'toBeTruthy()');
const FENCED = { ...lateFiles(1), 'src/other.ts': OTHER_SOURCE, [TEST_FILE]: TEST_SOURCE };
const MIXED = { 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) };
const BETWEEN_LINE = 'check --fix: the working tree changed between batches; stopped';
const CHECKED_LINE =
  'check --fix: the working tree changed while batch 1 was checked; the batch was not applied';

const duringLine = (batch: number): string =>
  `check --fix: the working tree changed during batch ${String(batch)}; the batch was not applied`;

const batchSubject = (batch: number, before: number, after: number): string =>
  `check --fix agent batch ${String(batch)}: ${String(before)} to ${String(after)} findings`;

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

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
  it.each<[string, readonly string[], readonly [string, string, string]]>([
    ['inside a file', ['src/one/a.ts'], [NAPPED_SOURCE, DURATION_SOURCE, DURATION_SOURCE]],
    ['inside a folder', ['src/one'], [NAPPED_SOURCE, NAPPED_SOURCE, DURATION_SOURCE]],
  ])('[AG-05] step 1 writes only %s', async (_title, scope, [a, c, b]) => {
    const dir = await makeProject(twoDurations);
    await runAgent(dir, ['--fix', '--yes', ...scope], {});
    await expectBytes(dir, { 'src/one/a.ts': a, 'src/one/deep/c.ts': c, 'src/two/b.ts': b });
  });

  it('[AG-05] [regression] without file arguments step 1 covers the project', async () => {
    const dir = await makeProject(twoDurations);
    await runAgent(dir, ['--fix', '--yes'], {});
    await expectBytes(dir, { 'src/one/a.ts': NAPPED_SOURCE, 'src/two/b.ts': NAPPED_SOURCE });
  });
});

describe('check --fix: when the agent step runs', () => {
  it.each<[string, readonly string[], Record<string, string>, number]>([
    ['claude', [], MIXED, 1],
    ['codex', ['claude'], lateFiles(1), 1],
    ['claude', ['codex'], { 'src/a.ts': DURATION_SOURCE }, 0],
  ])(
    '[AG-06] %s that is not installed leaves step 1 only (installed %j)',
    async (agent, installed, files, exitCode) => {
      const dir = await gitProject(files);
      const base = head(dir);
      const { harness, requests } = scriptedHarness();
      const env = await pathWith(installed);
      const args = ['--fix', '--yes', `--agent=${agent}`];
      const outcome = await runAgent(dir, args, { harness, env });
      expect(outcome.lines).toContain(
        `check --fix: agent ${agent} (${agent}) not found in PATH; only step 1 ran`,
      );
      expect(outcome.lines.join('\n')).not.toContain(CONFINEMENT);
      expect([outcome.exitCode, requests, head(dir)]).toEqual([exitCode, [], base]);
    },
  );

  it('[AG-07] the question lists the installed agents and the answer codex runs codex', async () => {
    const dir = await gitProject(lateFiles(1));
    const [questions, interaction] = asking('codex');
    const { calls, ports } = agentPrograms();
    const env = await pathWith(['claude', 'codex']);
    const outcome = await runAgent(dir, ['--fix'], { env, interaction }, ports);
    expect(questions).toHaveLength(1);
    for (const choice of ['claude', 'codex', 'none']) expect(questions[0]).toContain(choice);
    expect(calls.map((call) => call.command)).toEqual(['codex']);
    expect(outcome.exitCode).toBe(0);
  });

  it.each(['none', 'maybe', ''])('[AG-07] the answer "%s" runs step 1 only', async (answer) => {
    const dir = await gitProject(MIXED);
    const base = head(dir);
    const [questions, interaction] = asking(answer);
    const { harness, requests } = scriptedHarness();
    const hooks = await agentHooks(harness, { interaction });
    const outcome = await runAgent(dir, ['--fix', '--yes'], hooks);
    expect(questions).toHaveLength(1);
    expect([outcome.exitCode, requests, head(dir)]).toEqual([1, [], base]);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
  });

  it.each<[string, boolean, readonly string[]]>([
    ['without a terminal', false, ['claude', 'codex']],
    ['with no agent installed', true, []],
  ])('[AG-07] [regression] %s no question is asked', async (_title, interactive, installed) => {
    const dir = await gitProject(lateFiles(1));
    const [questions, interaction] = asking('claude', interactive);
    const { harness, requests } = scriptedHarness();
    const env = await pathWith(installed);
    const outcome = await runAgent(dir, ['--fix'], { harness, interaction, env });
    expect([outcome.exitCode, questions, requests]).toEqual([1, [], []]);
  });

  it.each<[string, string, boolean]>([
    ['a modified file', 'src/other.ts', false],
    ['an untracked file', 'src/new.ts', false],
    ['a staged file', 'src/other.ts', true],
  ])('[AG-08] %s stops the run before anything is written', async (_title, file, stage) => {
    let before = '';
    const { dir, base, requests, outcome, text } = await drive({
      files: { 'src/a.ts': DURATION_SOURCE, 'src/other.ts': OTHER_SOURCE },
      prepare: async (root) => {
        await writeTree(root, { [file]: USER_SOURCE });
        if (stage) git(root, 'add', file);
        before = status(root);
      },
    });
    expect(text).toContain('commit or stash');
    expect(text).toContain('rolls back with git');
    expect([outcome.exitCode, requests, head(dir), status(dir)]).toEqual([2, [], base, before]);
    await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
  });

  it('[AG-08] an untracked be-check.jsonl is refused with how to clear it', async () => {
    const { dir, requests, outcome, text } = await drive({
      files: { '.gitignore': 'node_modules/\n', ...lateFiles(1) },
      prepare: (root) => writeTree(root, { 'be-check.jsonl': '{}\n' }),
    });
    for (const part of ['be-check.jsonl', '.gitignore', 'remove']) expect(text).toContain(part);
    expect([outcome.exitCode, requests]).toEqual([2, []]);
    await expectBytes(dir, { 'be-check.jsonl': '{}\n' });
  });

  it('[AG-08] a dirty tree is fine when the answer chooses no agent', async () => {
    const dir = await gitProject(MIXED);
    await writeTree(dir, { 'src/new.ts': USER_SOURCE });
    const [questions, interaction] = asking('none');
    const hooks = await agentHooks(scriptedHarness().harness, { interaction });
    const outcome = await runAgent(dir, ['--fix', '--yes'], hooks);
    expect([outcome.exitCode, questions.length]).toEqual([1, 1]);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE, 'src/new.ts': USER_SOURCE });
  });

  it('[AG-09] when step 1 leaves nothing it is committed and the agent is not called', async () => {
    const files = { 'src/a.ts': DURATION_SOURCE };
    const { dir, base, requests, outcome, text } = await drive({ files });
    expect([outcome.exitCode, requests, status(dir)]).toEqual([0, [], '']);
    expect(git(dir, 'rev-parse', 'HEAD~1').trim()).toBe(base);
    expect(committedFiles(dir)).toEqual(['src/a.ts']);
    expect(text).not.toContain(CONFINEMENT);
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([1, 1, 0, 0]));
  });
});

describe('check --fix: the agent loop', () => {
  it('[AG-10] the step-1 commit holds only what step 1 wrote', async () => {
    const { dir, outcome } = await drive({
      files: { 'src/a.ts': DURATION_SOURCE },
      hooks: (root) => ({
        generators: [
          {
            id: 'user-stages',
            generate: async () => {
              await writeTree(root, { 'src/user.ts': USER_SOURCE });
              git(root, 'add', 'src/user.ts');
              return [];
            },
          },
        ],
      }),
    });
    expect([outcome.exitCode, status(dir)]).toEqual([0, 'A  src/user.ts\n']);
    expect(committedFiles(dir)).toEqual(['src/a.ts']);
  });

  it('[AG-10] a rolled-back batch leaves the step-1 commit in place', async () => {
    const { dir, outcome } = await drive({ files: MIXED, act: idle });
    expect(outcome.lines).toContain(noProgressLine(1));
    expect([subjects(dir).length, status(dir)]).toEqual([2, '']);
    expect(committedFiles(dir)).toEqual(['src/a.ts']);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
  });

  it('[AG-11] 25 findings take three batches with one commit each', async () => {
    const { dir, requests, outcome } = await drive({ files: lateFiles(25) });
    expect(requests.map((request) => request.batch.split('\n').at(-1))).toEqual(
      ['10 of 25 findings shown, 15', '10 of 15 findings shown, 5', '5 of 5 findings shown, 0'].map(
        (start) => `${start} left. Fix these, commit, run again.`,
      ),
    );
    expect(requests.map((request) => filesOfBatch(request.batch).length)).toEqual([10, 10, 5]);
    expect(requests.map((request) => request.round)).toEqual([1, 2, 3]);
    expect(requests.map((request) => isCheckout(request.repo))).toEqual([true, true, true]);
    expect(subjects(dir)).toEqual([
      'base',
      batchSubject(1, 25, 15),
      batchSubject(2, 15, 5),
      batchSubject(3, 5, 0),
    ]);
    expect([outcome.exitCode, status(dir)]).toEqual([0, '']);
    expectNoCheckout(dir, requests);
  });

  it.each<[string, (request: PolishRequest) => Promise<void>]>([
    ['changes nothing', idle],
    ['adds a finding', (request) => writeTree(request.repo, { 'src/extra.ts': LATE_SOURCE })],
  ])('[AG-12] a batch that %s never reaches the tree and stops the loop', async (_title, act) => {
    const { dir, base, requests, outcome } = await drive({ act });
    expect(outcome.lines).toContain(noProgressLine(1));
    expect([outcome.exitCode, requests.length, head(dir), status(dir)]).toEqual([1, 1, base, '']);
    expect(existsSync(join(dir, 'src/extra.ts'))).toBe(false);
    expectNoCheckout(dir, requests);
  });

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
      (repo) => writeTree(repo, { [TEST_FILE]: WEAKENED }),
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
      const { dir, base, requests, outcome, text } = await drive({
        files: FENCED,
        scope,
        act: async (request) => {
          await fixBatch(request);
          await tamper(request.repo);
        },
      });
      expect(text).toContain(reason);
      expect([outcome.exitCode, requests.length, head(dir), status(dir)]).toEqual([1, 1, base, '']);
      await expectBytes(dir, FENCED);
      expectNoCheckout(dir, requests);
    },
  );

  it('[AG-14] an agent that fails leaves the tree untouched', async () => {
    const { dir, base, requests, outcome, text } = await drive({
      act: async (request) => {
        await fixBatch(request);
        throw new Error('boom');
      },
    });
    expect(text).toContain('agent failed: boom');
    expect([outcome.exitCode, head(dir), status(dir)]).toEqual([1, base, '']);
    expectNoCheckout(dir, requests);
  });

  it('[AG-15] the last line gives the counts of both steps', async () => {
    const files = { 'src/a.ts': DURATION_SOURCE, ...lateFiles(2) };
    const { outcome } = await drive({ files });
    expect([outcome.exitCode, outcome.lines.at(-1)]).toEqual([0, dogfoodLine([3, 1, 2, 0])]);
  });

  it('[AG-15] a run that stops early counts what is left', async () => {
    const { requests, outcome } = await drive({
      files: lateFiles(2),
      act: async (request) => {
        if (request.round === 1) await writeTree(request.repo, { [lateName(1)]: FIXED_SOURCE });
      },
    });
    expect(outcome.lines).toContain(noProgressLine(2));
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([2, 0, 1, 1]));
    expect([outcome.exitCode, requests.length]).toEqual([1, 2]);
  });

  it.each<[string, boolean, string, number]>([
    ['in the checkout applies nothing', true, 'checkout boom', 1],
    ['of the live tree after publication keeps the commit', false, 'live boom', 2],
  ])('[AG-16] a check that throws %s and exits 7', async (_title, inCheckout, boom, commits) => {
    const { dir, requests, outcome, text } = await drive({
      hooks: (root, seen) => {
        const base = head(root);
        return {
          check: checkAfter((cwd) => {
            const due = inCheckout ? seen.length > 0 : head(root) !== base;
            if (isCheckout(cwd) === inCheckout && due) throw new Error(boom);
          }),
        };
      },
    });
    expect(text).toContain(`better-effect check: internal error: ${boom}`);
    expect([outcome.exitCode, subjects(dir).length, status(dir)]).toEqual([7, commits, '']);
    expectNoCheckout(dir, requests);
  });

  it('[AG-17] findings outside the scope only do not start the agent step', async () => {
    const { dir, base, requests, outcome, text } = await drive({
      files: { 'src/clean.ts': OTHER_SOURCE, ...lateFiles(1) },
      scope: ['src/clean.ts'],
    });
    expect([outcome.exitCode, requests, head(dir)]).toEqual([0, [], base]);
    expect(text).not.toContain(CONFINEMENT);
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([0, 0, 0, 0]));
  });

  it('[AG-18] without a git repository nothing is written and git is asked for', async () => {
    const dir = await makeProject(MIXED);
    const { harness, requests } = scriptedHarness();
    const outcome = await runAgent(dir, AGENT_ARGS, await agentHooks(harness));
    expect(outcome.lines.join('\n')).toContain('git is needed');
    expect([outcome.exitCode, requests]).toEqual([2, []]);
    await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
  });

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
  it.each<[string, Record<string, string>, readonly string[], string]>([
    [
      'a file outside the scope',
      { 'src/other.ts': USER_SOURCE },
      [lateName(1)],
      'outside the scope: src/other.ts',
    ],
    ['a weakened test', { [TEST_FILE]: WEAKENED }, [], `fence violated: ${TEST_FILE}`],
  ])('[AG-23] a harness that commits %s is still seen', async (_title, edit, scope, reason) => {
    const { dir, base, text } = await drive({
      files: FENCED,
      scope,
      act: async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, edit);
        commitInCheckout(request);
      },
    });
    expect(text).toContain(reason);
    expect([head(dir), status(dir)]).toEqual([base, '']);
  });

  it('[AG-23] a good edit that the harness committed is published as one commit', async () => {
    const { dir, base, outcome } = await drive({
      act: async (request) => {
        await fixBatch(request);
        commitInCheckout(request);
      },
    });
    expect([outcome.exitCode, subjects(dir)]).toEqual([0, ['base', batchSubject(1, 1, 0)]]);
    expect(git(dir, 'rev-parse', 'HEAD^@').trim()).toBe(base);
    await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
  });

  it('[AG-24] a batch that turns a file into a link out of the project is dropped', async () => {
    const outside = await makeProject({ 'out.ts': FIXED_SOURCE });
    const { dir, base, outcome, text } = await drive({
      act: async (request) => {
        await rm(join(request.repo, lateName(1)));
        await symlink(join(outside, 'out.ts'), join(request.repo, lateName(1)));
      },
    });
    expect(text).toContain('batch 1');
    expect([outcome.exitCode, head(dir), status(dir)]).toEqual([1, base, '']);
    await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
  });
});

describe('check --fix: a tree that changes under the loop', () => {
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
    expect([requests.length, status(dir)]).toEqual([1, '?? src/notes.ts\n']);
    expect(subjects(dir)).toEqual(['base', batchSubject(1, 11, 1)]);
    await expectBytes(dir, { 'src/notes.ts': USER_SOURCE });
  });

  it('[AG-27] a harness that writes into the live project loses its batch', async () => {
    const { dir, base, requests, outcome } = await drive({
      act: (_request, root) => writeTree(root, { 'be-sentinel.txt': 'sentinel\n' }),
    });
    expect(outcome.lines).toContain(duringLine(1));
    expect([outcome.exitCode, head(dir), staged(dir)]).toEqual([1, base, '']);
    expect(status(dir)).toBe('?? be-sentinel.txt\n');
    await expectBytes(dir, { 'be-sentinel.txt': 'sentinel\n', [lateName(1)]: LATE_SOURCE });
    expectNoCheckout(dir, requests);
  });

  it.each<[string, (request: PolishRequest) => Promise<void>]>([
    ['accepted', fixBatch],
    ['rejected', idle],
  ])(
    '[AG-27] a user edit while the harness runs drops a would-be %s batch',
    async (_title, act) => {
      const { dir, base, outcome } = await drive({
        act: async (request, root) => {
          await act(request);
          await writeTree(root, { 'src/user.ts': USER_SOURCE });
        },
      });
      expect(outcome.lines).toContain(duringLine(1));
      expect([head(dir), status(dir)]).toEqual([base, '?? src/user.ts\n']);
      await expectBytes(dir, { 'src/user.ts': USER_SOURCE, [lateName(1)]: LATE_SOURCE });
    },
  );

  it('[AG-27] an edit during the second batch keeps the first batch commit', async () => {
    const { dir, outcome } = await drive({
      files: lateFiles(11),
      act: async (request, root) => {
        await fixBatch(request);
        if (request.round === 2) await writeTree(root, { 'src/user.ts': USER_SOURCE });
      },
    });
    expect(outcome.lines).toContain(duringLine(2));
    expect(subjects(dir)).toEqual(['base', batchSubject(1, 11, 1)]);
    await expectBytes(dir, { 'src/user.ts': USER_SOURCE, [lateName(11)]: LATE_SOURCE });
  });

  async function changedWhileChecked(file: string, stage: boolean, act = fixBatch) {
    let seen: readonly string[] | undefined;
    const run = await drive({
      files: { ...lateFiles(1), 'src/other.ts': OTHER_SOURCE },
      act,
      hooks: (root, requests) => ({
        check: checkAfter(async (cwd) => {
          if (!isCheckout(cwd) || requests.length === 0 || seen !== undefined) return;
          await writeTree(root, { [file]: USER_SOURCE });
          if (stage) git(root, 'add', file);
          seen = [status(root), staged(root)];
        }),
      }),
    });
    expect([status(run.dir), staged(run.dir)]).toEqual(seen);
    expect(head(run.dir)).toBe(run.base);
    await expectBytes(run.dir, { [file]: USER_SOURCE });
    expectNoCheckout(run.dir, run.requests);
    return run.outcome;
  }

  it.each<[string, string, boolean]>([
    ['an edit to a file the batch changes', lateName(1), false],
    ['an unstaged edit to another file', 'src/other.ts', false],
    ['a staged edit to another file', 'src/other.ts', true],
    ['a new untracked file', 'src/new.ts', false],
  ])('[AG-29] %s made during the check drops an accepted batch', async (_title, file, stage) => {
    const outcome = await changedWhileChecked(file, stage);
    expect(outcome.lines).toContain(CHECKED_LINE);
    expect(outcome.exitCode).toBe(1);
  });

  it('[AG-29] an edit made during the check of a useless batch is left alone', async () => {
    const outcome = await changedWhileChecked(lateName(1), false, idle);
    expect(outcome.lines).toContain(noProgressLine(1));
  });
});

describe('check --fix: the agent and the output', () => {
  it('[AG-28] the output of the whole project comes before the counts of the scope', async () => {
    const { dir, outcome } = await drive({ files: lateFiles(2), scope: [lateName(1)] });
    const at = (part: string): number => outcome.lines.findIndex((line) => line.includes(part));
    const outside = at(`${lateName(2)}:1: `);
    const summary = at('files still use Effect; 1 findings');
    expect(at(CONFINEMENT)).toBeGreaterThanOrEqual(0);
    expect(outside).toBeGreaterThan(at(CONFINEMENT));
    expect(summary).toBeGreaterThan(outside);
    expect(outcome.lines.slice(summary + 1)).toEqual([dogfoodLine([1, 0, 1, 0])]);
    expect(outcome.exitCode).toBe(0);
    await expectBytes(dir, { [lateName(2)]: LATE_SOURCE });
  });

  it.each([
    ['claude', ['-p', '--permission-mode', 'acceptEdits']],
    ['codex', ['exec', '--sandbox', 'workspace-write']],
  ])('[AG-30] %s starts with its confinement flags in the checkout', async (agent, flags) => {
    const dir = await gitProject(lateFiles(1));
    const { calls, ports } = agentPrograms();
    const env = await pathWith(['claude', 'codex']);
    const outcome = await runAgent(dir, ['--fix', '--yes', `--agent=${agent}`], { env }, ports);
    const started = calls.map((call) => [call.command, ...call.args.slice(0, -1)]);
    expect(started).toEqual([[agent, ...flags]]);
    expect(calls[0]?.args.at(-1)).toContain(lateName(1));
    expect(calls.map((call) => isCheckout(call.cwd) && call.cwd !== dir)).toEqual([true]);
    expect(outcome.exitCode).toBe(0);
  });

  it.each([
    ['claude', 'claude-code', '--permission-mode acceptEdits'],
    ['codex', 'codex', '--sandbox workspace-write'],
  ] as const)('[AG-31] %s is announced once with its sandbox', async (agent, name, flags) => {
    const dir = await gitProject(lateFiles(11));
    const hooks = await agentHooks(scriptedHarness(fixBatch, name).harness);
    const outcome = await runAgent(dir, ['--fix', '--yes', `--agent=${agent}`], hooks);
    expect(outcome.lines.filter((line) => line.includes(CONFINEMENT))).toEqual([
      `check --fix: ${agent} ${CONFINEMENT} under its own sandbox (${flags}); better-effect commits only a verified change`,
    ]);
  });

  it('[AG-36] a folder below the root of its repository is refused', async () => {
    const root = await makeProject({
      '.gitignore': IGNORED_OUTPUT,
      'pkg/tsconfig.json': FIXTURE_TSCONFIG,
      'pkg/src/a.ts': DURATION_SOURCE,
    });
    commitAll(root);
    const base = head(root);
    const { harness, requests } = scriptedHarness();
    const outcome = await runAgent(join(root, 'pkg'), AGENT_ARGS, await agentHooks(harness));
    expect(outcome.lines.join('\n')).toMatch(
      /check --fix: the agent step runs from the root of the git repository, not from pkg\/?; run it there and name the files/,
    );
    expect([outcome.exitCode, requests, head(root), status(root)]).toEqual([2, [], base, '']);
    await expectBytes(root, { 'pkg/src/a.ts': DURATION_SOURCE });
    expectNoCheckout(root);
  });
});
