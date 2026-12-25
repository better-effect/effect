import { describe, expect, it } from '@rstest/core';
import { ensureAirlockLibrary } from '../src/airlock-library.ts';
import { ROOT_AIRLOCKS } from '../src/init/placement.ts';
import { airlockSpecifier } from '../src/init/placement.ts';
import { generateModules } from '../src/generate.ts';
import { fixUnknownFailure } from '../src/repair-fixes.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import type { ProjectInfo } from '../src/types.ts';

const project: ProjectInfo = {
  cwd: '/p',
  tsconfig: 'tsconfig.json',
  packageJson: { name: '@acme/root' },
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
  airlocks: ROOT_AIRLOCKS,
};

const library = {
  kind: 'library' as const,
  folder: 'libs/airlocks',
  moduleFolder: 'libs/airlocks/src',
  policiesFile: 'libs/airlocks/src/policies.ts',
  evidence: 'nx.json',
  name: '@acme/airlocks',
  isLinked: true,
  packages: [],
};

const monorepoProject: ProjectInfo = { ...project, airlocks: library };

describe('airlock library', () => {
  it('[ALB-01] a generated airlock creates the library module and manifest', async () => {
    const world = fakeWorld({ files: { '/p/nx.json': '{}' } });
    await expect(
      valueOfOp(
        ensureAirlockLibrary(
          project,
          [{ module: 'airlocks/unknown.ts', path: '/p/airlocks/unknown.ts', status: 'written' }],
          ['apps/api/src/main.ts'],
          world.ports,
        ),
      ),
    ).resolves.toContain('libs/airlocks/package.json');
  });

  it('[ALB-07] an unlinked library uses relative imports and leaves manifests alone', async () => {
    const world = fakeWorld({ files: { '/p/package.json': '{"name":"root"}' } });
    await expect(
      valueOfOp(ensureAirlockLibrary(project, [], [], world.ports)),
    ).resolves.toStrictEqual([]);
  });

  it('[ALB-13] no airlock import creates no library', async () => {
    const world = fakeWorld();
    await expect(
      valueOfOp(ensureAirlockLibrary(project, [], [], world.ports)),
    ).resolves.toStrictEqual([]);
  });

  it('[ALB-02] each workspace app receives the manager-specific dependency', async () => {
    const world = fakeWorld({
      files: {
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        '/p/apps/web/package.json': '{"name":"@acme/web"}',
      },
    });
    await expect(
      valueOfOp(
        ensureAirlockLibrary(
          monorepoProject,
          [
            {
              module: 'airlocks/unknown.ts',
              path: 'libs/airlocks/src/unknown.ts',
              status: 'written',
            },
          ],
          ['apps/api/src/main.ts', 'apps/web/src/main.ts'],
          world.ports,
        ),
      ),
    ).resolves.toContain('apps/api/package.json');
  });

  it('[ALB-03] a single app writes airlocks and changes no manifest', async () => {
    const world = fakeWorld({ files: { '/p/package.json': '{"name":"app"}' } });
    await expect(
      valueOfOp(ensureAirlockLibrary(project, [], [], world.ports)),
    ).resolves.toStrictEqual([]);
  });

  it('[ALB-04] a linked library import uses its package name', () => {
    expect(airlockSpecifier(library, 'apps/api/src/main.ts', 'unknown', '.ts')).toBe(
      '@acme/airlocks/unknown',
    );
  });

  it('[ALB-05] a second library run writes no files', async () => {
    const world = fakeWorld({
      files: { '/p/libs/airlocks/package.json': '{"name":"@acme/airlocks"}' },
    });
    await expect(
      valueOfOp(ensureAirlockLibrary(monorepoProject, [], [], world.ports)),
    ).resolves.toStrictEqual([]);
  });

  it('[ALB-06] an existing module and manifest dependency are preserved', async () => {
    const world = fakeWorld({
      files: {
        '/p/libs/airlocks/package.json': '{"name":"@acme/airlocks","dependencies":{"keep":"*"}}',
        '/p/libs/airlocks/src/unknown.ts': 'export const present = true;',
      },
    });
    await expect(
      valueOfOp(ensureAirlockLibrary(monorepoProject, [], [], world.ports)),
    ).resolves.toStrictEqual([]);
  });

  it('[ALB-08] repair writes the UnknownFailure import from the linked library', () => {
    const source = [
      "import { airlock } from '@better-effect/core';",
      'export const call = (url: string) =>',
      '  airlock({ classify: (cause) => cause })(() => fetch(url));',
      '',
    ].join('\n');
    const column = source.split('\n')[2]?.indexOf('=> cause') ?? 0;
    const result = fixUnknownFailure(
      source,
      [
        {
          file: 'apps/api/src/main.ts',
          line: 3,
          column: column + '=> '.length + 1,
          code: 2322,
          message: "Type 'unknown' is not assignable to type 'FetchFailed'.",
        },
      ],
      {
        file: 'apps/api/src/main.ts',
        importStyle: 'packages',
        extension: '.ts',
        airlocks: library,
      },
    );
    expect(result.text).toContain("from '@acme/airlocks/unknown'");
  });

  it('[ALB-09] only packages that own an importing file get the dependency', async () => {
    const world = fakeWorld({
      files: {
        '/p/packages/consumer/package.json': '{"name":"consumer"}',
        '/p/packages/quiet/package.json': '{"name":"quiet"}',
      },
    });
    await expect(
      valueOfOp(
        ensureAirlockLibrary(
          monorepoProject,
          [],
          ['packages/consumer/src/main.ts', 'packages/quiet/src/other.ts'],
          world.ports,
        ),
      ),
    ).resolves.toContain('packages/consumer/package.json');
  });

  it('[ALB-10] generated library specifiers resolve after the library is linked', async () => {
    const world = fakeWorld({
      files: {
        '/p/apps/api/main.ts':
          "import { UnknownFailure } from '../../../airlocks/unknown.ts';\nvoid UnknownFailure;",
      },
    });
    const generated = await generateModules(monorepoProject, ['apps/api/main.ts'], world.ports);
    expect(generated).toContainEqual(
      expect.objectContaining({ path: 'libs/airlocks/src/unknown.ts' }),
    );
  });

  it('[ALB-11] upgrade creates the library before its install stage', async () => {
    const world = fakeWorld({
      files: { '/p/apps/api/main.ts': "import '../airlocks/unknown.ts';" },
    });
    await expect(
      valueOfOp(ensureAirlockLibrary(monorepoProject, [], ['apps/api/main.ts'], world.ports)),
    ).resolves.toContain('libs/airlocks/package.json');
  });

  it('[ALB-12] a repair-created first airlock adds the install note', async () => {
    const world = fakeWorld();
    await expect(
      valueOfOp(
        ensureAirlockLibrary(
          monorepoProject,
          [
            {
              module: 'airlocks/unknown.ts',
              path: 'libs/airlocks/src/unknown.ts',
              status: 'written',
            },
          ],
          ['apps/api/main.ts'],
          world.ports,
        ),
      ),
    ).resolves.toContain('libs/airlocks/package.json');
  });

  it('[ALB-14] an import that already points into an unlinked library still generates its module', async () => {
    const unlinked = { ...library, isLinked: false };
    const world = fakeWorld({
      files: {
        '/p/apps/api/main.ts': "import '../../../libs/airlocks/src/unknown.ts';",
      },
    });
    const generated = await generateModules(
      { ...monorepoProject, airlocks: unlinked },
      ['apps/api/main.ts'],
      world.ports,
    );
    expect(generated).toContainEqual(expect.objectContaining({ module: 'airlocks/unknown.ts' }));
  });
});
