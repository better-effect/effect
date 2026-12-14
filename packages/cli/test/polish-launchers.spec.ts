import assert from 'node:assert/strict';
import { chmod, mkdir } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeIo } from '../src/airlocks/node.ts';
import {
  HARNESS_ORDER,
  HARNESS_PROGRAM,
  detectHarness,
  launcherFor,
  resolveHarness,
} from '../src/polish/launchers.ts';
import type { HarnessName } from '../src/polish.ts';
import type { ExecCall } from './support/fake-ports.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { cleanupProjects, makeProject } from './support/project.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const RUNS_AS_ROOT = process.getuid?.() === 0;
const modeIt = it.skipIf(RUNS_AS_ROOT);
const REPO = '/work/repo';
const NAMES: readonly HarnessName[] = ['claude-code', 'codex', 'cursor', 'gemini'];
const PROGRAM: Readonly<Record<HarnessName, string>> = {
  'claude-code': 'claude',
  codex: 'codex',
  cursor: 'cursor-agent',
  gemini: 'gemini',
};
const BIN_A = '/usr/local/bin';
const BIN_B = '/opt/tools/bin';
const PATH = `${BIN_A}${delimiter}${BIN_B}`;

function installed(programs: readonly string[], folder: string = BIN_A): Record<string, string> {
  return Object.fromEntries(programs.map((program) => [`${folder}/${program}`, '']));
}

function world(exec?: (call: ExecCall) => { code: number; stdout: string; stderr: string }) {
  return fakeWorld(exec === undefined ? {} : { exec });
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const error = await rejectionOf(promise);
  assert(error instanceof Error, 'expected a rejection');
  return error;
}

async function expectUnreadableFolderSkipped(): Promise<void> {
  const dir = await makeProject({ 'good/claude': '' });
  const locked = join(dir, 'locked');
  await mkdir(locked);
  await chmod(locked, 0o000);
  try {
    const io = nodeIo(dir);
    expect(
      await promiseOfOp(detectHarness(io, { PATH: `${locked}${delimiter}${join(dir, 'good')}` })),
    ).toBe('claude-code');
    expect(await promiseOfOp(detectHarness(io, { PATH: locked }))).toBeUndefined();
  } finally {
    await chmod(locked, 0o700);
  }
}

afterAll(cleanupProjects);

describe('polish launchers', () => {
  it('[@DL-31] claude-code runs headless with the prompt and may edit files', async () => {
    const w = world();
    await launcherFor('claude-code', w.ports).fix({ batch: 'B', repo: REPO, round: 1 });
    expect(w.execCalls).toHaveLength(1);
    const call = w.execCalls[0];
    expect(call?.command).toBe('claude');
    expect(call?.cwd).toBe(REPO);
    expect(call?.args).toContain('-p');
    const mode = call?.args.indexOf('--permission-mode') ?? -1;
    expect(mode).toBeGreaterThanOrEqual(0);
    expect(call?.args[mode + 1]).toBe('acceptEdits');
    expect(call?.args.filter((arg) => arg.includes('B'))).toHaveLength(1);
  });

  it('[@DL-31] codex runs its non-interactive command', async () => {
    const w = world();
    await launcherFor('codex', w.ports).fix({ batch: 'B', repo: REPO, round: 1 });
    expect(w.execCalls).toHaveLength(1);
    const call = w.execCalls[0];
    expect(call?.command).toBe('codex');
    expect(call?.cwd).toBe(REPO);
    expect(call?.args[0]).toBe('exec');
    expect(call?.args.at(-1)).toContain('B');
  });

  it('[@DL-31] cursor runs the cursor-agent program headless', async () => {
    const w = world();
    await launcherFor('cursor', w.ports).fix({ batch: 'B', repo: REPO, round: 1 });
    expect(w.execCalls).toHaveLength(1);
    const call = w.execCalls[0];
    expect(call?.command).toBe('cursor-agent');
    expect(call?.cwd).toBe(REPO);
    expect(call?.args).toContain('-p');
    expect(call?.args).toContain('--force');
    expect(call?.args.at(-1)).toContain('B');
  });

  it('[@DL-31] gemini runs headless with edits approved', async () => {
    const w = world();
    await launcherFor('gemini', w.ports).fix({ batch: 'B', repo: REPO, round: 1 });
    expect(w.execCalls).toHaveLength(1);
    const call = w.execCalls[0];
    expect(call?.command).toBe('gemini');
    expect(call?.cwd).toBe(REPO);
    expect(call?.args).toContain('-p');
    const mode = call?.args.indexOf('--approval-mode') ?? -1;
    expect(mode).toBeGreaterThanOrEqual(0);
    expect(call?.args[mode + 1]).toBe('auto_edit');
    expect(call?.args.filter((arg) => arg.includes('B'))).toHaveLength(1);
  });

  it('[@DL-31] the prompt carries the batch, the round and the fences', async () => {
    for (const name of NAMES) {
      const w = world();
      await launcherFor(name, w.ports).fix({
        batch: 'src/a.ts:1 some finding',
        repo: REPO,
        round: 3,
      });
      const prompt = (w.execCalls[0]?.args ?? []).join('\n');
      expect(prompt).toContain('src/a.ts:1 some finding');
      expect(prompt).toContain('3');
      expect(prompt).toMatch(/test/i);
      expect(prompt).toMatch(/weaken|skip|delete/i);
      expect(prompt).toContain('be-migration');
    }
  });

  it('[@DL-31] each launcher reports its name and a stable prompt identity', () => {
    const w = world();
    const launchers = NAMES.map((name) => launcherFor(name, w.ports));
    expect(launchers.map((launcher) => launcher.name)).toEqual([...NAMES]);
    expect(new Set(launchers.map((launcher) => launcher.promptFile)).size).toBe(1);
    for (const launcher of launchers) expect(launcher.promptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(launcherFor('codex', w.ports).promptHash).toBe(launcherFor('codex', w.ports).promptHash);
    expect(launchers[0]?.promptFile.length).toBeGreaterThan(0);
  });

  it('[@DL-31] the version is the trimmed output of the version flag', async () => {
    const w = world(() => ({ code: 0, stdout: '0.9.1\n', stderr: '' }));
    await expect(launcherFor('gemini', w.ports).version()).resolves.toBe('0.9.1');
    expect(w.execCalls).toHaveLength(1);
    expect(w.execCalls[0]?.command).toBe('gemini');
    expect(w.execCalls[0]?.args).toEqual(['--version']);
  });

  it('[@DL-31 @DL-49] a non-zero exit makes the round fail with the error text', async () => {
    const w = world(() => ({ code: 2, stdout: '', stderr: 'no credit' }));
    const error = await rejection(
      launcherFor('codex', w.ports).fix({ batch: 'B', repo: REPO, round: 1 }),
    );
    expect(error.message).toContain('codex');
    expect(error.message).toContain('2');
    expect(error.message).toContain('no credit');
  });

  it('[@DL-31] a missing program makes the round fail instead of crashing the loop', async () => {
    const base = world();
    const ports = {
      ...base.ports,
      exec: { run: async () => Promise.reject(new Error('spawn claude ENOENT')) },
    };
    const error = await rejection(
      launcherFor('claude-code', ports).fix({ batch: 'B', repo: REPO, round: 1 }),
    );
    expect(error).toBeInstanceOf(Error);
  });

  it('[@DL-31] a failing version command rejects the version', async () => {
    const w = world(() => ({ code: 1, stdout: '', stderr: 'boom' }));
    const error = await rejection(launcherFor('cursor', w.ports).version());
    expect(error).toBeInstanceOf(Error);
  });

  it('[@DL-31] auto detection picks the only program that is installed', async () => {
    const w = fakeWorld({ files: installed(['gemini'], BIN_B) });
    await expect(promiseOfOp(detectHarness(w.ports, { PATH }))).resolves.toBe('gemini');
  });

  it('[@DL-31] auto detection follows a fixed order', async () => {
    expect(HARNESS_ORDER).toEqual([...NAMES]);
    expect(HARNESS_PROGRAM).toEqual(PROGRAM);
    const programs = ['claude', 'codex', 'cursor-agent', 'gemini'];
    for (const [index, expected] of NAMES.entries()) {
      const w = fakeWorld({ files: installed(programs.slice(index)) });
      await expect(promiseOfOp(detectHarness(w.ports, { PATH }))).resolves.toBe(expected);
    }
  });

  it('[@DL-31] detection finds nothing', async () => {
    const empty = fakeWorld({ files: installed(['unrelated']) });
    await expect(promiseOfOp(detectHarness(empty.ports, { PATH }))).resolves.toBeUndefined();
    await expect(promiseOfOp(detectHarness(empty.ports, { PATH: '' }))).resolves.toBeUndefined();
    await expect(promiseOfOp(detectHarness(empty.ports, {}))).resolves.toBeUndefined();
  });

  it('[@DL-31] detection never starts a process', async () => {
    const w = fakeWorld({ files: installed(['claude', 'codex', 'cursor-agent', 'gemini']) });
    await promiseOfOp(detectHarness(w.ports, { PATH }));
    expect(w.execCalls).toHaveLength(0);
  });

  it('[@DL-31] choice "auto" gives the detected launcher', async () => {
    const w = fakeWorld({ files: installed(['codex']) });
    const choice = await promiseOfOp(resolveHarness('auto', w.ports, { PATH }));
    expect(choice.harness?.name).toBe('codex');
    expect(choice.report).toBeUndefined();
  });

  it('[@DL-31] choice "auto" with nothing installed falls back to off with a report line', async () => {
    const w = fakeWorld();
    const choice = await promiseOfOp(resolveHarness('auto', w.ports, { PATH }));
    expect(choice.harness).toBeUndefined();
    expect(choice.report).toMatch(/no AI harness/i);
    expect(choice.report).toMatch(/off/);
  });

  it('[@DL-31] an explicit harness that is installed gives its launcher', async () => {
    const w = fakeWorld({ files: installed(['cursor-agent', 'codex']) });
    const choice = await promiseOfOp(resolveHarness('codex', w.ports, { PATH }));
    expect(choice.harness?.name).toBe('codex');
  });

  it('[@DL-31] an explicit harness that is not installed falls back to off with a report line', async () => {
    const w = fakeWorld({ files: installed(['claude']) });
    const choice = await promiseOfOp(resolveHarness('gemini', w.ports, { PATH }));
    expect(choice.harness).toBeUndefined();
    expect(choice.report).toContain('gemini');
    expect(choice.report).toMatch(/off/);
  });

  it('[@DL-31] choice "off" does nothing', async () => {
    let looked = 0;
    const base = fakeWorld({ files: installed(['claude']) });
    const ports = {
      ...base.ports,
      fs: {
        ...base.ports.fs,
        exists: async (path: string) => {
          looked += 1;
          return base.ports.fs.exists(path);
        },
      },
    };
    const choice = await promiseOfOp(resolveHarness('off', ports, { PATH }));
    expect(choice.harness).toBeUndefined();
    expect(choice.report).toBeUndefined();
    expect(looked).toBe(0);
    expect(base.execCalls).toHaveLength(0);
  });

  modeIt('[ACL-29] detectHarness skips a PATH folder it cannot read', async () => {
    await expectUnreadableFolderSkipped();
  });
});
