import assert from 'node:assert/strict';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies, RELEASE_VERSIONS } from '../src/deps.ts';
import type { DepSource, UsedImport } from '../src/deps-types.ts';
import { usedImports } from '../src/upgrade/files.ts';
import { isManifest, readJSON } from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

type Fields = Readonly<Record<string, Readonly<Record<string, string>>>>;

const REGISTRY: DepSource = { kind: 'registry' };
const TEST_PACKAGE = '@better-effect/test';
const PRODUCTION_FILE = 'src/clock.ts';
const SPEC_FILE = 'src/clock.spec.ts';
const ALL_FILES = [PRODUCTION_FILE, SPEC_FILE];

function releaseSpec(): string {
  const version = RELEASE_VERSIONS[TEST_PACKAGE];
  assert(version !== undefined, `no release version for ${TEST_PACKAGE}`);
  return version;
}

function manifest(fields: Fields): string {
  return JSON.stringify({ name: 'router', version: '1.0.0', ...fields });
}

async function changesFor(productionText: string, changedFiles: readonly string[]) {
  const dir = await makeProject({
    'package.json': manifest({ dependencies: { [TEST_PACKAGE]: releaseSpec() } }),
    [PRODUCTION_FILE]: productionText,
    [SPEC_FILE]: `import { a } from '${TEST_PACKAGE}';\n`,
  });
  const used = await valueOfOp(usedImports(dir, changedFiles, realPorts));
  const projectImports = await valueOfOp(usedImports(dir, ALL_FILES, realPorts));
  const options = { install: false, projectImports };
  return planDependencies(await projectInfo(dir), used, REGISTRY, options).changes;
}

async function manifestAfter(fields: Fields, production: boolean) {
  const dir = await makeProject({ 'package.json': manifest(fields) });
  const project = await projectInfo(dir);
  const used: readonly UsedImport[] = [{ specifier: TEST_PACKAGE, production }];
  const plan = planDependencies(project, used, REGISTRY, { install: false });
  await valueOfOp(applyDependencies(project, plan, realPorts));
  return readJSON(await readFileText(dir, 'package.json'), isManifest, 'package.json');
}

afterAll(cleanupProjects);

describe('upgrade-test-package-devdep-edge', () => {
  it('[TPD-01] [regression] an unchanged production file that imports the package keeps it in dependencies', async () => {
    const changes = await changesFor(`import { a } from '${TEST_PACKAGE}';\n`, [SPEC_FILE]);
    expect(changes).toStrictEqual([]);
  });

  it('[TPD-02] [regression] a type-only import in a production file keeps the package in dependencies', async () => {
    const changes = await changesFor(`import type { A } from '${TEST_PACKAGE}';\n`, ALL_FILES);
    expect(changes).toStrictEqual([]);
  });

  it('[TPD-03] [regression] a dynamic import in a production file keeps the package in dependencies', async () => {
    const text = `export const load = () => import('${TEST_PACKAGE}');\n`;
    expect(await changesFor(text, ALL_FILES)).toStrictEqual([]);
  });

  it('[TPD-04] [regression] a subpath re-export in a production file keeps the package in dependencies', async () => {
    const changes = await changesFor(`export { a } from '${TEST_PACKAGE}/clock';\n`, ALL_FILES);
    expect(changes).toStrictEqual([]);
  });

  it('[TPD-05] [regression] a devDependency that production code imports moves to dependencies', async () => {
    const after = await manifestAfter(
      {
        dependencies: { hono: '^4.0.0' },
        devDependencies: { [TEST_PACKAGE]: releaseSpec(), typescript: '5.9.3' },
      },
      true,
    );
    expect(after.dependencies).toStrictEqual({ [TEST_PACKAGE]: releaseSpec(), hono: '^4.0.0' });
    expect(after.devDependencies).toStrictEqual({ typescript: '5.9.3' });
  });

  it('[TPD-06] [regression] a test-only package in both fields stays only in devDependencies', async () => {
    const entry = { [TEST_PACKAGE]: releaseSpec() };
    const after = await manifestAfter(
      { dependencies: { ...entry, hono: '^4.0.0' }, devDependencies: entry },
      false,
    );
    expect(after.dependencies).toStrictEqual({ hono: '^4.0.0' });
    expect(after.devDependencies).toStrictEqual(entry);
  });

  it('[TPD-07] [regression] the move keeps the version text of the project', async () => {
    const entry = { [TEST_PACKAGE]: 'workspace:*' };
    const after = await manifestAfter({ dependencies: { ...entry, hono: '^4.0.0' } }, false);
    expect(after.devDependencies).toStrictEqual(entry);
  });

  it('[TPD-08] [regression] moving the last dependency removes the empty dependencies field', async () => {
    const after = await manifestAfter({ dependencies: { [TEST_PACKAGE]: releaseSpec() } }, false);
    expect(after).not.toHaveProperty('dependencies');
    expect(after.devDependencies).toStrictEqual({ [TEST_PACKAGE]: releaseSpec() });
  });
});
