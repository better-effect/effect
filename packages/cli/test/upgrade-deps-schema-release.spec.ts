/*
Feature: a schema import resolves to a release version (T-1595)
  Scenario: an import of @better-effect/schema is planned
    Given migrated code that imports @better-effect/schema and zod/mini
    When the plan is made from the registry
    Then @better-effect/schema is added at the same version as @better-effect/core
    And zod is added once
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { RELEASE_VERSIONS, planDependencies } from '../src/deps.ts';
import { cleanupProjects, makeProject, projectInfo } from './support/project.ts';

afterAll(cleanupProjects);

describe('upgrade-deps-schema-release', () => {
  it('[schema] a schema import is planned at the release version, with zod', async () => {
    const project = await projectInfo(
      await makeProject({ 'package.json': JSON.stringify({ name: 'w' }) }),
    );
    const plan = planDependencies(
      project,
      [
        { specifier: '@better-effect/schema', production: true },
        { specifier: 'zod/mini', production: true },
      ],
      { kind: 'registry' },
      { install: false },
    );
    expect(plan.changes).toContainEqual({
      name: '@better-effect/schema',
      field: 'dependencies',
      action: 'added',
      spec: RELEASE_VERSIONS['@better-effect/core'],
    });
    expect(plan.changes.filter((change) => change.name === 'zod')).toHaveLength(1);
  });
});
