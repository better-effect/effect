/*
Feature: upgrade adds zod when the migrated code imports it (T-1595)
  As a developer whose migrated code imports zod/mini
  I want the deps stage to add zod to package.json
  So that tests, bundle and tsc of the migrated project resolve it

  Background:
    Given a project in a temp directory with a package.json
    And the better-effect schema package declares zod ^4.1.0 as an optional peer

  Scenario: an import of zod/mini adds zod as a dependency
    Given migrated production code that imports zod/mini and @better-effect/core
    When the plan is made
    Then zod is added to dependencies at a concrete version that satisfies ^4.1.0

  Scenario: the bare package and other subpaths count too
    Given migrated code that imports zod and zod/v4
    When the plan is made
    Then zod is added once

  Scenario: a project that already has zod keeps its entry
    Given zod declared in dependencies, devDependencies or peerDependencies
    When the plan is made
    Then no change touches zod

  Scenario: only test files import zod
    Given zod/mini imported only by test files
    When the plan is made
    Then zod is added to devDependencies

  Scenario: no import of zod adds nothing
    Given migrated code that imports @better-effect/core and no zod specifier, and names such as zodiac and @acme/zod
    When the plan is made
    Then zod is not added

  Scenario: the import scan finds zod specifiers in the migrated files
    Given files with static, dynamic and type-only imports of zod/mini
    When the imports are collected
    Then zod/mini is reported, production unless only test files use it, and lookalike names are not

  Scenario: the applied outcome lists the added zod, which the report prints under Added
    Given a plan that adds zod and install disabled
    When it is applied
    Then package.json has zod, and the outcome changes list zod as added with its version

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies } from '../src/deps.ts';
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
const BASE = JSON.stringify({ name: 'worker', version: '1.0.0', dependencies: { hono: '^4.0.0' } });
const SCHEMA_AND_ZOD: readonly UsedImport[] = [
  { specifier: '@better-effect/core', production: true },
  { specifier: '@better-effect/core', production: true },
  { specifier: 'zod/mini', production: true },
];

/** A concrete version or caret range with floor 4.x, x >= 1 (satisfies the peer ^4.1.0). */
function satisfiesPeer(spec: string): boolean {
  const match = /^\^?(\d+)\.(\d+)\.(\d+)$/.exec(spec);
  if (match === null) return false;
  return Number(match[1]) === 4 && Number(match[2]) >= 1;
}

function zodChanges(plan: ReturnType<typeof planDependencies>) {
  return plan.changes.filter((change) => change.name === 'zod');
}

afterAll(cleanupProjects);

describe('upgrade-deps-optional-peer', () => {
  it('[zod] an import of zod/mini adds zod to dependencies at a version that satisfies ^4.1.0', async () => {
    const project = await projectInfo(await makeProject({ 'package.json': BASE }));
    const plan = planDependencies(project, SCHEMA_AND_ZOD, REGISTRY, { install: false });
    const changes = zodChanges(plan);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ field: 'dependencies', action: 'added' });
    expect(satisfiesPeer(changes[0]?.spec ?? '')).toBe(true);
  });

  it('[zod] the bare package and other subpaths count, zod is added once', async () => {
    const project = await projectInfo(await makeProject({ 'package.json': BASE }));
    const used: readonly UsedImport[] = [
      { specifier: 'zod', production: true },
      { specifier: 'zod/v4', production: true },
    ];
    const plan = planDependencies(project, used, REGISTRY, { install: false });
    expect(zodChanges(plan)).toHaveLength(1);
  });

  it('[zod] zod declared in dependencies, devDependencies or peerDependencies is left alone', async () => {
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const manifest = JSON.stringify({ name: 'worker', [field]: { zod: '^4.0.0' } });
      const project = await projectInfo(await makeProject({ 'package.json': manifest }));
      const plan = planDependencies(project, SCHEMA_AND_ZOD, REGISTRY, { install: false });
      expect(zodChanges(plan), field).toEqual([]);
    }
  });

  it('[zod] zod imported only by test files goes to devDependencies', async () => {
    const project = await projectInfo(await makeProject({ 'package.json': BASE }));
    const used: readonly UsedImport[] = [{ specifier: 'zod/mini', production: false }];
    const plan = planDependencies(project, used, REGISTRY, { install: false });
    expect(zodChanges(plan)).toEqual([
      expect.objectContaining({ field: 'devDependencies', action: 'added' }),
    ]);
  });

  it('[zod] migrated code without any zod specifier adds no zod', async () => {
    const project = await projectInfo(await makeProject({ 'package.json': BASE }));
    const used: readonly UsedImport[] = [
      { specifier: '@better-effect/core', production: true },
      { specifier: 'zodiac', production: true },
      { specifier: '@acme/zod', production: true },
    ];
    const plan = planDependencies(project, used, REGISTRY, { install: false });
    expect(zodChanges(plan)).toEqual([]);
  });

  it('[zod] the import scan reports zod specifiers (static, dynamic, type-only) and ignores lookalikes', async () => {
    const dir = await makeProject({
      'package.json': BASE,
      'src/a.ts': "import * as z from 'zod/mini';\nexport const a = z.string();\n",
      'src/b.ts': "export const load = () => import('zod');\n",
      'src/c.ts':
        "import type { ZodMiniType } from 'zod/mini';\nimport { x } from 'zodiac';\nimport { y } from '@acme/zod';\n",
      'src/d.test.ts': "import * as z from 'zod/v4';\n",
    });
    const files = ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.test.ts'];
    const found = await usedImports(dir, files, realPorts);
    const bySpecifier = new Map(found.map((item) => [item.specifier, item.production]));
    expect(bySpecifier.get('zod/mini')).toBe(true);
    expect(bySpecifier.get('zod')).toBe(true);
    expect(bySpecifier.get('zod/v4')).toBe(false);
    expect(
      [...bySpecifier.keys()].filter((name) => name.includes('zodiac') || name.startsWith('@acme')),
    ).toEqual([]);
  });

  it('[zod] applying the plan writes zod and the outcome lists it as added with its version', async () => {
    const dir = await makeProject({ 'package.json': BASE });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, SCHEMA_AND_ZOD, REGISTRY, { install: false });
    const outcome = await applyDependencies(project, plan, realPorts);
    const written = JSON.parse(await readFileText(dir, 'package.json')) as {
      dependencies?: Record<string, string>;
    };
    const spec = written.dependencies?.['zod'] ?? '';
    expect(satisfiesPeer(spec)).toBe(true);
    expect(outcome.changes).toContainEqual({
      name: 'zod',
      field: 'dependencies',
      action: 'added',
      spec,
    });
  });
});
