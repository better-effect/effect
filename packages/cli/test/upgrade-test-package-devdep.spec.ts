/*
Feature: a better-effect package that only tests import is a devDependency (T-1560)
  As a developer who runs the upgrade on a project whose package.json already lists better-effect packages
  I want a package that only test code imports to sit in devDependencies
  So that the shipped runtime dependency list holds only what the shipped code needs

  Background:
    Given a project in a temp directory with a package.json
    And the better-effect imports found in the migrated files, each marked production or test-only

  Scenario: a test-only package that is already a dependency moves to devDependencies
    Given @better-effect/test declared in dependencies and imported only by test files
    When the plan is made
    Then it is removed from dependencies and added to devDependencies with the same spec, and no other entry changes

  Scenario: a package that production code imports stays where it is
    Given @better-effect/core declared in dependencies, imported by a test file and a production file
    When the plan is made
    Then the plan has no change for it

  Scenario: the router shape, five packages in dependencies and one used only by tests
    Given core, wire, cache, schedule and test declared in dependencies as tarball specs, test imported only from test/fixtures.ts
    When the plan is made and applied
    Then dependencies holds core, wire, cache and schedule, devDependencies holds test, and the outcome lists exactly one removed and one added change

  Scenario: a package already in devDependencies stays there
    Given @better-effect/test declared in devDependencies and imported only by tests
    When the plan is made
    Then the plan has no change for it

  Scenario: planning again after the move changes nothing
    Given the manifest written by the previous scenario
    When the plan is made again
    Then it has no changes

  Scenario: test setup and config files count as test files
    Given imports in vitest.setup.ts, rstest.config.ts, jest.config.cjs, test-setup.ts, src/__mocks__/clock.ts and packages/a/tests/x.ts
    When the imports are collected
    Then each is reported as test-only

  Scenario: lookalike names are production files
    Given imports in src/latest/clock.ts, src/contest.ts, src/testing.ts and src/attestation.ts
    When the imports are collected
    Then each is reported as production

Unit tests are generated from this BDD description.
*/
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies, RELEASE_VERSIONS } from '../src/deps.ts';
import type { DepSource, UsedImport } from '../src/deps.ts';
import { usedImports } from '../src/upgrade/files.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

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
  if (version === undefined) throw new Error(`no release version for ${name}`);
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
    expect(plan.changes).toEqual([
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
    expect(changesOf(plan, '@better-effect/core')).toEqual([]);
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
    const outcome = await applyDependencies(await projectInfo(dir), plan, realPorts);
    expect(outcome.changes.filter((change) => change.action === 'removed')).toHaveLength(1);
    expect(outcome.changes.filter((change) => change.action === 'added')).toHaveLength(1);
    const after = JSON.parse(await readFileText(dir, 'package.json')) as Record<
      string,
      Record<string, string>
    >;
    expect(Object.keys(after['dependencies'] ?? {})).toEqual([
      '@better-effect/cache',
      '@better-effect/core',
      '@better-effect/schedule',
      '@better-effect/wire',
    ]);
    expect(after['devDependencies']).toEqual({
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
    expect(changesOf(plan, '@better-effect/test')).toEqual([]);
  });

  it('[devdep] [regression] planning again after the move changes nothing', async () => {
    const dir = await makeProject({
      'package.json': manifest({
        dependencies: { '@better-effect/test': releaseVersionOf('@better-effect/test') },
      }),
    });
    const used: readonly UsedImport[] = [{ specifier: '@better-effect/test', production: false }];
    const first = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    await applyDependencies(await projectInfo(dir), first, realPorts);
    expect(first.changes).not.toEqual([]);
    const second = planDependencies(await projectInfo(dir), used, REGISTRY, { install: false });
    expect(second.changes).toEqual([]);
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
    const found = await usedImports(dir, files, realPorts);
    expect(found).toEqual(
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
    const found = await usedImports(dir, files, realPorts);
    expect(found).toEqual(
      files.map((_, index) => ({
        specifier: `@better-effect/q${String(index)}`,
        production: true,
      })),
    );
  });
});
