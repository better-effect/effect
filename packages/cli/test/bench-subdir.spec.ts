import { causeOf } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { WorktreeError, addBeforeWorktree, removeWorktree } from '../src/worktree.ts';
import type { ExecResult } from '../src/ports.ts';
import type { ExecCall } from './support/fake-ports.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const PROJECT = '/repo/lambda/stripe-webhook-router';
const PREFIX = 'lambda/stripe-webhook-router/';

const isPrefix = (c: ExecCall): boolean =>
  c.command === 'git' && c.args.includes('rev-parse') && c.args.includes('--show-prefix');
const isAdd = (c: ExecCall): boolean => c.args.includes('worktree') && c.args.includes('add');
const isRemove = (c: ExecCall): boolean => c.args.includes('worktree') && c.args.includes('remove');
const isInstall = (c: ExecCall): boolean => c.command === 'pnpm' && c.args.includes('install');

function addedRoot(calls: readonly ExecCall[]): string {
  const add = calls.find(isAdd);
  const index = add === undefined ? -1 : add.args.indexOf('--detach');
  return add?.args[index + 1] ?? '<no worktree add>';
}

async function rejectionOfBefore(
  exec: (call: ExecCall) => ExecResult,
): Promise<{ readonly error: WorktreeError | undefined; readonly calls: readonly ExecCall[] }> {
  const w = fakeWorld({ exec });
  const caught = await attempt(async () => promiseOfOp(addBeforeWorktree(PROJECT, w.ports)));
  const cause = caught.kind === 'ok' ? undefined : causeOf(caught);
  const error = cause instanceof WorktreeError ? cause : undefined;
  return { error, calls: w.execCalls };
}

const failingAt =
  (isStep: (call: ExecCall) => boolean, code: number) =>
  (call: ExecCall): ExecResult => {
    if (isStep(call)) return { code, stdout: 'out\n', stderr: 'err ' };
    return { code: 0, stdout: isPrefix(call) ? `${PREFIX}\n` : '', stderr: '' };
  };

describe('before worktree of a project in a subdirectory of the git root', () => {
  it('[bench-subdir] a project at the git root installs in the worktree root', async () => {
    const w = fakeWorld({
      exec: (c) => ({ code: 0, stdout: isPrefix(c) ? '\n' : '', stderr: '' }),
    });
    const before = await promiseOfOp(addBeforeWorktree('/repo', w.ports));
    const root = addedRoot(w.execCalls);
    expect(w.execCalls.find(isInstall)?.cwd).toBe(root);
    expect(before.path).toBe(root);
    expect(before.root).toBe(root);
  });

  it('[bench-subdir] a project in a subdirectory installs and is measured in the same subdirectory of the worktree', async () => {
    const w = fakeWorld({
      exec: (c) => ({ code: 0, stdout: isPrefix(c) ? `${PREFIX}\n` : '', stderr: '' }),
    });
    const before = await promiseOfOp(addBeforeWorktree(PROJECT, w.ports));
    const root = addedRoot(w.execCalls);
    const project = at(root, 'lambda', 'stripe-webhook-router');
    expect(w.execCalls.find(isPrefix)?.cwd).toBe(PROJECT);
    expect(w.execCalls.find(isInstall)?.cwd).toBe(project);
    expect(before.path).toBe(project);
    expect(before.root).toBe(root);
    expect(before.gitSha).toBe(w.git.sha);
  });

  it('[bench-subdir] removing the before worktree of a subdirectory project removes the worktree root', async () => {
    const w = fakeWorld({
      exec: (c) => ({ code: 0, stdout: isPrefix(c) ? `${PREFIX}\n` : '', stderr: '' }),
    });
    const before = await promiseOfOp(addBeforeWorktree(PROJECT, w.ports));
    await promiseOfOp(removeWorktree(PROJECT, before.root, w.ports));
    const remove = w.execCalls.find(isRemove);
    expect(remove?.args).toContain(addedRoot(w.execCalls));
    expect(remove?.args).not.toContain(before.path);
  });

  it('[bench-subdir] a failing install of a subdirectory project removes the worktree root', async () => {
    const w = fakeWorld({
      exec: (c) => {
        if (isPrefix(c)) return { code: 0, stdout: `${PREFIX}\n`, stderr: '' };
        if (isInstall(c)) return { code: 1, stdout: '', stderr: 'ERR_PNPM_NO_PKG_MANIFEST' };
        return { code: 0, stdout: '', stderr: '' };
      },
    });
    await expect(addBeforeWorktree(PROJECT, w.ports)).rejects.toThrow(
      'pnpm install --frozen-lockfile failed: ERR_PNPM_NO_PKG_MANIFEST',
    );
    const remove = w.execCalls.find(isRemove);
    expect(remove?.args).toContain(addedRoot(w.execCalls));
    expect(remove?.args.some((arg) => arg.endsWith('stripe-webhook-router'))).toBe(false);
  });

  it('[bench-subdir] a failing git rev-parse stops before any worktree is added', async () => {
    const w = fakeWorld({
      exec: (c) =>
        isPrefix(c)
          ? { code: 128, stdout: '', stderr: 'fatal: not a git repository' }
          : { code: 0, stdout: '', stderr: '' },
    });
    await expect(addBeforeWorktree(PROJECT, w.ports)).rejects.toThrow(
      'git rev-parse --show-prefix failed: fatal: not a git repository',
    );
    expect(w.execCalls.some(isAdd)).toBe(false);
  });
});

describe('a git step that has to succeed', () => {
  it('[WT-01] a failing git rev-parse rejects with a WorktreeError that names the step and status', async () => {
    const { error, calls } = await rejectionOfBefore(failingAt(isPrefix, 128));

    expect(error).toMatchObject({
      name: 'WorktreeError',
      step: 'git rev-parse --show-prefix',
      code: 128,
      message: 'git rev-parse --show-prefix failed: err out',
    });
    expect(calls.some(isAdd)).toBe(false);
  });

  it('[WT-02] a failing git worktree add rejects with a WorktreeError and installs nothing', async () => {
    const { error, calls } = await rejectionOfBefore(failingAt(isAdd, 128));

    expect(error).toMatchObject({
      name: 'WorktreeError',
      step: 'git worktree add',
      code: 128,
      message: 'git worktree add failed: err out',
    });
    expect(calls.some(isInstall)).toBe(false);
  });

  it('[WT-03] a failing install removes the worktree and rejects with a WorktreeError', async () => {
    const { error, calls } = await rejectionOfBefore(failingAt(isInstall, 1));

    expect(error).toMatchObject({
      name: 'WorktreeError',
      step: 'pnpm install --frozen-lockfile',
      code: 1,
      message: 'pnpm install --frozen-lockfile failed: err out',
    });
    expect(calls.some(isRemove)).toBe(true);
  });

  it('[WT-04] [regression] removeWorktree resolves when the exec port rejects', async () => {
    const w = fakeWorld();
    const attempted: string[] = [];
    const ports = {
      ...w.ports,
      exec: {
        run: async (command: string): Promise<never> => {
          attempted.push(command);
          return Promise.reject(new TypeError('spawn failed'));
        },
      },
    };

    await expect(
      promiseOfOp(removeWorktree(PROJECT, '/tmp/be-before-x', ports)),
    ).resolves.toBeUndefined();
    expect(attempted).toStrictEqual(['git']);
  });
});
