import { mkdir, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ensureAirlockLibrary } from '../src/airlock-library.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { ROOT_AIRLOCKS } from '../src/init/placement.ts';
import { generateModules } from '../src/generate.ts';
import { fixUnknownFailure } from '../src/repair-fixes.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formattedArgs,
  formatterWorld,
  inSrc,
  record,
} from './support/upgrade-format.ts';
import type { StageChoices } from './support/upgrade-format.ts';
import type { ProjectInfo } from '../src/types.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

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

const apiApp = { folder: 'apps/api', name: '@acme/api', isApp: true };

const APP_MAIN = 'apps/api/src/main.ts';

const RELATIVE_IMPORT = "import { UnknownFailure } from '../../../airlocks/unknown.ts';";

const NAMED_IMPORT = "import { UnknownFailure } from '@acme/airlocks/unknown';";

function monorepoUpgradeWorld(log: string[], mainText: string): FakeWorld {
  const world = formatterWorld(log, ['oxfmt']);
  world.files.set(
    inSrc('package.json'),
    JSON.stringify({ name: '@acme/root', dependencies: { effect: '3.0.0' } }),
  );
  world.files.set(inSrc('pnpm-workspace.yaml'), "packages: ['apps/*', 'libs/*']\n");
  world.files.set(inSrc('apps/api/package.json'), '{"name":"@acme/api"}');
  world.files.set(inSrc(APP_MAIN), mainText);
  return world;
}

describe('airlock library', () => {
  it('[ALB-01] a generated airlock creates the library module and manifest', async () => {
    const world = fakeWorld({
      files: {
        '/p/pnpm-lock.yaml': 'lockfileVersion: 9.0',
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        '/p/apps/api/src/main.ts': RELATIVE_IMPORT,
      },
    });
    const linkedProject = { ...monorepoProject, airlocks: { ...library, packages: [apiApp] } };
    const generated = await generateModules(linkedProject, [APP_MAIN], world.ports);
    await expect(
      valueOfOp(ensureAirlockLibrary(linkedProject, generated, [APP_MAIN], world.ports)),
    ).resolves.toContain('libs/airlocks/package.json');
    expect(JSON.parse(world.files.get('/p/libs/airlocks/package.json') ?? 'null')).toStrictEqual({
      name: '@acme/airlocks',
      version: '0.0.0',
      private: true,
      type: 'module',
      exports: { './*': './src/*.ts' },
    });
    expect(world.files.get('/p/libs/airlocks/src/unknown.ts')).toContain('class UnknownFailure');
  });

  it('[ALB-07] an unlinked library uses relative imports and leaves manifests alone', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"name":"root"}',
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        '/p/apps/api/src/main.ts': "import '../../../airlocks/unknown.ts';",
        '/p/apps/api/src/other.ts': "import '../../../airlocks/unknown.js';",
      },
    });
    const unlinkedProject = {
      ...monorepoProject,
      airlocks: { ...library, isLinked: false, packages: [apiApp] },
    };
    const changed = [APP_MAIN, 'apps/api/src/other.ts'];
    const generated = await generateModules(unlinkedProject, changed, world.ports);
    await valueOfOp(ensureAirlockLibrary(unlinkedProject, generated, changed, world.ports));
    expect(world.files.get('/p/apps/api/src/main.ts')).toBe(
      "import '../../../libs/airlocks/src/unknown.ts';",
    );
    expect(world.files.get('/p/apps/api/src/other.ts')).toBe(
      "import '../../../libs/airlocks/src/unknown.js';",
    );
    expect(world.files.get('/p/apps/api/package.json')).toBe('{"name":"@acme/api"}');
    expect(world.files.get('/p/package.json')).toBe('{"name":"root"}');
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
        '/p/pnpm-lock.yaml': 'lockfileVersion: 9.0',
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

  it(
    '[ALB-10] the rewritten project type-checks with the library linked',
    async () => {
      const dir = await makeProject({
        'tsconfig.json': FIXTURE_TSCONFIG.replace('["src","airlocks","*.ts"]', '["apps","libs"]'),
        'package.json': '{"name":"@acme/root","type":"module"}',
        'apps/api/package.json': '{"name":"@acme/api","type":"module"}',
        [APP_MAIN]: `${RELATIVE_IMPORT}\n\nexport const failure = UnknownFailure;\n`,
      });
      const linkedProject = {
        ...monorepoProject,
        cwd: dir,
        airlocks: { ...library, packages: [apiApp] },
      };
      const generated = await generateModules(linkedProject, [APP_MAIN], realPorts);
      await valueOfOp(ensureAirlockLibrary(linkedProject, generated, [APP_MAIN], realPorts));
      await linkWorkspace(dir, ['core']);
      await mkdir(join(dir, 'node_modules', '@acme'), { recursive: true });
      await symlink(join(dir, 'libs', 'airlocks'), join(dir, 'node_modules', '@acme', 'airlocks'));
      expect(await readFileText(dir, APP_MAIN)).toContain("from '@acme/airlocks/unknown'");
      const ran = await realPorts.exec.run(
        process.execPath,
        [tscPath, '--noEmit', '-p', 'tsconfig.json'],
        dir,
      );
      expect({ code: ran.code, output: ran.stdout + ran.stderr }).toStrictEqual({
        code: 0,
        output: '',
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[ALB-11] upgrade on a pnpm monorepo writes the library before the install', async () => {
    const log: string[] = [];
    const world = monorepoUpgradeWorld(log, `${RELATIVE_IMPORT}\nvoid UnknownFailure;\n`);
    const choices: StageChoices = { codemodChanged: [APP_MAIN], generated: [], install: INSTALLED };
    const readyAtInstall: boolean[] = [];
    const stages: Partial<UpgradeStages> = {
      ...fakeStages(log, { findings: 0 }, choices),
      generate: generateModules,
      applyDependencies: async () => {
        const app = world.files.get(inSrc('apps/api/package.json')) ?? '';
        readyAtInstall.push(
          world.files.has(inSrc('libs/airlocks/package.json')) && app.includes('@acme/airlocks'),
        );
        return Promise.resolve(INSTALLED);
      },
    };
    await expect(valueOfOp(upgrade({ ...FAKE_BASE, stages }, world.ports))).resolves.toBe(
      ExitCode.OK,
    );
    expect(readyAtInstall).toStrictEqual([true]);
    expect(formattedArgs(world).flat()).toEqual(
      expect.arrayContaining([
        inSrc('apps/api/package.json'),
        inSrc('libs/airlocks/package.json'),
        inSrc('libs/airlocks/src/unknown.ts'),
      ]),
    );
    expect(world.files.get(inSrc('be-migration/report.json'))).toContain(
      'libs/airlocks/src/unknown.ts',
    );
    expect(record(world).notes.join('\n')).not.toContain('to link @acme/airlocks');
  });

  it('[ALB-12] a first airlock after repair adds the install note', async () => {
    const log: string[] = [];
    const world = monorepoUpgradeWorld(log, 'export const before = true;\n');
    const choices: StageChoices = { codemodChanged: [], generated: [], install: INSTALLED };
    const stages: Partial<UpgradeStages> = {
      ...fakeStages(log, { findings: 0 }, choices),
      generate: generateModules,
      repair: async () => {
        await world.ports.fs.writeText(inSrc(APP_MAIN), `${NAMED_IMPORT}\nvoid UnknownFailure;\n`);
        return {
          rounds: 1,
          changedFiles: [APP_MAIN],
          remaining: [],
          unknownFailureSites: [{ file: APP_MAIN, line: 1 }],
          exitCode: 0,
        };
      },
    };
    await expect(valueOfOp(upgrade({ ...FAKE_BASE, stages }, world.ports))).resolves.toBe(
      ExitCode.OK,
    );
    expect(world.files.has(inSrc('libs/airlocks/src/unknown.ts'))).toBe(true);
    expect(record(world).notes).toContain(
      'init: run the package manager install to link @acme/airlocks',
    );
  });

  it('[ALB-14] an import of a library module, by name or by path, generates it there', async () => {
    const cases = [
      { airlocks: { ...library, packages: [apiApp] }, source: NAMED_IMPORT },
      {
        airlocks: { ...library, isLinked: false, packages: [apiApp] },
        source: "import '../../../libs/airlocks/src/unknown.ts';",
      },
    ];
    for (const testCase of cases) {
      const world = fakeWorld({ files: { '/p/apps/api/src/main.ts': testCase.source } });
      await generateModules(
        { ...monorepoProject, airlocks: testCase.airlocks },
        [APP_MAIN],
        world.ports,
      );
      expect(world.files.has('/p/libs/airlocks/src/unknown.ts')).toBe(true);
      expect(world.files.has('/p/airlocks/unknown.ts')).toBe(false);
    }
  });
});
