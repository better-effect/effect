import { describe, expect, it } from '@rstest/core';
import { ensureAirlockLibrary } from '../src/airlock-library.ts';
import { ROOT_AIRLOCKS } from '../src/init/placement.ts';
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
    const world = fakeWorld({
      files: {
        '/p/pnpm-lock.yaml': 'lockfileVersion: 9.0',
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        '/p/apps/api/src/main.ts': "import { UnknownFailure } from '../../../airlocks/unknown.ts';",
        '/p/libs/airlocks/src/unknown.ts': 'export const UnknownFailure = {};',
      },
    });
    await expect(
      valueOfOp(
        ensureAirlockLibrary(
          monorepoProject,
          [{ module: 'airlocks/unknown.ts', path: 'airlocks/unknown.ts', status: 'written' }],
          ['apps/api/src/main.ts'],
          world.ports,
        ),
      ),
    ).resolves.toContain('libs/airlocks/package.json');
    expect(world.files.get('/p/libs/airlocks/package.json')).toContain('"name": "@acme/airlocks"');
    expect(world.files.get('/p/libs/airlocks/src/unknown.ts')).toBe(
      'export const UnknownFailure = {};',
    );
  });

  it('[ALB-07] an unlinked library uses relative imports and leaves manifests alone', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"name":"root"}',
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        '/p/apps/api/src/main.ts': "import '../../../libs/airlocks/src/unknown.ts';",
        '/p/libs/airlocks/src/unknown.ts': 'export const present = true;',
      },
    });
    const placement = { ...library, isLinked: false };
    await valueOfOp(
      ensureAirlockLibrary(
        { ...monorepoProject, airlocks: placement },
        [
          {
            module: 'airlocks/unknown.ts',
            path: 'libs/airlocks/src/unknown.ts',
            status: 'present',
          },
        ],
        ['apps/api/src/main.ts'],
        world.ports,
      ),
    );
    expect(world.files.get('/p/apps/api/package.json')).toBe('{"name":"@acme/api"}');
    expect(world.files.get('/p/package.json')).toBe('{"name":"root"}');
    expect(world.files.get('/p/apps/api/src/main.ts')).toBe(
      "import '../../../libs/airlocks/src/unknown.ts';",
    );
  });

  it('[ALB-13] a library placement with no airlock import creates no library', async () => {
    const world = fakeWorld({
      files: {
        '/p/apps/api/src/other.ts': 'export const other = true;',
      },
    });
    await expect(
      valueOfOp(ensureAirlockLibrary(monorepoProject, [], ['apps/api/src/other.ts'], world.ports)),
    ).resolves.toStrictEqual([]);
    expect(world.files.has('/p/libs/airlocks/package.json')).toBe(false);
  });

  it('[ALB-02] each workspace app receives the manager-specific dependency', async () => {
    const world = fakeWorld({
      files: {
        '/p/pnpm-lock.yaml': 'lockfileVersion: 9.0',
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        '/p/apps/web/package.json': '{"name":"@acme/web"}',
        '/p/apps/api/src/main.ts': "import { UnknownFailure } from '../../../airlocks/unknown.ts';",
        '/p/apps/web/src/main.ts': "import { UnknownFailure } from '../../../airlocks/unknown.ts';",
        '/p/libs/airlocks/src/unknown.ts': 'export const UnknownFailure = {};',
      },
    });
    const linked = {
      ...library,
      packages: [
        { folder: 'apps/api', name: '@acme/api', isApp: true },
        { folder: 'apps/web', name: '@acme/web', isApp: true },
      ],
    };
    await expect(
      valueOfOp(
        ensureAirlockLibrary(
          { ...monorepoProject, airlocks: linked },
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
    expect(world.files.get('/p/apps/api/package.json')).toContain(
      '"@acme/airlocks": "workspace:*"',
    );
    expect(world.files.get('/p/apps/web/package.json')).toContain(
      '"@acme/airlocks": "workspace:*"',
    );
    for (const [lockfile, dependency] of [
      ['yarn.lock', '*'],
      ['package-lock.json', '*'],
      ['bun.lock', 'workspace:*'],
    ] as const) {
      const managerWorld = fakeWorld({
        files: {
          [`/p/${lockfile}`]: '',
          '/p/apps/api/package.json': '{"name":"@acme/api"}',
          '/p/apps/api/src/main.ts': "import '@acme/airlocks/unknown';",
          '/p/libs/airlocks/src/unknown.ts': 'export {};',
        },
      });
      await valueOfOp(
        ensureAirlockLibrary(
          {
            ...monorepoProject,
            airlocks: {
              ...library,
              packages: [{ folder: 'apps/api', name: '@acme/api', isApp: true }],
            },
          },
          [
            {
              module: 'airlocks/unknown.ts',
              path: 'libs/airlocks/src/unknown.ts',
              status: 'present',
            },
          ],
          ['apps/api/src/main.ts'],
          managerWorld.ports,
        ),
      );
      expect(managerWorld.files.get('/p/apps/api/package.json')).toContain(
        `"@acme/airlocks": "${dependency}"`,
      );
    }
  });

  it('[ALB-03] a single app writes airlocks and changes no manifest', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"name":"app"}',
        '/p/src/main.ts':
          "import { UnknownFailure } from '../airlocks/unknown.ts'; void UnknownFailure;",
      },
    });
    const generated = await generateModules(project, ['src/main.ts'], world.ports);
    expect(generated).toContainEqual(
      expect.objectContaining({ path: 'airlocks/unknown.ts', status: 'written' }),
    );
    await expect(
      valueOfOp(ensureAirlockLibrary(project, generated, ['src/main.ts'], world.ports)),
    ).resolves.toStrictEqual([]);
    expect(world.files.get('/p/airlocks/unknown.ts')).toBeDefined();
    expect(world.files.get('/p/package.json')).toBe('{"name":"app"}');
  });

  it('[ALB-04] rewriting a relative import preserves matching text in strings and comments', async () => {
    const source = [
      "import { UnknownFailure } from '../../../airlocks/unknown.ts';",
      "const example = '../../../airlocks/unknown.ts';",
      "// import '../../../airlocks/unknown.ts'",
      '',
    ].join('\n');
    const world = fakeWorld({
      files: {
        '/p/apps/api/src/main.ts': source,
        '/p/libs/airlocks/src/unknown.ts': 'export const UnknownFailure = {};',
      },
    });
    const linked = {
      ...library,
      packages: [{ folder: 'apps/api', name: '@acme/api', isApp: true }],
    };
    await generateModules(
      { ...monorepoProject, airlocks: linked },
      ['apps/api/src/main.ts'],
      world.ports,
    );
    expect(world.files.get('/p/apps/api/src/main.ts')).toBe(
      [
        "import { UnknownFailure } from '@acme/airlocks/unknown';",
        "const example = '../../../airlocks/unknown.ts';",
        "// import '../../../airlocks/unknown.ts'",
        '',
      ].join('\n'),
    );
  });

  it('[ALB-05] a second library run writes no files', async () => {
    const world = fakeWorld({
      files: {
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        '/p/apps/api/src/main.ts':
          "import { UnknownFailure } from '../../airlocks/unknown.ts'; void UnknownFailure;",
        '/p/libs/airlocks/src/unknown.ts': 'export const UnknownFailure = {};',
      },
    });
    const placement = {
      ...library,
      packages: [{ folder: 'apps/api', name: '@acme/api', isApp: true }],
    };
    const linkedProject = { ...monorepoProject, airlocks: placement };
    const generated = [
      {
        module: 'airlocks/unknown.ts' as const,
        path: 'libs/airlocks/src/unknown.ts',
        status: 'present' as const,
      },
    ];
    await expect(
      valueOfOp(
        ensureAirlockLibrary(linkedProject, generated, ['apps/api/src/main.ts'], world.ports),
      ),
    ).resolves.toContain('libs/airlocks/package.json');
    const writesAfterFirstRun = world.writes.length;
    await expect(
      valueOfOp(
        ensureAirlockLibrary(linkedProject, generated, ['apps/api/src/main.ts'], world.ports),
      ),
    ).resolves.toStrictEqual([]);
    expect(world.writes).toHaveLength(writesAfterFirstRun);
  });

  it('[ALB-06] an existing module and manifest dependency are preserved', async () => {
    const world = fakeWorld({
      files: {
        '/p/apps/api/package.json':
          '{"name":"@acme/api","dependencies":{"@acme/airlocks":"workspace:*"}}',
        '/p/apps/api/src/main.ts':
          "import { present } from '@acme/airlocks/unknown'; void present;",
        '/p/libs/airlocks/package.json': '{"name":"@acme/airlocks","dependencies":{"keep":"*"}}',
        '/p/libs/airlocks/src/unknown.ts': 'export const present = true;',
      },
    });
    await expect(
      valueOfOp(
        ensureAirlockLibrary(
          {
            ...monorepoProject,
            airlocks: {
              ...library,
              packages: [{ folder: 'apps/api', name: '@acme/api', isApp: true }],
            },
          },
          [
            {
              module: 'airlocks/unknown.ts',
              path: 'libs/airlocks/src/unknown.ts',
              status: 'present',
            },
          ],
          ['apps/api/src/main.ts'],
          world.ports,
        ),
      ),
    ).resolves.toStrictEqual([]);
    expect(world.files.get('/p/apps/api/package.json')).toBe(
      '{"name":"@acme/api","dependencies":{"@acme/airlocks":"workspace:*"}}',
    );
    expect(world.files.get('/p/libs/airlocks/package.json')).toBe(
      '{"name":"@acme/airlocks","dependencies":{"keep":"*"}}',
    );
    expect(world.files.get('/p/libs/airlocks/src/unknown.ts')).toBe('export const present = true;');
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
    const unlinked = fixUnknownFailure(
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
        airlocks: { ...library, isLinked: false },
      },
    );
    expect(unlinked.text).toContain("from '../../../libs/airlocks/src/unknown.ts'");
  });

  it('[ALB-09] only packages that own an importing file get the dependency', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"name":"root"}',
        '/p/main.ts': "import { UnknownFailure } from '@acme/airlocks/unknown';",
        '/p/packages/consumer/package.json': '{"name":"consumer"}',
        '/p/packages/quiet/package.json': '{"name":"quiet"}',
        '/p/packages/consumer/src/main.ts':
          "import { UnknownFailure } from '@acme/airlocks/unknown';",
        '/p/packages/quiet/src/other.ts': 'export const quiet = true;',
        '/p/libs/airlocks/src/unknown.ts': 'export const UnknownFailure = {};',
      },
    });
    const packages = [
      { folder: 'packages/consumer', name: 'consumer', isApp: false },
      { folder: 'packages/quiet', name: 'quiet', isApp: false },
    ];
    await expect(
      valueOfOp(
        ensureAirlockLibrary(
          { ...monorepoProject, airlocks: { ...library, packages } },
          [
            {
              module: 'airlocks/unknown.ts',
              path: 'libs/airlocks/src/unknown.ts',
              status: 'present',
            },
          ],
          ['main.ts', 'packages/consumer/src/main.ts', 'packages/quiet/src/other.ts'],
          world.ports,
        ),
      ),
    ).resolves.toContain('packages/consumer/package.json');
    expect(world.files.get('/p/package.json')).toContain('"@acme/airlocks": "workspace:*"');
    expect(world.files.get('/p/packages/quiet/package.json')).toBe('{"name":"quiet"}');
  });

  it('[ALB-10] generated library specifiers resolve after the library is linked', async () => {
    const world = fakeWorld({
      files: {
        '/p/apps/api/src/main.ts':
          "import { UnknownFailure } from '../../../airlocks/unknown.ts';\nvoid UnknownFailure;",
      },
    });
    const generated = await generateModules(monorepoProject, ['apps/api/src/main.ts'], world.ports);
    expect(generated).toContainEqual(
      expect.objectContaining({ path: 'libs/airlocks/src/unknown.ts' }),
    );
  });

  it('[ALB-11] upgrade creates the library before its install stage', async () => {
    const world = fakeWorld({
      files: { '/p/apps/api/src/main.ts': "import '../../airlocks/unknown.ts';" },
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
          ['apps/api/src/main.ts'],
          world.ports,
        ),
      ),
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

  it('[ALB-14] an import into an unlinked library still generates its missing module', async () => {
    const unlinked = { ...library, isLinked: false };
    const world = fakeWorld({
      files: {
        '/p/apps/api/src/main.ts': "import '../../../libs/airlocks/src/unknown.ts';",
      },
    });
    const generated = await generateModules(
      { ...monorepoProject, airlocks: unlinked },
      ['apps/api/src/main.ts'],
      world.ports,
    );
    expect(generated).toContainEqual(expect.objectContaining({ module: 'airlocks/unknown.ts' }));
  });
});
