import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies, RELEASE_VERSIONS } from '../src/deps.ts';
import type { DepSource } from '../src/deps.ts';
import type { Exec, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const SEMVER = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;
const REGISTRY: DepSource = { kind: 'registry' };

const ORIGINAL = `{
\t"name": "router",
\t"version": "1.0.0",
\t"dependencies": {
\t\t"@aws-sdk/client-sqs": "^3.0.0",
\t\t"effect": "4.0.0-beta.1"
\t},
\t"devDependencies": {
\t\t"@effect/platform": "^1.0.0",
\t\t"@effect/vitest": "^1.0.0",
\t\t"typescript": "^5.9.0"
\t},
\t"pnpm": {
\t\t"overrides": {
\t\t\t"effect": "4.0.0-beta.1"
\t\t}
\t},
\t"engines": { "node": ">=24" }
}`;

const ROUTER_IMPORTS = ['core', 'wire', 'cache', 'schedule'].map((name) => ({
  specifier: `@better-effect/${name}`,
  production: true,
}));

function recordingExec(code: number, stderr: string): { exec: Exec; calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    exec: {
      run: (command, args) => {
        calls.push([command, ...args]);
        return Promise.resolve({ code, stdout: '', stderr });
      },
    },
  };
}

function portsWith(exec: Exec): Ports {
  return { ...realPorts, exec };
}

async function parsed(dir: string): Promise<Record<string, Record<string, string> | undefined>> {
  return JSON.parse(await readFileText(dir, 'package.json')) as Record<
    string,
    Record<string, string> | undefined
  >;
}

afterAll(cleanupProjects);

describe('deps', () => {
  it('[deps] effect, @effect/* and the pnpm override are removed; unrelated entries stay', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, ROUTER_IMPORTS, REGISTRY, { install: false });
    expect(plan.changes).toStrictEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'effect', field: 'dependencies', action: 'removed' }),
        expect.objectContaining({
          name: '@effect/platform',
          field: 'devDependencies',
          action: 'removed',
        }),
        expect.objectContaining({
          name: '@effect/vitest',
          field: 'devDependencies',
          action: 'removed',
        }),
        expect.objectContaining({ name: 'effect', field: 'pnpm.overrides', action: 'removed' }),
      ]),
    );
    await applyDependencies(project, plan, portsWith(recordingExec(0, '').exec));
    const after = await parsed(dir);
    expect(after['dependencies']).not.toHaveProperty('effect');
    expect(after['dependencies']).toHaveProperty('@aws-sdk/client-sqs', '^3.0.0');
    expect(after['devDependencies']).toStrictEqual({ typescript: '^5.9.0' });
    expect(after['pnpm']).toBeUndefined();
  });

  it('[deps] only the packages that migrated code imports are added, at the release versions', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const plan = planDependencies(await projectInfo(dir), ROUTER_IMPORTS, REGISTRY, {
      install: false,
    });
    const added = plan.changes.filter((c) => c.action === 'added');
    expect(added.map((c) => c.name).sort()).toStrictEqual([
      '@better-effect/cache',
      '@better-effect/core',
      '@better-effect/schedule',
      '@better-effect/wire',
    ]);
    for (const change of added) {
      expect(change.field).toBe('dependencies');
      expect(change.spec).toMatch(SEMVER);
      expect(change.spec).toBe(RELEASE_VERSIONS[change.name]);
    }
  });

  it('[deps] a package that only tests import is a devDependency', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const used = [...ROUTER_IMPORTS, { specifier: '@better-effect/test', production: false }];
    const plan = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    expect(plan.changes).toContainEqual(
      expect.objectContaining({
        name: '@better-effect/test',
        field: 'devDependencies',
        action: 'added',
      }),
    );
  });

  it('[deps] a package imported by tests and by production code is a dependency only', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const used = [
      { specifier: '@better-effect/core', production: false },
      { specifier: '@better-effect/core', production: true },
    ];
    const plan = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    const core = plan.changes.filter((c) => c.name === '@better-effect/core');
    expect(core).toStrictEqual([
      expect.objectContaining({ field: 'dependencies', action: 'added' }),
    ]);
  });

  it('[deps] tarball mode writes file: specifiers relative to package.json', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const project = await projectInfo(dir);
    const files = ['better-effect-core-0.0.0.tgz', 'better-effect-wire-0.0.0.tgz'];
    const used = ROUTER_IMPORTS.slice(0, 2);
    const inside = planDependencies(
      project,
      used,
      { kind: 'tarballs', dir: join(dir, 'vendor'), files },
      { install: false },
    );
    expect(
      inside.changes
        .filter((c) => c.action === 'added')
        .map((c) => c.spec)
        .sort(),
    ).toStrictEqual([
      'file:vendor/better-effect-core-0.0.0.tgz',
      'file:vendor/better-effect-wire-0.0.0.tgz',
    ]);
    const outside = planDependencies(
      project,
      used,
      { kind: 'tarballs', dir: join(dir, '..', 'artifacts'), files },
      { install: false },
    );
    expect(outside.changes.find((c) => c.name === '@better-effect/core')?.spec).toBe(
      'file:../artifacts/better-effect-core-0.0.0.tgz',
    );
  });

  it('[deps] a missing tarball throws an error that names the package', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const source: DepSource = {
      kind: 'tarballs',
      dir: join(dir, 'vendor'),
      files: ['better-effect-core-0.0.0.tgz'],
    };
    const project = await projectInfo(dir);
    expect(() =>
      planDependencies(project, [{ specifier: '@better-effect/cache', production: true }], source),
    ).toThrow(/@better-effect\/cache/);
  });

  it('[deps] kit style adds only the kit package', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const project = await projectInfo(dir, { importStyle: 'kit' });
    const used = [
      { specifier: '@better-effect/kit', production: true },
      { specifier: '@better-effect/kit/testing', production: true },
    ];
    const plan = planDependencies(project, used, REGISTRY, { install: false });
    expect(plan.changes.filter((c) => c.action === 'added').map((c) => c.name)).toStrictEqual([
      '@better-effect/kit',
    ]);
  });

  it('[deps] subpath imports count for their package, once', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const used = [
      { specifier: '@better-effect/core/internal-path', production: true },
      { specifier: '@better-effect/core', production: true },
    ];
    const plan = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    expect(plan.changes.filter((c) => c.name === '@better-effect/core')).toHaveLength(1);
  });

  it('[deps] indentation, final newline and key order are preserved; added entries are sorted', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, ROUTER_IMPORTS, REGISTRY, { install: false });
    await applyDependencies(project, plan, portsWith(recordingExec(0, '').exec));
    const text = await readFileText(dir, 'package.json');
    expect(text.startsWith('{\n\t"name"')).toBe(true);
    expect(text.endsWith('\n')).toBe(false);
    const after = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(after)).toStrictEqual([
      'name',
      'version',
      'dependencies',
      'devDependencies',
      'engines',
    ]);
    expect(Object.keys(after['dependencies'] as Record<string, string>)).toStrictEqual([
      '@aws-sdk/client-sqs',
      '@better-effect/cache',
      '@better-effect/core',
      '@better-effect/schedule',
      '@better-effect/wire',
    ]);
  });

  it('[deps] the install runs with the project package manager and no frozen lockfile', async () => {
    const dir = await makeProject({
      'package.json': ORIGINAL,
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, ROUTER_IMPORTS, REGISTRY);
    const { exec, calls } = recordingExec(0, '');
    const outcome = await applyDependencies(project, plan, portsWith(exec));
    expect(calls).toStrictEqual([['pnpm', 'install']]);
    expect(outcome.installCode).toBe(0);
    expect(outcome.exitCode).toBe(0);
  });

  it('[deps] --no-install starts no process', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, ROUTER_IMPORTS, REGISTRY, { install: false });
    const { exec, calls } = recordingExec(0, '');
    const outcome = await applyDependencies(project, plan, portsWith(exec));
    expect(plan.install).toBe(false);
    expect(calls).toStrictEqual([]);
    expect(outcome.installCode).toBeUndefined();
  });

  it('[deps] an install failure is exit code 7 with the package manager output', async () => {
    const dir = await makeProject({
      'package.json': ORIGINAL,
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, ROUTER_IMPORTS, REGISTRY);
    const { exec } = recordingExec(1, 'ERR_PNPM_FETCH_404 no such package');
    const outcome = await applyDependencies(project, plan, portsWith(exec));
    expect(outcome.exitCode).toBe(7);
    expect(outcome.installCode).toBe(1);
    expect(outcome.installOutput).toContain('ERR_PNPM_FETCH_404');
    expect(await parsed(dir)).toHaveProperty('dependencies');
    expect((await readFileText(dir, 'package.json')).includes('@better-effect/core')).toBe(true);
  });

  it('[deps] planning again after applying changes nothing', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const first = await projectInfo(dir);
    const plan = planDependencies(first, ROUTER_IMPORTS, REGISTRY, { install: false });
    await applyDependencies(first, plan, portsWith(recordingExec(0, '').exec));
    const again = planDependencies(await projectInfo(dir), ROUTER_IMPORTS, REGISTRY, {
      install: false,
    });
    expect(again.changes).toStrictEqual([]);
  });
});
