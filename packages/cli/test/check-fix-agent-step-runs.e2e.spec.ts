import { afterAll, describe, expect, it } from '@rstest/core';
import type { CheckInteraction } from '../src/check/fix.ts';
import { cleanupProjects, writeTree } from './support/project.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  DURATION_SOURCE,
  NAPPED_SOURCE,
  USER_SOURCE,
  lateFiles,
  git,
  gitProject,
  head,
  status,
  committedFiles,
  pathWith,
  scriptedHarness,
  agentHooks,
  runAgent,
  agentPrograms,
  expectBytes,
  CONFINEMENT,
  dogfoodLine,
  STRICT_ONLY,
  drive,
  OTHER_SOURCE,
  MIXED,
} from './support/fix-agent-fixtures.ts';

function asking(answer: string, interactive = true): [string[], CheckInteraction] {
  const questions: string[] = [];
  const ask = async (question: string): Promise<string> => {
    questions.push(question);
    return Promise.resolve(answer);
  };
  return [questions, { interactive, ask }];
}

afterAll(cleanupProjects);

describe('check --fix: when the agent step runs', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  const ag06Cases: readonly [string, readonly string[], Record<string, string>, number][] = [
    ['claude', [], MIXED, 1],
    ['codex', ['claude'], lateFiles(1), 1],
    ['claude', ['codex'], { 'src/a.ts': DURATION_SOURCE }, 0],
  ];

  for (const [agent, installed, files, exitCode] of ag06Cases) {
    it(`[AG-06] ${agent} that is not installed leaves step 1 only (installed ${JSON.stringify(installed)})`, async () => {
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
      expect([outcome.exitCode, requests, head(dir)]).toStrictEqual([exitCode, [], base]);
    });
  }

  it('[AG-07] the question lists the installed agents and the answer codex runs codex', async () => {
    const dir = await gitProject(lateFiles(1));
    const [questions, interaction] = asking('codex');
    const { calls, ports } = agentPrograms();
    const env = await pathWith(['claude', 'codex']);
    const outcome = await runAgent(dir, ['--fix'], { env, interaction }, ports);
    expect(questions).toHaveLength(1);
    for (const choice of ['claude', 'codex', 'none']) expect(questions[0]).toContain(choice);
    expect(calls.map((call) => call.command)).toStrictEqual(['codex']);
    expect(outcome.exitCode).toBe(0);
  });

  for (const answer of ['none', 'maybe', '']) {
    it(`[AG-07] the answer "${answer}" runs step 1 only`, async () => {
      const dir = await gitProject(MIXED);
      const base = head(dir);
      const [questions, interaction] = asking(answer);
      const { harness, requests } = scriptedHarness();
      const hooks = await agentHooks(harness, { interaction });
      const outcome = await runAgent(dir, ['--fix', '--yes'], hooks);
      expect(questions).toHaveLength(1);
      expect([outcome.exitCode, requests, head(dir)]).toStrictEqual([1, [], base]);
      await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
    });
  }

  const ag07Cases: readonly [string, boolean, readonly string[]][] = [
    ['without a terminal', false, ['claude', 'codex']],
    ['with no agent installed', true, []],
  ];

  for (const [title, interactive, installed] of ag07Cases) {
    it(`[AG-07] [regression] ${title} no question is asked`, async () => {
      const dir = await gitProject(lateFiles(1));
      const [questions, interaction] = asking('claude', interactive);
      const { harness, requests } = scriptedHarness();
      const env = await pathWith(installed);
      const outcome = await runAgent(dir, ['--fix'], { harness, interaction, env });
      expect([outcome.exitCode, questions, requests]).toStrictEqual([1, [], []]);
    });
  }

  const ag08Cases: readonly [string, string, boolean][] = [
    ['a modified file', 'src/other.ts', false],
    ['an untracked file', 'src/new.ts', false],
    ['a staged file', 'src/other.ts', true],
  ];

  for (const [title, file, stage] of ag08Cases) {
    it(`[AG-08] ${title} stops the run before anything is written`, async () => {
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
      expect([outcome.exitCode, requests, head(dir), status(dir)]).toStrictEqual([
        2,
        [],
        base,
        before,
      ]);
      await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
    });
  }

  it('[AG-08] an untracked be-check.jsonl is refused with how to clear it', async () => {
    const { dir, requests, outcome, text } = await drive({
      files: { '.gitignore': 'node_modules/\n', ...lateFiles(1) },
      prepare: async (root) => writeTree(root, { 'be-check.jsonl': '{}\n' }),
    });
    for (const part of ['be-check.jsonl', '.gitignore', 'remove']) expect(text).toContain(part);
    expect([outcome.exitCode, requests]).toStrictEqual([2, []]);
    await expectBytes(dir, { 'be-check.jsonl': '{}\n' });
  });

  it('[AG-08] a dirty tree is fine when the answer chooses no agent', async () => {
    const dir = await gitProject(MIXED);
    await writeTree(dir, { 'src/new.ts': USER_SOURCE });
    const [questions, interaction] = asking('none');
    const hooks = await agentHooks(scriptedHarness().harness, { interaction });
    const outcome = await runAgent(dir, ['--fix', '--yes'], hooks);
    expect([outcome.exitCode, questions.length]).toStrictEqual([1, 1]);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE, 'src/new.ts': USER_SOURCE });
  });

  it('[AG-09] when step 1 leaves nothing it is committed and the agent is not called', async () => {
    const files = { 'src/a.ts': DURATION_SOURCE };
    const { dir, base, requests, outcome, text } = await drive({ files });
    expect([outcome.exitCode, requests, status(dir)]).toStrictEqual([0, [], '']);
    expect(git(dir, 'rev-parse', 'HEAD~1').trim()).toBe(base);
    expect(committedFiles(dir)).toStrictEqual(['src/a.ts']);
    expect(text).not.toContain(CONFINEMENT);
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([1, 1, 0, 0], STRICT_ONLY));
  });
});
