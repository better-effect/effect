import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { parseCheckArgs } from '../src/check.ts';
import type { CheckInteraction } from '../src/check/fix.ts';
import type { Fs } from '../src/ports.ts';
import {
  DURATION_SOURCE,
  NAPPED_SOURCE,
  expectBytes,
  expectNoCheckout,
  git,
  gitProject,
  head,
  lateFiles,
  pathWith,
  runAgent,
  scriptedHarness,
  withoutMember,
} from './support/agent-project.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  realPorts,
} from './support/project.ts';

const NEEDS_FIX = 'needs --fix';
const NO_REALPATH = 'cannot confirm that paths stay inside the project';
const NO_LINK = "cannot get the project's dependencies";

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

function problemOf(args: readonly string[]): string {
  const parsed = parseCheckArgs(args);
  expect(parsed.ok).toBe(false);
  return parsed.ok ? '' : (parsed.message.split('Usage:')[0] ?? '');
}

async function expectNoCheckRan(args: readonly string[]): Promise<void> {
  const dir = await makeProject(lateFiles(1));
  const calls: string[] = [];
  const refuse = (call: string) => (): Promise<never> => {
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
  expect(calls).toEqual([]);
}

function answering(answer: string): CheckInteraction {
  return { interactive: true, ask: () => Promise.resolve(answer) };
}

describe('check --fix --agent arguments', () => {
  it.each([
    [['--fix', '--agent=claude'], 'claude-code'],
    [['--fix', '--agent=codex'], 'codex'],
    [['--fix', '--yes', '--agent=claude'], 'claude-code'],
    [['--agent=codex', '--fix', '--yes'], 'codex'],
  ])('[AG-01] the arguments %j choose the agent', (args, fixAgent) => {
    expect(parseCheckArgs(args)).toMatchObject({ ok: true, options: { fix: true, fixAgent } });
  });

  it('[AG-01] [regression] without --agent the options name no agent', () => {
    expect(parseCheckArgs(['--fix'])).toEqual({
      ok: true,
      options: { strict: false, json: false, fix: true },
    });
  });

  it.each([[['--agent=claude']], [['--agent=codex', '--yes']]])(
    '[AG-02] --agent without --fix (%j) names --fix and runs nothing',
    async (args) => {
      expect(problemOf(args)).toContain(NEEDS_FIX);
      await expectNoCheckRan(args);
    },
  );

  it.each(['--agent=gemini', '--agent=', '--agent=Claude'])(
    '[AG-02] an unknown agent (%s) lists claude and codex and runs nothing',
    async (argument) => {
      const problem = problemOf(['--fix', argument]);
      expect(problem).toContain('claude');
      expect(problem).toContain('codex');
      expect(problem).not.toContain('Unknown option');
      await expectNoCheckRan(['--fix', argument]);
    },
  );

  it('[AG-02] an agent given twice is a usage error', async () => {
    const args = ['--fix', '--agent=claude', '--agent=codex'];
    expect(problemOf(args)).toContain('given twice');
    await expectNoCheckRan(args);
  });

  it('[AG-02] [regression] a bare --agent still names --format=agent', async () => {
    expect(problemOf(['--agent'])).toContain('--agent is now --format=agent');
    await expectNoCheckRan(['--agent']);
  });

  it('[AG-03] file arguments are kept in the given order', () => {
    expect(parseCheckArgs(['--fix', 'src/b.ts', 'src/a.ts'])).toMatchObject({
      ok: true,
      options: { fix: true, files: ['src/b.ts', 'src/a.ts'] },
    });
  });

  it('[AG-03] a file argument without --fix names --fix and runs nothing', async () => {
    expect(problemOf(['src/a.ts'])).toContain(NEEDS_FIX);
    await expectNoCheckRan(['src/a.ts']);
  });

  it('[AG-03] [regression] --fix still conflicts with --format=json', () => {
    expect(problemOf(['--fix', '--format=json'])).toContain(
      '--fix cannot be combined with --format=json',
    );
  });

  it.each(['src/missing.ts', '../elsewhere', '/usr'])(
    '[AG-04] the file argument %s is refused before anything is written',
    async (path) => {
      const dir = await makeProject({ 'src/a.ts': DURATION_SOURCE });
      const outcome = await runAgent(dir, ['--fix', '--yes', 'src/a.ts', path], {});
      const text = outcome.lines.join('\n');
      expect([outcome.exitCode, text.includes(path)]).toEqual([2, true]);
      expect(text).not.toContain('Unknown option');
      await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
    },
  );

  it.each([
    ['a link to a file outside', 'src/link.ts', 'src/link.ts', 'out.ts'],
    ['a file below a linked folder', 'src/linked/out.ts', 'src/linked', ''],
  ])('[AG-24] %s is refused and its target stays', async (_title, argument, link, targetFile) => {
    const outside = await makeProject({ 'out.ts': DURATION_SOURCE });
    const dir = await makeProject({ 'src/a.ts': DURATION_SOURCE });
    await symlink(join(outside, targetFile), join(dir, link));
    const outcome = await runAgent(dir, ['--fix', '--yes', argument], {});
    const text = outcome.lines.join('\n');
    expect([outcome.exitCode, text.includes(argument)]).toEqual([2, true]);
    expect(text).not.toContain('Unknown option');
    await expectBytes(outside, { 'out.ts': DURATION_SOURCE });
    await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
  });

  it('[AG-26] a scoped run on a port without realpath is refused before any write', async () => {
    const dir = await makeProject({ 'src/a.ts': DURATION_SOURCE });
    const args = ['--fix', '--yes', 'src/a.ts'];
    const outcome = await runAgent(dir, args, {}, withoutMember('realpath'));
    expect(outcome.lines.join('\n')).toContain(NO_REALPATH);
    expect(outcome.exitCode).toBe(2);
    await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
  });

  const byFlag = ['--fix', '--yes', '--agent=claude'];

  it.each<[string, readonly string[], 'realpath' | 'link', string]>([
    ['--agent and no realpath', byFlag, 'realpath', NO_REALPATH],
    ['--agent and no link', byFlag, 'link', NO_LINK],
    ['an answered question and no link', ['--fix', '--yes'], 'link', NO_LINK],
  ])('[AG-26] %s stops before step 1 writes', async (_title, args, member, line) => {
    const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) });
    const base = head(dir);
    const { harness, requests } = scriptedHarness();
    const hooks = { harness, env: await pathWith(['claude']), interaction: answering('claude') };
    const outcome = await runAgent(dir, args, hooks, withoutMember(member));
    expect(outcome.lines.join('\n')).toContain(line);
    expect([outcome.exitCode, head(dir), requests]).toEqual([2, base, []]);
    await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
    expectNoCheckout(dir);
  });

  it('[AG-26] [regression] without an agent step 1 runs on a port without link', async () => {
    const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE });
    const outcome = await runAgent(dir, ['--fix', '--yes'], {}, withoutMember('link'));
    expect([outcome.exitCode, git(dir, 'log', '--format=%s').trim()]).toEqual([0, 'base']);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
  });

  it('[AG-19] [regression] --fix without --agent or a terminal runs step 1 only', async () => {
    const dir = await gitProject({ 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) });
    const base = head(dir);
    const { harness, requests } = scriptedHarness();
    const env = await pathWith(['claude', 'codex']);
    const outcome = await runAgent(dir, ['--fix', '--yes'], { harness, env });
    expect(outcome.lines.join('\n')).not.toContain('DOGFOOD');
    expect([outcome.exitCode, head(dir), requests]).toEqual([1, base, []]);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
  });

  it('[AG-21] [regression] --format=agent still prints a batch for an outside loop', async () => {
    const dir = await makeProject(lateFiles(2));
    const outcome = await runAgent(dir, ['--format=agent'], {});
    expect(outcome.exitCode).toBe(1);
    expect(outcome.lines.at(-1)).toBe(
      'This batch holds the last 2 findings; fix them, commit, then run `better-effect check --format=agent` again to confirm that none remain.',
    );
  });
});
