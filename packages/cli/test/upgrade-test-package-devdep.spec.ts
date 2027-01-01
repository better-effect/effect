import { join } from 'node:path';
import assert from 'node:assert/strict';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies, RELEASE_VERSIONS } from '../src/deps.ts';
import type { DepSource, UsedImport } from '../src/deps-types.ts';
import { usedImports } from '../src/upgrade/files.ts';
import { isManifest, readJSON } from './support/json-read.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const REGISTRY: DepSource = { kind: 'registry' };
const TARBALL_FILES = ['core', 'wire', 'cache', 'schedule', 'test'].map(
  (name) => `better-effect-${name}-0.1.0.tgz`,
);
const tarball = (name: string): string =>
  `file:vendor/better-effect/better-effect-${name}-0.1.0.tgz`;

function manifest(fields: Readonly<Record<string, Readonly<Record<string, string>>>>): string {
  return JSON.stringify({ name: 'router', version: '1.0.0', ...fields });
}

function releaseVersionOf(name: string): string {
  const version = RELEASE_VERSIONS[name];
  assert(version !== undefined, `no release version for ${name}`);
  return version;
}

function changesOf(plan: ReturnType<typeof planDependencies>, name: string) {
  return plan.changes.filter((change) => change.name === name);
}

afterAll(cleanupProjects);

describe('upgrade-test-package-devdep', () => {
  it('[devdep] [regression] a test-only package that is already a dependency moves to devDependencies', async () => {
    const spec = releaseVersionOf('@better-effect/test');
    const dir = await makeProject({
      'package.json': manifest({
        dependencies: { '@better-effect/test': spec, hono: '^4.0.0' },
      }),
    });
    const used: readonly UsedImport[] = [{ specifier: '@better-effect/test', production: false }];
    const plan = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    expect(plan.changes).toStrictEqual([
      { name: '@better-effect/test', field: 'dependencies', action: 'removed', spec },
      { name: '@better-effect/test', field: 'devDependencies', action: 'added', spec },
    ]);
  });

  it('[devdep] [regression] a package that production code imports stays where it is', async () => {
    const dir = await makeProject({
      'package.json': manifest({
        dependencies: { '@better-effect/core': releaseVersionOf('@better-effect/core') },
      }),
    });
    const used: readonly UsedImport[] = [
      { specifier: '@better-effect/core', production: false },
      { specifier: '@better-effect/core', production: true },
    ];
    const plan = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    expect(changesOf(plan, '@better-effect/core')).toStrictEqual([]);
  });

  it('[devdep] the router shape: five in dependencies, test is used only by tests', async () => {
    const dir = await makeProject({
      'package.json': manifest({
        dependencies: Object.fromEntries(
          ['cache', 'core', 'schedule', 'test', 'wire'].map((name) => [
            `@better-effect/${name}`,
            tarball(name),
          ]),
        ),
        devDependencies: { typescript: '5.9.3' },
      }),
    });
    const used: readonly UsedImport[] = [
      { specifier: '@better-effect/core', production: true },
      { specifier: '@better-effect/wire', production: true },
      { specifier: '@better-effect/cache', production: true },
      { specifier: '@better-effect/schedule', production: true },
      { specifier: '@better-effect/core', production: false },
      { specifier: '@better-effect/test', production: false },
    ];
    const plan = planDependencies(
      await projectInfo(dir),
      used,
      { kind: 'tarballs', dir: join(dir, 'vendor/better-effect'), files: TARBALL_FILES },
      { install: false },
    );
    const outcome = await valueOfOp(applyDependencies(await projectInfo(dir), plan, realPorts));
    expect(outcome.changes.filter((change) => change.action === 'removed')).toHaveLength(1);
    expect(outcome.changes.filter((change) => change.action === 'added')).toHaveLength(1);
    const after = readJSON(await readFileText(dir, 'package.json'), isManifest, 'package.json');
    expect(Object.keys(after.dependencies ?? {})).toStrictEqual([
      '@better-effect/cache',
      '@better-effect/core',
      '@better-effect/schedule',
      '@better-effect/wire',
    ]);
    expect(after.devDependencies).toStrictEqual({
      '@better-effect/test': tarball('test'),
      typescript: '5.9.3',
    });
  });

  it('[devdep] [regression] a package already in devDependencies stays there', async () => {
    const dir = await makeProject({
      'package.json': manifest({
        devDependencies: { '@better-effect/test': releaseVersionOf('@better-effect/test') },
      }),
    });
    const used: readonly UsedImport[] = [{ specifier: '@better-effect/test', production: false }];
    const plan = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    expect(changesOf(plan, '@better-effect/test')).toStrictEqual([]);
  });

  it('[devdep] [regression] planning again after the move changes nothing', async () => {
    const dir = await makeProject({
      'package.json': manifest({
        dependencies: { '@better-effect/test': releaseVersionOf('@better-effect/test') },
      }),
    });
    const used: readonly UsedImport[] = [{ specifier: '@better-effect/test', production: false }];
    const first = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    await valueOfOp(applyDependencies(await projectInfo(dir), first, realPorts));
    expect(first.changes).not.toStrictEqual([]);
    const second = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    expect(second.changes).toStrictEqual([]);
  });

  it('[devdep] test setup and config files count as test files', async () => {
    const files = [
      'vitest.setup.ts',
      'rstest.config.ts',
      'jest.config.cjs',
      'test-setup.ts',
      'src/__mocks__/clock.ts',
      'packages/a/tests/x.ts',
    ];
    const tree = Object.fromEntries(
      files.map((file, index) => [file, `import { a } from '@better-effect/p${String(index)}';\n`]),
    );
    const dir = await makeProject(tree);
    const found = await valueOfOp(usedImports(dir, files, realPorts));
    expect(found).toStrictEqual(
      files.map((_, index) => ({
        specifier: `@better-effect/p${String(index)}`,
        production: false,
      })),
    );
  });

  it('[devdep] lookalike names are production files', async () => {
    const files = ['src/latest/clock.ts', 'src/contest.ts', 'src/testing.ts', 'src/attestation.ts'];
    const tree = Object.fromEntries(
      files.map((file, index) => [file, `import { a } from '@better-effect/q${String(index)}';\n`]),
    );
    const dir = await makeProject(tree);
    const found = await valueOfOp(usedImports(dir, files, realPorts));
    expect(found).toStrictEqual(
      files.map((_, index) => ({
        specifier: `@better-effect/q${String(index)}`,
        production: true,
      })),
    );
  });
});
