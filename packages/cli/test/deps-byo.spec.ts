import { afterAll, describe, expect, it } from '@rstest/core';
import { planDependencies } from '../src/deps.ts';
import { ZOD_RANGE } from '../src/deps-types.ts';
import type { DependencyPlan, DepSource, UsedImport } from '../src/deps-types.ts';
import { cleanupProjects, makeProject, projectInfo } from './support/project.ts';

const REGISTRY: DepSource = { kind: 'registry' };
const MINI: UsedImport = { specifier: 'zod/mini', production: true };
const FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

const UNCHANGED = { packageJsonPath: 'package.json', changes: [], install: false };

const ADDED = {
  packageJsonPath: 'package.json',
  changes: [{ name: 'zod', field: 'dependencies', action: 'added', spec: ZOD_RANGE }],
  install: false,
};

const note = (range: string): string =>
  `deps: zod ${range} is kept, but the migrated schemas need zod ^4.1.0 (the peer range of \`@better-effect/schema\`); upgrade zod`;

const byo = (version: string) => [{ area: 'validator', name: 'zod', version }];

async function planned(
  manifest: Readonly<Record<string, unknown>>,
  used: readonly UsedImport[] = [MINI],
): Promise<DependencyPlan> {
  const dir = await makeProject({ 'package.json': '{}' });
  const project = await projectInfo(dir, { packageJSON: manifest });
  return planDependencies(project, used, REGISTRY, { install: false });
}

function changingManifest(reads: number) {
  let count = 0;
  const manifest = {
    get dependencies(): Readonly<Record<string, string>> {
      count += 1;
      const held: Record<string, string> = {};
      if (count <= reads) held['zod'] = '^3.25.0';
      return held;
    },
  };
  return { manifest, count: () => count };
}

afterAll(cleanupProjects);

describe('upgrade keeps a declared zod', () => {
  it('[BYD-01] records one entry for a range declared in any of the four fields, the first one winning @DL-509', async () => {
    const used: readonly UsedImport[] = [MINI, MINI, { specifier: 'zod', production: false }];
    for (const field of FIELDS) {
      expect(await planned({ [field]: { zod: '^3.25.0' } }, used), field).toStrictEqual({
        ...UNCHANGED,
        byo: byo('^3.25.0'),
        notes: [note('^3.25.0')],
      });
    }
    expect(
      await planned(
        { devDependencies: { zod: '^3.24.0' }, dependencies: { zod: '^3.25.0' } },
        used,
      ),
    ).toStrictEqual({ ...UNCHANGED, byo: byo('^3.25.0'), notes: [note('^3.25.0')] });
    expect(
      await planned(
        { optionalDependencies: { zod: '^4.0.0' }, peerDependencies: { zod: '^4.1.0' } },
        used,
      ),
    ).toStrictEqual({ ...UNCHANGED, byo: byo('^4.1.0') });
    expect(await planned({ dependencies: { zod: 'workspace:*' } }, used)).toStrictEqual({
      ...UNCHANGED,
      byo: byo('workspace:*'),
    });
  });

  it('[BYD-02] [regression] adds zod once and records nothing when no field declares it @DL-509', async () => {
    for (const manifest of [
      { name: 'app' },
      { overrides: { zod: '^3.25.0' } },
      { resolutions: { zod: '^3.25.0' } },
    ]) {
      expect(await planned(manifest, [MINI, MINI]), JSON.stringify(manifest)).toStrictEqual(ADDED);
    }
  });

  it('[BYD-03] [regression] leaves a declared zod alone when no migrated file imports it @DL-509', async () => {
    const manifest = { dependencies: { zod: '^3.25.0' } };
    expect(await planned(manifest, [])).toStrictEqual(UNCHANGED);
    expect(
      await planned(manifest, [
        { specifier: 'zodiac', production: true },
        { specifier: '@acme/zod', production: true },
      ]),
    ).toStrictEqual(UNCHANGED);
  });

  it('[BYD-04] records a zod below major 4 with its original range and keeps one warning @DL-509', async () => {
    expect(await planned({ dependencies: { zod: '~3.22.1' } }, [MINI, MINI])).toStrictEqual({
      ...UNCHANGED,
      byo: byo('~3.22.1'),
      notes: [note('~3.22.1')],
    });
    expect(await planned({ dependencies: { zod: '^4.0.0' } })).toStrictEqual({
      ...UNCHANGED,
      byo: byo('^4.0.0'),
    });
  });

  it('[BYD-05] [regression] adds zod when only valibot is declared @DL-509', async () => {
    expect(await planned({ dependencies: { valibot: '^1.0.0' } })).toStrictEqual(ADDED);
  });

  it('[BYD-06] [regression] treats a version that is no string or a malformed field as undeclared @DL-509', async () => {
    for (const manifest of [
      { dependencies: { zod: 3 } },
      { dependencies: { zod: null } },
      { dependencies: ['zod'] },
      { dependencies: null },
      { dependencies: 'zod' },
    ]) {
      expect(await planned(manifest), JSON.stringify(manifest)).toStrictEqual(ADDED);
    }
  });

  it('[BYD-07] decides between adding and keeping by the value that the zod scan reads @DL-509', async () => {
    const early = changingManifest(1);
    expect(await planned(early.manifest)).toStrictEqual(ADDED);
    expect(early.count()).toBe(3);
    const late = changingManifest(3);
    expect(await planned(late.manifest)).toStrictEqual({
      ...UNCHANGED,
      byo: byo('^3.25.0'),
      notes: [note('^3.25.0')],
    });
    expect(late.count()).toBe(3);
  });
});
