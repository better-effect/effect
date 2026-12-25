import { version } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { NamedError } from '@better-effect/core';
import { preflight } from '../src/preflight.ts';
import type { ProjectInfo } from '../src/types.ts';
import { ROOT_AIRLOCKS } from '../src/init/placement.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const CWD = '/work/app';

class GitDown extends NamedError('GitDown')<{ readonly message: string }> {}

async function gitDown(): Promise<never> {
  return await Promise.reject(new GitDown({ message: 'git is down' }));
}

function project(manifest: Readonly<Record<string, unknown>>): ProjectInfo {
  return {
    cwd: CWD,
    tsconfig: 'tsconfig.json',
    packageJson: manifest,
    bundlerEntries: [],
    importStyle: 'packages',
    extension: '.ts',
    airlocks: ROOT_AIRLOCKS,
  };
}

function world(lockfile: boolean, manifest: boolean = true): FakeWorld {
  return fakeWorld({
    files: {
      ...(manifest ? { [`${CWD}/package.json`]: '{"name":"app"}' } : {}),
      ...(lockfile ? { [`${CWD}/pnpm-lock.yaml`]: 'lockfileVersion: 9\n' } : {}),
    },
  });
}

describe('[preflight]', () => {
  it('[preflight] a clean tree, a lockfile and a matching Node pass', async () => {
    const w = world(true);
    const result = await valueOfOp(
      preflight(project({ engines: { node: '>=20' } }), w.ports, {
        nodeVersion: 'v24.0.0',
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.problems).toStrictEqual([]);
    expect(result.gitSha).toBe('abc1234');
    expect(result.node.mismatch).toBe(false);
  });

  it('[preflight] a dirty git tree is refused', async () => {
    const w = world(true);
    w.git.clean = false;
    const result = await valueOfOp(preflight(project({}), w.ports, { nodeVersion: 'v24.0.0' }));
    expect(result.exitCode).toBe(6);
    expect(result.ok).toBe(false);
    expect(result.problems.join('\n')).toMatch(/clean/i);
  });

  it('[preflight] a missing lockfile is refused', async () => {
    const result = await valueOfOp(
      preflight(project({}), world(false).ports, { nodeVersion: 'v24.0.0' }),
    );
    expect(result.exitCode).toBe(6);
    expect(result.problems.join('\n')).toMatch(/lockfile/i);
  });

  it('[preflight] a Node outside engines.node is refused', async () => {
    const result = await valueOfOp(
      preflight(project({ engines: { node: '>=24' } }), world(true).ports, {
        nodeVersion: 'v22.1.0',
      }),
    );
    expect(result.exitCode).toBe(6);
    expect(result.node.mismatch).toBe(true);
    expect(result.node.allowed).toBe(false);
    const text = result.problems.join('\n');
    expect(text).toContain('>=24');
    expect(text).toContain('22.1.0');
  });

  it('[preflight] the Node refusal tells the user to use a matching Node and names no flag', async () => {
    const result = await valueOfOp(
      preflight(project({ engines: { node: '>=24' } }), world(true).ports, {
        nodeVersion: 'v22.1.0',
      }),
    );
    const text = result.problems.join('\n');
    expect(text).toContain('does not satisfy engines.node ">=24"');
    expect(text).not.toContain('--allow-node-mismatch');
  });

  it('[preflight] allowNodeMismatch records the mismatch instead', async () => {
    const result = await valueOfOp(
      preflight(project({ engines: { node: '>=24' } }), world(true).ports, {
        nodeVersion: 'v22.1.0',
        allowNodeMismatch: true,
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.node).toStrictEqual({
      version: 'v22.1.0',
      engines: '>=24',
      mismatch: true,
      allowed: true,
    });
  });

  it('[preflight] no engines field means any Node is fine', async () => {
    const result = await valueOfOp(
      preflight(project({}), world(true).ports, { nodeVersion: 'v18.0.0' }),
    );
    expect(result.ok).toBe(true);
    expect(result.node.engines).toBeUndefined();
    expect(result.node.mismatch).toBe(false);
  });

  it('[preflight] every problem is listed, not just the first', async () => {
    const w = world(false);
    w.git.clean = false;
    const result = await valueOfOp(
      preflight(project({ engines: { node: '>=24' } }), w.ports, {
        nodeVersion: 'v22.1.0',
      }),
    );
    expect(result.problems).toHaveLength(3);
  });

  it('[preflight] nothing is written and no process is started', async () => {
    const w = world(true);
    await valueOfOp(preflight(project({}), w.ports, { nodeVersion: 'v24.0.0' }));
    expect(w.writes).toStrictEqual([]);
    expect(w.execCalls).toStrictEqual([]);
  });

  it('[preflight] an unreadable package.json is a refusal, not a crash', async () => {
    const result = await valueOfOp(
      preflight(project({}), world(true, false).ports, {
        nodeVersion: 'v24.0.0',
      }),
    );
    expect(result.exitCode).toBe(6);
    expect(result.problems.join('\n')).toContain('package.json');
  });

  it('[PF-10] [regression] without a given version the refusal names the running Node', async () => {
    const result = await valueOfOp(
      preflight(project({ engines: { node: '>=999' } }), world(true).ports),
    );
    expect(result.exitCode).toBe(6);
    expect(result.problems.join('\n')).toContain(
      `Node ${version.replace(/^v/, '')} does not satisfy`,
    );
  });

  it('[PF-11] [regression] a git that cannot tell the tree state counts as dirty', async () => {
    const w = world(true);
    const ports = { ...w.ports, git: { ...w.ports.git, isClean: gitDown } };
    const result = await valueOfOp(preflight(project({}), ports, { nodeVersion: 'v24.0.0' }));
    expect(result.ok).toBe(false);
    expect(result.gitSha).toBe('abc1234');
    expect(result.problems.join('\n')).toMatch(/clean/i);
  });

  it('[PF-12] [regression] a git with no head sha leaves the sha empty and the tree clean', async () => {
    const w = world(true);
    const ports = { ...w.ports, git: { ...w.ports.git, headSha: gitDown } };
    const result = await valueOfOp(preflight(project({}), ports, { nodeVersion: 'v24.0.0' }));
    expect(result.ok).toBe(true);
    expect(result.gitSha).toBe('');
    expect(result.problems).toStrictEqual([]);
  });
});
