import { causeOf, op, run } from '@better-effect/core';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies, RELEASE_VERSIONS } from '../src/deps.ts';
import type { DepSource } from '../src/deps-types.ts';
import type { Exec, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { isRecord } from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';

const SEMVER = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;
const RELEASE_PACKAGE_NAMES = [
  '@better-effect/core',
  '@better-effect/wire',
  '@better-effect/cache',
  '@better-effect/schedule',
  '@better-effect/test',
  '@better-effect/kit',
  '@better-effect/schema',
  '@better-effect/sync',
] as const;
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
\t\t"typescript": "^5.9.0",
\t\t"vitest": "^5.1.0"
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
      run: async (command, args) => {
        calls.push([command, ...args]);
        return await Promise.resolve({ code, stdout: '', stderr });
      },
    },
  };
}

function portsWith(exec: Exec): Ports {
  return { ...realPorts, exec };
}

function objectOf(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

async function parsed(dir: string): Promise<Readonly<Record<string, unknown>>> {
  return objectOf(JSON.parse(await readFileText(dir, 'package.json')));
}

function changeWith(fields: Readonly<Record<string, string>>): unknown {
  return expect.objectContaining(fields);
}

async function rejectionOf(pending: Promise<unknown>): Promise<Error | undefined> {
  const result = await run(op('rejectionOf')(async () => await pending));
  const reason: unknown = result.kind === 'ok' ? undefined : causeOf(result);
  return reason instanceof Error ? reason : undefined;
}

async function thrownBy(call: () => unknown): Promise<Error | undefined> {
  const settle = async (): Promise<unknown> => await call();
  return await rejectionOf(settle());
}

async function planUnknownPackage(): Promise<() => unknown> {
  const dir = await makeProject({ 'package.json': ORIGINAL });
  const project = await projectInfo(dir);
  return () =>
    planDependencies(project, [{ specifier: '@better-effect/nope', production: true }], REGISTRY);
}

async function planMissingTarball(): Promise<{
  readonly vendor: string;
  readonly plan: () => unknown;
}> {
  const dir = await makeProject({ 'package.json': ORIGINAL });
  const vendor = join(dir, 'vendor');
  const source: DepSource = {
    kind: 'tarballs',
    dir: vendor,
    files: ['better-effect-core-0.0.0.tgz'],
  };
  const project = await projectInfo(dir);
  return {
    vendor,
    plan: () =>
      planDependencies(project, [{ specifier: '@better-effect/cache', production: true }], source),
  };
}

async function applyToArrayManifest(): Promise<{
  readonly failure: Error | undefined;
  readonly calls: readonly string[][];
  readonly text: string;
}> {
  const dir = await makeProject({ 'package.json': ORIGINAL });
  const project = await projectInfo(dir);
  await writeTree(dir, { 'package.json': '[]' });
  const { exec, calls } = recordingExec(0, '');
  const plan = { packageJsonPath: 'package.json', changes: [], install: true };
  const failure = await rejectionOf(valueOfOp(applyDependencies(project, plan, portsWith(exec))));
  return { failure, calls, text: await readFileText(dir, 'package.json') };
}

afterAll(cleanupProjects);

describe('deps', () => {
  it('[deps] effect, @effect/* and the pnpm override are removed; unrelated entries stay', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, ROUTER_IMPORTS, REGISTRY, { install: false });
    expect(plan.changes).toStrictEqual(
      expect.arrayContaining([
        changeWith({ name: 'effect', field: 'dependencies', action: 'removed' }),
        changeWith({ name: '@effect/platform', field: 'devDependencies', action: 'removed' }),
        changeWith({ name: '@effect/vitest', field: 'devDependencies', action: 'removed' }),
        changeWith({ name: 'effect', field: 'pnpm.overrides', action: 'removed' }),
      ]),
    );
    await valueOfOp(applyDependencies(project, plan, portsWith(recordingExec(0, '').exec)));
    const after = await parsed(dir);
    expect(after['dependencies']).not.toHaveProperty('effect');
    expect(after['dependencies']).toHaveProperty('@aws-sdk/client-sqs', '^3.0.0');
    expect(after['devDependencies']).toStrictEqual({ typescript: '^5.9.0', vitest: '^5.1.0' });
    expect(after['pnpm']).toBeUndefined();
  });

  it('[deps] only the packages that migrated code imports are added, at the release versions', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const plan = planDependencies(await projectInfo(dir), ROUTER_IMPORTS, REGISTRY, {
      install: false,
    });
    const added = plan.changes.filter((c) => c.action === 'added');
    expect(added.map((c) => c.name).toSorted()).toStrictEqual([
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
      changeWith({ name: '@better-effect/test', field: 'devDependencies', action: 'added' }),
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
    expect(core).toStrictEqual([changeWith({ field: 'dependencies', action: 'added' })]);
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
        .toSorted(),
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
    const { plan } = await planMissingTarball();
    expect(plan).toThrow(/@better-effect\/cache/);
  });

  it('[deps] a missing tarball is refused with a MissingTarballError', async () => {
    const { plan } = await planMissingTarball();
    expect((await thrownBy(plan))?.name).toBe('MissingTarballError');
  });

  it('[DEPS-01] [regression] a missing tarball message names the package, the folder and the expected file', async () => {
    const { vendor, plan } = await planMissingTarball();
    expect((await thrownBy(plan))?.message).toBe(
      `no tarball for @better-effect/cache in ${vendor} (expected better-effect-cache-<version>.tgz)`,
    );
  });

  it('[deps] [regression] planning for a package without a release version throws at once with that message', async () => {
    expect(await planUnknownPackage()).toThrow(
      /^unknown better-effect package @better-effect\/nope: no release version$/,
    );
  });

  it('[deps] a package without a release version is refused with an UnknownPackageError', async () => {
    expect((await thrownBy(await planUnknownPackage()))?.name).toBe('UnknownPackageError');
  });

  it('[deps] [regression] a manifest that is an array rejects with "package.json is not a JSON object", writes nothing and runs no install', async () => {
    const { failure, calls, text } = await applyToArrayManifest();
    expect(failure?.message).toBe('package.json is not a JSON object');
    expect(calls).toStrictEqual([]);
    expect(text).toBe('[]');
  });

  it('[deps] a manifest that is an array is refused with a ManifestShapeError', async () => {
    const { failure } = await applyToArrayManifest();
    expect(failure?.name).toBe('ManifestShapeError');
  });

  it('[deps] the release versions cannot be changed at run time', async () => {
    const manifest = await parsed(join(import.meta.dirname, '..'));
    const version = manifest['version'];
    expect(typeof version).toBe('string');
    const expected = Object.fromEntries(
      RELEASE_PACKAGE_NAMES.map((name) => [name, typeof version === 'string' ? version : '']),
    );
    expect(RELEASE_VERSIONS).toStrictEqual(expected);
    expect(Object.isFrozen(RELEASE_VERSIONS)).toBe(true);
  });

  it('[DEPS-02] removing the runner plugin adds vitest to devDependencies', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({ devDependencies: { '@effect/vitest': '^1.0.0' } }),
    });
    const plan = planDependencies(await projectInfo(dir), [], REGISTRY, { install: false });
    expect(plan.changes).toStrictEqual([
      { name: '@effect/vitest', field: 'devDependencies', action: 'removed', spec: '^1.0.0' },
      { name: 'vitest', field: 'devDependencies', action: 'added', spec: '^5.0.0' },
    ]);
  });

  it('[DEPS-03] [regression] a declared vitest keeps its range, also as a peer', async () => {
    for (const field of ['devDependencies', 'peerDependencies'] as const) {
      const manifest = {
        devDependencies: { '@effect/vitest': '^1.0.0' },
        peerDependencies: {},
      };
      Object.assign(manifest[field], { vitest: '^4.0.0' });
      const dir = await makeProject({ 'package.json': JSON.stringify(manifest) });
      const plan = planDependencies(await projectInfo(dir), [], REGISTRY, { install: false });
      expect(plan.changes).toStrictEqual([
        { name: '@effect/vitest', field: 'devDependencies', action: 'removed', spec: '^1.0.0' },
      ]);
    }
  });

  it('[DEPS-04] [regression] a plugin that a file still imports stays and adds no vitest', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({ devDependencies: { '@effect/vitest': '^1.0.0' } }),
    });
    const plan = planDependencies(await projectInfo(dir), [], REGISTRY, {
      install: false,
      stillImported: ['@effect/vitest'],
    });
    expect(plan.changes).toStrictEqual([]);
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
    await valueOfOp(applyDependencies(project, plan, portsWith(recordingExec(0, '').exec)));
    const text = await readFileText(dir, 'package.json');
    expect(text.startsWith('{\n\t"name"')).toBe(true);
    expect(text.endsWith('\n')).toBe(false);
    const after = objectOf(JSON.parse(text));
    expect(Object.keys(after)).toStrictEqual([
      'name',
      'version',
      'dependencies',
      'devDependencies',
      'engines',
    ]);
    expect(Object.keys(objectOf(after['dependencies']))).toStrictEqual([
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
    const outcome = await valueOfOp(applyDependencies(project, plan, portsWith(exec)));
    expect(calls).toStrictEqual([['pnpm', 'install']]);
    expect(outcome.installCode).toBe(0);
    expect(outcome.exitCode).toBe(0);
  });

  it('[deps] --no-install starts no process', async () => {
    const dir = await makeProject({ 'package.json': ORIGINAL });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, ROUTER_IMPORTS, REGISTRY, { install: false });
    const { exec, calls } = recordingExec(0, '');
    const outcome = await valueOfOp(applyDependencies(project, plan, portsWith(exec)));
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
    const outcome = await valueOfOp(applyDependencies(project, plan, portsWith(exec)));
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
    await valueOfOp(applyDependencies(first, plan, portsWith(recordingExec(0, '').exec)));
    const again = planDependencies(await projectInfo(dir), ROUTER_IMPORTS, REGISTRY, {
      install: false,
    });
    expect(again.changes).toStrictEqual([]);
  });

  it('[DEPS-367-02] removing the runner plugin adds vitest to devDependencies', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({ devDependencies: { '@effect/vitest': '^1.0.0' } }),
    });
    const plan = planDependencies(await projectInfo(dir), [], REGISTRY, { install: false });
    expect(plan.changes).toStrictEqual([
      { name: '@effect/vitest', field: 'devDependencies', action: 'removed', spec: '^1.0.0' },
      { name: 'vitest', field: 'devDependencies', action: 'added', spec: '^5.0.0' },
    ]);
  });

  it('[DEPS-367-03] [regression] a declared vitest keeps its range, also as a peer', async () => {
    for (const field of ['devDependencies', 'peerDependencies'] as const) {
      const manifest = {
        devDependencies: { '@effect/vitest': '^1.0.0' },
        peerDependencies: {},
      };
      Object.assign(manifest[field], { vitest: '^4.0.0' });
      const dir = await makeProject({ 'package.json': JSON.stringify(manifest) });
      const plan = planDependencies(await projectInfo(dir), [], REGISTRY, { install: false });
      expect(plan.changes).toStrictEqual([
        { name: '@effect/vitest', field: 'devDependencies', action: 'removed', spec: '^1.0.0' },
      ]);
    }
  });

  it('[DEPS-367-04] [regression] a plugin that a file still imports stays and adds no vitest', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({ devDependencies: { '@effect/vitest': '^1.0.0' } }),
    });
    const plan = planDependencies(await projectInfo(dir), [], REGISTRY, {
      install: false,
      stillImported: ['@effect/vitest'],
    });
    expect(plan.changes).toStrictEqual([]);
  });
});
