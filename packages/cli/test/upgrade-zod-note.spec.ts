import { afterAll, describe, expect, it } from '@rstest/core';
import { planDependencies } from '../src/deps.ts';
import type { DepSource, UsedImport } from '../src/deps-types.ts';
import { cleanupProjects, makeProject, projectInfo } from './support/project.ts';

const REGISTRY: DepSource = { kind: 'registry' };
const MINI: readonly UsedImport[] = [{ specifier: 'zod/mini', production: true }];

async function zodPlan(range: string) {
  const manifest = JSON.stringify({ name: 'worker', dependencies: { zod: range } });
  const project = await projectInfo(await makeProject({ 'package.json': manifest }));
  const plan = planDependencies(project, MINI, REGISTRY, { install: false });
  return {
    range,
    zodChanges: plan.changes.filter((change) => change.name === 'zod'),
    notes: plan.notes ?? [],
  };
}

afterAll(cleanupProjects);

describe('upgrade-zod-note', () => {
  it('[ZPEER-01] the note for zod ^3.25.0 names the needed range and the schema peer range as its source', async () => {
    const plan = await zodPlan('^3.25.0');
    expect(plan.notes).toStrictEqual([
      'deps: zod ^3.25.0 is kept, but the migrated schemas need zod ^4.1.0 (the peer range of `@better-effect/schema`); upgrade zod',
    ]);
  });

  it('[ZPEER-02] [regression] a zod range in major 4 is kept and gets no note', async () => {
    const plans = await Promise.all(
      ['^4.0.0', '^4.1.0', '^4.6.7'].map(async (range) => zodPlan(range)),
    );
    expect(plans).toStrictEqual([
      { range: '^4.0.0', zodChanges: [], notes: [] },
      { range: '^4.1.0', zodChanges: [], notes: [] },
      { range: '^4.6.7', zodChanges: [], notes: [] },
    ]);
  });
});
