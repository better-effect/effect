import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies } from '../src/deps.ts';
import type { DepSource, UsedImport } from '../src/deps-types.ts';
import { usedImports } from '../src/upgrade/files.ts';
import { ZOD_RANGE } from '../src/deps-types.ts';
import { isManifest, readJSON } from './support/json-read.ts';
import { containing } from './support/matchers.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const REGISTRY: DepSource = { kind: 'registry' };
const BASE = JSON.stringify({ name: 'worker', version: '1.0.0', dependencies: { hono: '^4.0.0' } });
const SCHEMA_AND_ZOD: readonly UsedImport[] = [
  { specifier: '@better-effect/core', production: true },
  { specifier: '@better-effect/core', production: true },
  { specifier: 'zod/mini', production: true },
];
const ZOD_3_NOTE =
  'deps: zod ^3.x is kept, but the migrated schemas need zod ^4.1.0 (the peer range of `@better-effect/schema`); upgrade zod';

async function scanned(source: string): Promise<readonly UsedImport[]> {
  const dir = await makeProject({ 'package.json': BASE, 'src/a.ts': source });
  return valueOfOp(usedImports(dir, ['src/a.ts'], realPorts));
}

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
      expect(zodChanges(plan), field).toStrictEqual([]);
    }
  });

  it('[zod] zod imported only by test files goes to devDependencies', async () => {
    const project = await projectInfo(await makeProject({ 'package.json': BASE }));
    const used: readonly UsedImport[] = [{ specifier: 'zod/mini', production: false }];
    const plan = planDependencies(project, used, REGISTRY, { install: false });
    expect(zodChanges(plan)).toStrictEqual([
      containing({ field: 'devDependencies', action: 'added' }),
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
    expect(zodChanges(plan)).toStrictEqual([]);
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
    const found = await valueOfOp(usedImports(dir, files, realPorts));
    const bySpecifier = new Map(found.map((item) => [item.specifier, item.production]));
    expect(bySpecifier.get('zod/mini')).toBe(true);
    expect(bySpecifier.get('zod')).toBe(true);
    expect(bySpecifier.get('zod/v4')).toBe(false);
    expect(
      [...bySpecifier.keys()].filter((name) => name.includes('zodiac') || name.startsWith('@acme')),
    ).toStrictEqual([]);
  });

  it('[zod] applying the plan writes zod and the outcome lists it as added with its version', async () => {
    const dir = await makeProject({ 'package.json': BASE });
    const project = await projectInfo(dir);
    const plan = planDependencies(project, SCHEMA_AND_ZOD, REGISTRY, { install: false });
    const outcome = await valueOfOp(applyDependencies(project, plan, realPorts));
    const written = readJSON(await readFileText(dir, 'package.json'), isManifest, 'package.json');
    const spec = written.dependencies?.['zod'] ?? '';
    expect(satisfiesPeer(spec)).toBe(true);
    expect(outcome.changes).toContainEqual({
      name: 'zod',
      field: 'dependencies',
      action: 'added',
      spec,
    });
  });

  it('[ZP-518-1] [regression] zod in optionalDependencies is left alone without a note', async () => {
    const manifest = JSON.stringify({ name: 'worker', optionalDependencies: { zod: '^4.0.0' } });
    const project = await projectInfo(await makeProject({ 'package.json': manifest }));
    const plan = planDependencies(project, SCHEMA_AND_ZOD, REGISTRY, { install: false });
    expect(zodChanges(plan)).toStrictEqual([]);
    expect(plan.notes).toBeUndefined();
  });

  it('[ZP-518-2] [regression] zod ^3.x is kept and the plan holds one note about it', async () => {
    const manifest = JSON.stringify({ name: 'worker', dependencies: { zod: '^3.x' } });
    const project = await projectInfo(await makeProject({ 'package.json': manifest }));
    const plan = planDependencies(project, SCHEMA_AND_ZOD, REGISTRY, { install: false });
    expect(zodChanges(plan)).toStrictEqual([]);
    expect(plan.notes).toStrictEqual([ZOD_3_NOTE]);
  });

  it('[ZP-518-4] [regression] the kit style adds zod and no kit package for zod alone', async () => {
    const project = await projectInfo(await makeProject({ 'package.json': BASE }), {
      importStyle: 'kit',
    });
    const used: readonly UsedImport[] = [{ specifier: 'zod/mini', production: true }];
    const plan = planDependencies(project, used, REGISTRY, { install: false });
    expect(plan.changes).toStrictEqual([
      { name: 'zod', field: 'dependencies', action: 'added', spec: ZOD_RANGE },
    ]);
  });

  it('[ZP-518-5] [regression] the import scan reports star, named and type-only re-exports', async () => {
    const found = await scanned(
      "export * from '@better-effect/wire';\nexport { string } from 'zod/mini';\nexport type { ZodType } from 'zod/v4';\n",
    );
    expect(found).toStrictEqual([
      { specifier: '@better-effect/wire', production: true },
      { specifier: 'zod/mini', production: true },
      { specifier: 'zod/v4', production: true },
    ]);
  });

  it('[ZP-518-6] the import scan reports namespace re-exports @DL-104', async () => {
    const found = await scanned(
      "export * as schemas from 'zod/mini';\nexport * as core from '@better-effect/core';\n",
    );
    expect(found).toStrictEqual([
      { specifier: 'zod/mini', production: true },
      { specifier: '@better-effect/core', production: true },
    ]);
  });

  it('[ZP-518-7] [regression] the import scan reports require and import-require specifiers', async () => {
    const found = await scanned("const z = require('zod');\nimport mini = require('zod/mini');\n");
    expect(found).toStrictEqual([
      { specifier: 'zod', production: true },
      { specifier: 'zod/mini', production: true },
    ]);
  });

  it('[ZP-518-8] [regression] zod-to-json-schema is not reported by the scan and adds no zod', async () => {
    const found = await scanned(
      "import { zodToJsonSchema } from 'zod-to-json-schema';\nimport { wire } from '@better-effect/wire';\n",
    );
    expect(found).toStrictEqual([{ specifier: '@better-effect/wire', production: true }]);
    const project = await projectInfo(await makeProject({ 'package.json': BASE }));
    const used: readonly UsedImport[] = [{ specifier: 'zod-to-json-schema', production: true }];
    const plan = planDependencies(project, used, REGISTRY, { install: false });
    expect(plan.changes).toStrictEqual([]);
  });

  it('[ZP-518-9] [regression] a namespace re-export in a comment or a template string is not reported', async () => {
    const found = await scanned(
      "// export * as a from 'zod/mini';\nexport const code = `\nexport * as b from 'zod/v4';\n`;\nexport * from '@better-effect/wire';\n",
    );
    expect(found).toStrictEqual([{ specifier: '@better-effect/wire', production: true }]);
  });
});
