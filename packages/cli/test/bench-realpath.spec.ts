import { tmpdir } from 'node:os';
import { describe, expect, it } from '@rstest/core';
import { runTests } from '../src/bench/tests.ts';
import type { Worktree } from '../src/bench/types.ts';
import type { Exec, Fs, Ports } from '../src/ports.ts';
import { addBeforeWorktree } from '../src/worktree.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { realPorts } from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const SIDE: Worktree = { path: '/var/x', gitSha: 'aaa111' };

const macResolve = async (path: string): Promise<string> =>
  Promise.resolve(path.startsWith('/var') ? `/private${path}` : path);

function portsReporting(files: readonly string[], realpath: Fs['realpath']): Ports {
  const stdout = JSON.stringify({
    testResults: files.map((name) => ({
      name,
      assertionResults: [{ fullName: 'adds', status: 'passed', duration: 1 }],
    })),
  });
  const fs: Fs = {
    ...realPorts.fs,
    readText: async () => Promise.resolve(JSON.stringify({ scripts: { test: 'vitest run' } })),
    realpath,
  };
  const exec: Exec = { run: async () => Promise.resolve({ code: 0, stdout, stderr: '' }) };
  return { ...realPorts, fs, exec };
}

async function idsOf(files: readonly string[], realpath: Fs['realpath']): Promise<string[]> {
  const run = await valueOfOp(runTests(SIDE, 1, portsReporting(files, realpath)));
  return run.cases.map((c) => c.id);
}

const addedRoot = (args: readonly string[]): string => args[args.indexOf('--detach') + 1] ?? '';

describe('bench test ids under a symlinked temp directory', () => {
  it('[bench-tmpdir-realpath] a file reported through a symlinked root is relative to the root', async () => {
    expect(await idsOf(['/private/var/x/test/a.test.ts'], macResolve)).toStrictEqual([
      'test/a.test.ts > adds',
    ]);
  });

  it('[bench-tmpdir-realpath] a file reported under the plain root is still relative to the root', async () => {
    expect(await idsOf(['/var/x/test/a.test.ts'], macResolve)).toStrictEqual([
      'test/a.test.ts > adds',
    ]);
  });

  it('[bench-tmpdir-realpath] a file outside the root keeps its absolute path', async () => {
    expect(await idsOf(['/elsewhere/test/a.test.ts'], macResolve)).toStrictEqual([
      '/elsewhere/test/a.test.ts > adds',
    ]);
  });

  it('[bench-tmpdir-realpath] a root that cannot be resolved falls back to the plain prefix check', async () => {
    const ids = await idsOf(['/var/x/test/a.test.ts', '/private/var/x/test/b.test.ts'], async () =>
      Promise.reject(new Error('ENOENT')),
    );
    expect(ids).toStrictEqual(['/private/var/x/test/b.test.ts > adds', 'test/a.test.ts > adds']);
  });

  it('[bench-tmpdir-realpath] the before worktree is created under the resolved temp directory', async () => {
    const w = fakeWorld();
    const fs: Fs = {
      ...w.ports.fs,
      realpath: async (path) => Promise.resolve(path === tmpdir() ? '/real-tmp' : path),
    };
    const before = await valueOfOp(addBeforeWorktree('/repo', { ...w.ports, fs }));
    const add = w.execCalls.find((c) => c.args.includes('worktree') && c.args.includes('add'));
    expect(addedRoot(add?.args ?? []).startsWith('/real-tmp/be-before-')).toBe(true);
    expect(before.root.startsWith('/real-tmp/be-before-')).toBe(true);
  });

  it('[bench-tmpdir-realpath] an unresolvable temp directory falls back to the plain temp directory', async () => {
    const w = fakeWorld();
    const fs: Fs = { ...w.ports.fs, realpath: async () => Promise.reject(new Error('EACCES')) };
    const before = await valueOfOp(addBeforeWorktree('/repo', { ...w.ports, fs }));
    expect(before.root.startsWith(`${tmpdir()}/be-before-`)).toBe(true);
  });
});
