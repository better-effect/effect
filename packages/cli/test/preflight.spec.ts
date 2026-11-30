/*
Feature: upgrade preflight
  As a developer about to run better-effect upgrade
  I want the run refused when it could not be reproduced
  So that the before and after measurements and the report can be trusted

  Scenario: a clean tree, a lockfile and a matching Node pass
    Given a project with a lockfile and engines.node ">=20" on Node 24
    When preflight runs
    Then it is ok, exit code 0, with the HEAD sha and no problems

  Scenario: a dirty git tree is refused
    Given uncommitted changes
    When preflight runs
    Then exit code 6 and a problem says the tree is not clean

  Scenario: a missing lockfile is refused
    Given a project with no lockfile
    When preflight runs
    Then exit code 6 and a problem names the lockfile

  Scenario: a Node outside engines.node is refused
    Given engines.node ">=24" on Node 22
    When preflight runs
    Then exit code 6, the problem names both versions and node.mismatch is true

  Scenario: --allow-node-mismatch records the mismatch instead
    Given engines.node ">=24" on Node 22 and allowNodeMismatch
    When preflight runs
    Then it is ok, node.mismatch and node.allowed are true

  Scenario: no engines field means any Node is fine
    Given a package.json without engines
    When preflight runs
    Then it is ok and node.engines is undefined

  Scenario: every problem is listed, not just the first
    Given a dirty tree, no lockfile and a Node mismatch
    When preflight runs
    Then three problems are listed

  Scenario: nothing is written
    When preflight runs on any project
    Then no file is written and no process is started

  Scenario: an unreadable package.json is a refusal, not a crash
    Given no package.json
    When preflight runs
    Then exit code 6 and a problem names package.json

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { preflight } from '../src/preflight.ts';
import type { ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';

const CWD = '/work/app';

function project(packageJson: Readonly<Record<string, unknown>>): ProjectInfo {
  return {
    cwd: CWD,
    tsconfig: 'tsconfig.json',
    packageJson,
    bundlerEntries: [],
    importStyle: 'packages',
    extension: '.ts',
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
    const result = await preflight(project({ engines: { node: '>=20' } }), w.ports, {
      nodeVersion: 'v24.0.0',
    });
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.problems).toEqual([]);
    expect(result.gitSha).toBe('abc1234');
    expect(result.node.mismatch).toBe(false);
  });

  it('[preflight] a dirty git tree is refused', async () => {
    const w = world(true);
    w.git.clean = false;
    const result = await preflight(project({}), w.ports, { nodeVersion: 'v24.0.0' });
    expect(result.exitCode).toBe(6);
    expect(result.ok).toBe(false);
    expect(result.problems.join('\n')).toMatch(/clean/i);
  });

  it('[preflight] a missing lockfile is refused', async () => {
    const result = await preflight(project({}), world(false).ports, { nodeVersion: 'v24.0.0' });
    expect(result.exitCode).toBe(6);
    expect(result.problems.join('\n')).toMatch(/lockfile/i);
  });

  it('[preflight] a Node outside engines.node is refused', async () => {
    const result = await preflight(project({ engines: { node: '>=24' } }), world(true).ports, {
      nodeVersion: 'v22.1.0',
    });
    expect(result.exitCode).toBe(6);
    expect(result.node.mismatch).toBe(true);
    expect(result.node.allowed).toBe(false);
    const text = result.problems.join('\n');
    expect(text).toContain('>=24');
    expect(text).toContain('22.1.0');
  });

  it('[preflight] --allow-node-mismatch records the mismatch instead', async () => {
    const result = await preflight(project({ engines: { node: '>=24' } }), world(true).ports, {
      nodeVersion: 'v22.1.0',
      allowNodeMismatch: true,
    });
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.node).toEqual({
      version: 'v22.1.0',
      engines: '>=24',
      mismatch: true,
      allowed: true,
    });
  });

  it('[preflight] no engines field means any Node is fine', async () => {
    const result = await preflight(project({}), world(true).ports, { nodeVersion: 'v18.0.0' });
    expect(result.ok).toBe(true);
    expect(result.node.engines).toBeUndefined();
    expect(result.node.mismatch).toBe(false);
  });

  it('[preflight] every problem is listed, not just the first', async () => {
    const w = world(false);
    w.git.clean = false;
    const result = await preflight(project({ engines: { node: '>=24' } }), w.ports, {
      nodeVersion: 'v22.1.0',
    });
    expect(result.problems).toHaveLength(3);
  });

  it('[preflight] nothing is written and no process is started', async () => {
    const w = world(true);
    await preflight(project({}), w.ports, { nodeVersion: 'v24.0.0' });
    expect(w.writes).toEqual([]);
    expect(w.execCalls).toEqual([]);
  });

  it('[preflight] an unreadable package.json is a refusal, not a crash', async () => {
    const result = await preflight(project({}), world(true, false).ports, {
      nodeVersion: 'v24.0.0',
    });
    expect(result.exitCode).toBe(6);
    expect(result.problems.join('\n')).toContain('package.json');
  });
});
