import { execFileSync } from 'node:child_process';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { parseCheckArgs, runCheckCommand } from '../src/check.ts';
import type { CheckAgentHooks } from '../src/check/fix-agent.ts';
import type { CheckInteraction } from '../src/check/fix.ts';
import type { PolishHarness } from '../src/polish.ts';
import type { Fs, Ports } from '../src/ports.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const LATE_SOURCE = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";
const DURATION_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');
const NAPPED_SOURCE = DURATION_SOURCE.replace("'5 seconds'", '5_000');
const REPOSITORY_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

function git(dir: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
}

async function gitProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({
    'package.json': REPOSITORY_PACKAGE,
    '.gitignore': 'be-check.jsonl\n',
    ...files,
  });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '--', '.');
  git(
    dir,
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-q',
    '-m',
    'base',
  );
  return dir;
}

async function pathWith(programs: readonly string[]): Promise<Record<string, string>> {
  return { PATH: await makeProject(Object.fromEntries(programs.map((program) => [program, '']))) };
}

function scriptedHarness() {
  const fix = rs.fn(async () => Promise.resolve());
  const harness: PolishHarness = {
    name: 'claude-code',
    promptFile: 'built-in:unused',
    promptHash: 'unused',
    version: async () => Promise.resolve('1.0.0'),
    fix,
  };
  return { harness, fix };
}

async function runAgent(
  dir: string,
  args: readonly string[],
  hooks: CheckAgentHooks,
  ports = realPorts,
) {
  return valueOfOp(runCheckCommand(args, await projectInfo(dir), ports, hooks));
}

const withoutMember = (member: 'realpath' | 'link'): Ports => ({
  ...realPorts,
  fs: { ...realPorts.fs, [member]: undefined },
});

const head = (dir: string): string => git(dir, 'rev-parse', 'HEAD').trim();

async function expectBytes(dir: string, expected: Readonly<Record<string, string>>): Promise<void> {
  for (const [file, text] of Object.entries(expected)) {
    expect(await readFileText(dir, file), file).toBe(text);
  }
}

const NEEDS_FIX = 'needs --fix';
const NO_REALPATH = 'cannot confirm that paths stay inside the project';
const NO_LINK = "cannot get the project's dependencies";

afterAll(cleanupProjects);

function problemOf(args: readonly string[]): string {
  const parsed = parseCheckArgs(args);
  expect(parsed).toMatchObject({ kind: 'failure' });
  return 'error' in parsed && typeof parsed.error === 'string'
    ? (parsed.error.split('Usage:')[0] ?? '')
    : '';
}

async function expectNoCheckRan(args: readonly string[]): Promise<void> {
  const dir = await makeProject({ 'src/f01.ts': LATE_SOURCE });
  const calls: string[] = [];
  const refuse = (call: string) => async (): Promise<never> => {
    calls.push(call);
    return Promise.reject(new Error(`a check ran: ${call}`));
  };
  const fs: Fs = {
    readText: refuse('readText'),
    writeText: refuse('writeText'),
    exists: refuse('exists'),
    list: refuse('list'),
    rename: refuse('rename'),
    remove: refuse('remove'),
  };
  const outcome = await runAgent(dir, args, {}, { ...realPorts, fs });
  expect(outcome.exitCode).toBe(2);
  expect(calls).toStrictEqual([]);
}

function answering(answer: string): CheckInteraction {
  return { interactive: true, ask: async () => Promise.resolve(answer) };
}

describe('check --fix --agent arguments', { timeout: PIPELINE_TEST_TIMEOUT_MS }, () => {
  for (const [args, fixAgent] of [
    [['--fix', '--agent=claude'], 'claude-code'],
    [['--fix', '--agent=codex'], 'codex'],
    [['--fix', '--yes', '--agent=claude'], 'claude-code'],
    [['--agent=codex', '--fix', '--yes'], 'codex'],
  ] as const) {
    it(`[AG-01] the arguments ${JSON.stringify(args)} choose the agent`, () => {
      expect(parseCheckArgs(args)).toMatchObject({ kind: 'ok', value: { fix: true, fixAgent } });
    });
  }

  it('[AG-01] without --agent the options name no agent', () => {
    expect(parseCheckArgs(['--fix'])).toStrictEqual({
      kind: 'ok',
      value: { strict: false, json: false, fix: true },
    });
  });

  for (const args of [['--agent=claude'], ['--agent=codex', '--yes']]) {
    it(`[AG-02] --agent without --fix (${JSON.stringify(args)}) names --fix and runs nothing`, async () => {
      expect(problemOf(args)).toContain(NEEDS_FIX);
      await expectNoCheckRan(args);
    });
  }

  for (const argument of ['--agent=gemini', '--agent=', '--agent=Claude']) {
    it(`[AG-02] an unknown agent (${argument}) lists claude and codex and runs nothing`, async () => {
      const problem = problemOf(['--fix', argument]);
      expect(problem).toContain('claude');
      expect(problem).toContain('codex');
      expect(problem).not.toContain('Unknown option');
      await expectNoCheckRan(['--fix', argument]);
    });
  }

  it('[AG-02] an agent given twice is a usage error', async () => {
    const args = ['--fix', '--agent=claude', '--agent=codex'];
    expect(problemOf(args)).toContain('given twice');
    await expectNoCheckRan(args);
  });

  it('[AG-02] a bare --agent still names --format=agent', async () => {
    expect(problemOf(['--agent'])).toContain('--agent is now --format=agent');
    await expectNoCheckRan(['--agent']);
  });

  it('[AG-03] file arguments are kept in the given order', () => {
    expect(parseCheckArgs(['--fix', 'src/b.ts', 'src/a.ts'])).toMatchObject({
      kind: 'ok',
      value: { fix: true, files: ['src/b.ts', 'src/a.ts'] },
    });
  });

  it('[AG-03] a file argument without --fix names --fix and runs nothing', async () => {
    expect(problemOf(['src/a.ts'])).toContain(NEEDS_FIX);
    await expectNoCheckRan(['src/a.ts']);
  });

  it('[AG-03] --fix still conflicts with --format=json', () => {
    expect(problemOf(['--fix', '--format=json'])).toContain(
      '--fix cannot be combined with --format=json',
    );
  });

  for (const path of ['src/missing.ts', '../elsewhere', '/usr']) {
    it(`[AG-04] the file argument ${path} is refused before anything is written`, async () => {
      const dir = await makeProject({ 'src/a.ts': DURATION_SOURCE });
      const outcome = await runAgent(dir, ['--fix', '--yes', 'src/a.ts', path], {});
      const text = outcome.lines.join('\n');
      expect([outcome.exitCode, text.includes(path)]).toStrictEqual([2, true]);
      expect(text).not.toContain('Unknown option');
      await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
    });
  }

  for (const [title, argument, link, targetFile] of [
    ['a link to a file outside', 'src/link.ts', 'src/link.ts', 'out.ts'],
    ['a file below a linked folder', 'src/linked/out.ts', 'src/linked', ''],
  ] as const) {
    it(`[AG-24] ${title} is refused and its target stays`, async () => {
      const outside = await makeProject({ 'out.ts': DURATION_SOURCE });
      const dir = await makeProject({ 'src/a.ts': DURATION_SOURCE });
      await symlink(join(outside, targetFile), join(dir, link));
      const outcome = await runAgent(dir, ['--fix', '--yes', argument], {});
      const text = outcome.lines.join('\n');
      expect([outcome.exitCode, text.includes(argument)]).toStrictEqual([2, true]);
      expect(text).not.toContain('Unknown option');
      await expectBytes(outside, { 'out.ts': DURATION_SOURCE });
      await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
    });
  }

  it('[AG-26] a scoped run on a port without realpath is refused before any write', async () => {
    const dir = await makeProject({ 'src/a.ts': DURATION_SOURCE });
    const args = ['--fix', '--yes', 'src/a.ts'];
    const outcome = await runAgent(dir, args, {}, withoutMember('realpath'));
    expect(outcome.lines.join('\n')).toContain(NO_REALPATH);
    expect(outcome.exitCode).toBe(2);
    await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
  });

  const byFlag = ['--fix', '--yes', '--agent=claude'];

  const stopCases: readonly (readonly [string, readonly string[], 'realpath' | 'link', string])[] =
    [
      ['--agent and no realpath', byFlag, 'realpath', NO_REALPATH],
      ['--agent and no link', byFlag, 'link', NO_LINK],
      ['an answered question and no link', ['--fix', '--yes'], 'link', NO_LINK],
    ];

  for (const [title, args, member, line] of stopCases) {
    it(`[AG-26] ${title} stops before step 1 writes`, async () => {
      const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, 'src/f01.ts': LATE_SOURCE });
      const base = head(dir);
      const { harness, fix } = scriptedHarness();
      const hooks = { harness, env: await pathWith(['claude']), interaction: answering('claude') };
      const outcome = await runAgent(dir, args, hooks, withoutMember(member));
      expect(outcome.lines.join('\n')).toContain(line);
      expect([outcome.exitCode, head(dir)]).toStrictEqual([2, base]);
      expect(fix).not.toHaveBeenCalled();
      await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
      expect(git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
    });
  }

  it('[AG-26] [regression] without an agent step 1 runs on a port without link', async () => {
    const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE });
    const outcome = await runAgent(dir, ['--fix', '--yes'], {}, withoutMember('link'));
    expect([outcome.exitCode, git(dir, 'log', '--format=%s').trim()]).toStrictEqual([0, 'base']);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
  });

  it('[AG-19] [regression] --fix without --agent or a terminal runs step 1 only', async () => {
    const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, 'src/f01.ts': LATE_SOURCE });
    const base = head(dir);
    const { harness, fix } = scriptedHarness();
    const env = await pathWith(['claude', 'codex']);
    const outcome = await runAgent(dir, ['--fix', '--yes'], { harness, env });
    expect(outcome.lines.join('\n')).not.toContain('DOGFOOD');
    expect([outcome.exitCode, head(dir)]).toStrictEqual([1, base]);
    expect(fix).not.toHaveBeenCalled();
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
  });

  it('[AG-21] [regression] --format=agent still prints a batch for an outside loop', async () => {
    const dir = await makeProject({ 'src/f01.ts': LATE_SOURCE, 'src/f02.ts': LATE_SOURCE });
    const outcome = await runAgent(dir, ['--format=agent'], {});
    expect(outcome.exitCode).toBe(1);
    expect(outcome.lines.at(-1)).toBe(
      'This batch holds the last 2 findings; fix them, commit, then run `better-effect check --format=agent` again to confirm that none remain.',
    );
  });
});
