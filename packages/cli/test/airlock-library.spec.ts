import { mkdir, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ensureAirlockLibrary } from '../src/airlock-library.ts';
import { applyDependencies } from '../src/deps.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { generateModules } from '../src/generate.ts';
import type { Ports } from '../src/ports.ts';
import { fixUnknownFailure } from '../src/repair-fixes.ts';
import { repairLoop } from '../src/repair.ts';
import type { ProjectInfo } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { hasFields, isStringList, readJson } from './support/json-read.ts';
import { valueOfOp, valuedOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { diagnostic, locate, scriptedTsc } from './support/repair-fixtures.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formattedArgs,
  formatterWorld,
  inSrc,
  record,
} from './support/upgrade-format.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const project: ProjectInfo = {
  cwd: '/p',
  tsconfig: 'tsconfig.json',
  packageJSON: { name: '@acme/root' },
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const WORKSPACE_FILE = "packages: ['apps/*', 'libs/*']\n";

const LINKED_WORLD = {
  '/p/pnpm-workspace.yaml': WORKSPACE_FILE,
  '/p/apps/api/package.json': '{"name":"@acme/api"}',
};

const UNLINKED_WORLD = {
  '/p/nx.json': '{}',
  '/p/apps/api/package.json': '{"name":"@acme/api"}',
};

const LIBRARY_MANIFEST = {
  name: '@acme/airlocks',
  version: '0.0.0',
  private: true,
  type: 'module',
  exports: { './*': './src/*.ts' },
};

const library = {
  kind: 'library' as const,
  folder: 'libs/airlocks',
  moduleFolder: 'libs/airlocks/src',
  policiesFile: 'libs/airlocks/src/policies.ts',
  evidence: 'pnpm-workspace.yaml',
  name: '@acme/airlocks',
  isLinked: true,
  packages: [],
};

const APP_MAIN = 'apps/api/src/main.ts';

const RELATIVE_IMPORT = "import { UnknownFailure } from '../../../airlocks/unknown.ts';";

const NAMED_IMPORT = "import { UnknownFailure } from '@acme/airlocks/unknown';";

const CLASSIFY_SOURCE = [
  "import { airlock } from '@better-effect/core';",
  'export const call = (url: string) =>',
  '  airlock({ classify: (cause) => cause })(() => fetch(url));',
  '',
].join('\n');

const WORKSPACE_TSCONFIG = FIXTURE_TSCONFIG.replace('["src","airlocks","*.ts"]', '["apps","libs"]');

const isUpgradeReport = hasFields({ generated: hasFields({ airlocks: isStringList }) });

async function generateLibrary(
  target: ProjectInfo,
  changed: readonly string[],
  ports: Ports,
): Promise<readonly string[]> {
  const generated = await generateModules(target, changed, ports);
  return valueOfOp(ensureAirlockLibrary(target, generated, changed, ports));
}

function monorepoUpgradeWorld(log: string[], mainText: string): FakeWorld {
  const world = formatterWorld(log, ['oxfmt']);
  world.files.set(
    inSrc('package.json'),
    JSON.stringify({ name: '@acme/root', dependencies: { effect: '3.0.0' } }),
  );
  world.files.set(inSrc('pnpm-workspace.yaml'), WORKSPACE_FILE);
  world.files.set(inSrc('apps/api/package.json'), '{"name":"@acme/api"}');
  world.files.set(inSrc(APP_MAIN), mainText);
  return world;
}

interface InstallState {
  readonly hasManifest: boolean;
  readonly hasModule: boolean;
  readonly isListedByApp: boolean;
}

function installPorts(world: FakeWorld, installs: InstallState[]): Ports {
  return {
    ...world.ports,
    exec: {
      run: async (command, args, cwd) => {
        if (command !== 'pnpm' || !args.includes('install')) {
          return world.ports.exec.run(command, args, cwd);
        }
        const app = world.files.get(inSrc('apps/api/package.json')) ?? '';
        installs.push({
          hasManifest: world.files.has(inSrc('libs/airlocks/package.json')),
          hasModule: world.files.has(inSrc('libs/airlocks/src/unknown.ts')),
          isListedByApp: app.includes('"@acme/airlocks": "workspace:*"'),
        });
        return Promise.resolve({ code: 0, stdout: '', stderr: '' });
      },
    },
  };
}

function installingStages(
  log: string[],
  codemodChanged: readonly string[],
): Partial<UpgradeStages> {
  return {
    ...fakeStages(log, { findings: 0 }, { codemodChanged, generated: [], install: INSTALLED }),
    generate: generateModules,
    planDependencies: (...args) => ({
      packageJsonPath: 'package.json',
      changes: [],
      install: args[3]?.install ?? true,
    }),
    applyDependencies: valuedOp(applyDependencies),
  };
}

describe('airlock library', () => {
  it('[ALB-01] a generated airlock creates the library module and manifest', async () => {
    const world = fakeWorld({ files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: RELATIVE_IMPORT } });
    await expect(generateLibrary(project, [APP_MAIN], world.ports)).resolves.toContain(
      'libs/airlocks/package.json',
    );
    expect(JSON.parse(world.files.get('/p/libs/airlocks/package.json') ?? 'null')).toStrictEqual(
      LIBRARY_MANIFEST,
    );
    const text = world.files.get('/p/libs/airlocks/src/unknown.ts') ?? '';
    expect(text.split('\n')[0]).toBe(
      `// better-effect template airlocks/unknown.ts ${CLI_VERSION}`,
    );
    expect(text).toContain('class UnknownFailure');
  });

  it('[ALB-02] each app gets the dependency in the form of its package manager', async () => {
    const workspace: ProjectInfo = {
      ...project,
      packageJSON: { name: '@acme/root', workspaces: ['apps/*', 'libs/*'] },
    };
    for (const [lockfile, dependency] of [
      ['pnpm-lock.yaml', 'workspace:*'],
      ['bun.lock', 'workspace:*'],
      ['yarn.lock', '*'],
      ['package-lock.json', '*'],
    ] as const) {
      const world = fakeWorld({
        files: {
          [`/p/${lockfile}`]: '',
          '/p/apps/api/package.json': '{"name":"@acme/api"}',
          '/p/apps/web/package.json': '{"name":"@acme/web"}',
          [`/p/${APP_MAIN}`]: RELATIVE_IMPORT,
        },
      });
      const written = await generateLibrary(workspace, [APP_MAIN], world.ports);
      expect(written).toStrictEqual(
        expect.arrayContaining(['apps/api/package.json', 'apps/web/package.json']),
      );
      for (const app of ['api', 'web']) {
        const manifest = world.files.get(`/p/apps/${app}/package.json`) ?? 'null';
        expect(JSON.parse(manifest), lockfile).toStrictEqual({
          name: `@acme/${app}`,
          dependencies: { '@acme/airlocks': dependency },
        });
      }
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
    const rest = [
      "const example = '../../../airlocks/unknown.ts';",
      "// import '../../../airlocks/unknown.ts'",
      '',
    ];
    const world = fakeWorld({
      files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: [RELATIVE_IMPORT, ...rest].join('\n') },
    });
    await generateModules(project, [APP_MAIN], world.ports);
    expect(world.files.get(`/p/${APP_MAIN}`)).toBe([NAMED_IMPORT, ...rest].join('\n'));
  });

  it('[ALB-05] a second run writes no files', async () => {
    const world = fakeWorld({ files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: RELATIVE_IMPORT } });
    await expect(generateLibrary(project, [APP_MAIN], world.ports)).resolves.toContain(
      'libs/airlocks/package.json',
    );
    const filesAfterFirstRun = new Map(world.files);
    const writesAfterFirstRun = world.writes.length;
    await expect(generateLibrary(project, [APP_MAIN], world.ports)).resolves.toStrictEqual([]);
    expect(world.writes).toHaveLength(writesAfterFirstRun);
    expect(world.files).toStrictEqual(filesAfterFirstRun);
  });

  it('[ALB-06] an existing library manifest, module and dependency entry are kept', async () => {
    const files = {
      ...LINKED_WORLD,
      '/p/apps/api/package.json':
        '{"name":"@acme/api","devDependencies":{"@acme/airlocks":"workspace:^"}}',
      [`/p/${APP_MAIN}`]: "import { present } from '@acme/airlocks/unknown'; void present;",
      '/p/libs/airlocks/package.json': '{"name":"@acme/airlocks","dependencies":{"keep":"*"}}',
      '/p/libs/airlocks/src/unknown.ts': 'export const present = true;',
    };
    const world = fakeWorld({ files });
    await expect(generateLibrary(project, [APP_MAIN], world.ports)).resolves.toStrictEqual([]);
    expect(Object.fromEntries(world.files)).toStrictEqual(files);
  });

  it('[ALB-07] a library that is not linked gets its manifest, relative imports and no dependency', async () => {
    const other = 'apps/api/src/other.ts';
    const world = fakeWorld({
      files: {
        ...UNLINKED_WORLD,
        '/p/package.json': '{"name":"@acme/root"}',
        [`/p/${APP_MAIN}`]: "import '../../../airlocks/unknown.ts';",
        [`/p/${other}`]: "import '../../../airlocks/unknown.js';",
      },
    });
    await expect(generateLibrary(project, [APP_MAIN, other], world.ports)).resolves.toStrictEqual([
      'libs/airlocks/package.json',
    ]);
    expect(JSON.parse(world.files.get('/p/libs/airlocks/package.json') ?? 'null')).toStrictEqual(
      LIBRARY_MANIFEST,
    );
    expect(world.files.has('/p/libs/airlocks/src/unknown.ts')).toBe(true);
    expect(world.files.get(`/p/${APP_MAIN}`)).toBe(
      "import '../../../libs/airlocks/src/unknown.ts';",
    );
    expect(world.files.get(`/p/${other}`)).toBe("import '../../../libs/airlocks/src/unknown.js';");
    expect(world.files.get('/p/apps/api/package.json')).toBe('{"name":"@acme/api"}');
    expect(world.files.get('/p/package.json')).toBe('{"name":"@acme/root"}');
  });

  it('[ALB-08] fixUnknownFailure imports from the library, by name when it is linked and else by path', () => {
    const at = locate(CLASSIFY_SOURCE, '=> cause');
    const found = [
      {
        file: APP_MAIN,
        line: at.line,
        column: at.column + '=> '.length,
        code: 2322,
        message: "Type 'unknown' is not assignable to type 'FetchFailed'.",
      },
    ];
    const context = {
      file: APP_MAIN,
      importStyle: 'packages',
      extension: '.ts',
      airlocks: library,
    } as const;
    const linked = fixUnknownFailure(CLASSIFY_SOURCE, found, context);
    expect(linked.text).toContain("from '@acme/airlocks/unknown'");
    const unlinked = fixUnknownFailure(CLASSIFY_SOURCE, found, {
      ...context,
      airlocks: { ...library, isLinked: false },
    });
    expect(unlinked.text).toContain("from '../../../libs/airlocks/src/unknown.ts'");
  });

  it('[ALB-09] a package that is no app and the root get the dependency only when they own an importer', async () => {
    const consumer = 'packages/consumer/src/main.ts';
    const quiet = 'packages/quiet/src/other.ts';
    const world = fakeWorld({
      files: {
        '/p/pnpm-lock.yaml': 'lockfileVersion: 9.0',
        '/p/pnpm-workspace.yaml': "packages: ['libs/*', 'packages/*']\n",
        '/p/package.json': '{"name":"@acme/root"}',
        '/p/main.ts': NAMED_IMPORT,
        '/p/packages/consumer/package.json': '{"name":"consumer"}',
        '/p/packages/quiet/package.json': '{"name":"quiet"}',
        [`/p/${consumer}`]: NAMED_IMPORT,
        [`/p/${quiet}`]: 'export const quiet = true;',
      },
    });
    await expect(
      generateLibrary(project, ['main.ts', consumer, quiet], world.ports),
    ).resolves.toStrictEqual(
      expect.arrayContaining(['package.json', 'packages/consumer/package.json']),
    );
    for (const manifest of ['/p/package.json', '/p/packages/consumer/package.json']) {
      expect(world.files.get(manifest)).toContain('"@acme/airlocks": "workspace:*"');
    }
    expect(world.files.get('/p/packages/quiet/package.json')).toBe('{"name":"quiet"}');
  });

  it(
    '[ALB-10] the rewritten project type-checks with the library linked',
    async () => {
      const dir = await makeProject({
        'tsconfig.json': WORKSPACE_TSCONFIG,
        'package.json': '{"name":"@acme/root","type":"module"}',
        'pnpm-workspace.yaml': WORKSPACE_FILE,
        'apps/api/package.json': '{"name":"@acme/api","type":"module"}',
        [APP_MAIN]: `${RELATIVE_IMPORT}\n\nexport const failure = UnknownFailure;\n`,
      });
      await generateLibrary(await projectInfo(dir), [APP_MAIN], realPorts);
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
    const installs: InstallState[] = [];
    const options = { ...FAKE_BASE, install: true, stages: installingStages(log, [APP_MAIN]) };
    await expect(valueOfOp(upgrade(options, installPorts(world, installs)))).resolves.toBe(
      ExitCode.OK,
    );
    expect(installs).toStrictEqual([{ hasManifest: true, hasModule: true, isListedByApp: true }]);
    expect(formattedArgs(world).flat()).toStrictEqual(
      expect.arrayContaining([
        inSrc('apps/api/package.json'),
        inSrc('libs/airlocks/package.json'),
        inSrc('libs/airlocks/src/unknown.ts'),
      ]),
    );
    const report = readJson(
      world.files.get(inSrc('be-migration/report.json')) ?? 'null',
      isUpgradeReport,
      'report.json',
    );
    expect(report.generated.airlocks).toStrictEqual(['libs/airlocks/src/unknown.ts']);
    expect(record(world).notes.join('\n')).not.toContain('to link @acme/airlocks');
  });

  it('[ALB-12] a first airlock after repair adds the install note', async () => {
    const log: string[] = [];
    const world = monorepoUpgradeWorld(log, 'export const before = true;\n');
    const installs: InstallState[] = [];
    const stages: Partial<UpgradeStages> = {
      ...installingStages(log, []),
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
    await expect(
      valueOfOp(upgrade({ ...FAKE_BASE, install: true, stages }, installPorts(world, installs))),
    ).resolves.toBe(ExitCode.OK);
    expect(installs).toStrictEqual([
      { hasManifest: false, hasModule: false, isListedByApp: false },
    ]);
    expect(world.files.has(inSrc('libs/airlocks/src/unknown.ts'))).toBe(true);
    expect(record(world).notes).toContain(
      'init: run the package manager install to link @acme/airlocks',
    );
  });

  it('[ALB-13] no airlock import creates no library', async () => {
    const world = fakeWorld({
      files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: 'export const other = true;' },
    });
    await expect(generateLibrary(project, [APP_MAIN], world.ports)).resolves.toStrictEqual([]);
    expect(world.writes).toStrictEqual([]);
  });

  it('[ALB-14] an import of a library module, by name or by path, generates it there', async () => {
    const cases = [
      { files: LINKED_WORLD, source: NAMED_IMPORT },
      { files: UNLINKED_WORLD, source: "import '../../../libs/airlocks/src/unknown.ts';" },
    ];
    for (const { files, source } of cases) {
      const world = fakeWorld({ files: { ...files, [`/p/${APP_MAIN}`]: source } });
      await generateModules(project, [APP_MAIN], world.ports);
      expect(world.files.has('/p/libs/airlocks/src/unknown.ts')).toBe(true);
      expect(world.files.has('/p/airlocks/unknown.ts')).toBe(false);
      expect(world.files.get(`/p/${APP_MAIN}`)).toBe(source);
    }
  });

  it('[ALB-15] repairLoop in a monorepo imports UnknownFailure from the library', async () => {
    const dir = await makeProject({
      'tsconfig.json': WORKSPACE_TSCONFIG,
      'package.json': '{"name":"@acme/root"}',
      'pnpm-workspace.yaml': WORKSPACE_FILE,
      'apps/api/package.json': '{"name":"@acme/api"}',
      [APP_MAIN]: CLASSIFY_SOURCE,
    });
    const at = locate(CLASSIFY_SOURCE, '=> cause');
    const out = diagnostic(
      APP_MAIN,
      { line: at.line, column: at.column + '=> '.length },
      2322,
      "Type 'unknown' is not assignable to type 'FetchFailed'.",
    );
    const { ports } = scriptedTsc([out, '']);
    const result = await valueOfOp(repairLoop(await projectInfo(dir), ports));
    expect(result.unknownFailureSites).toStrictEqual([{ file: APP_MAIN, line: 3 }]);
    expect(await readFileText(dir, APP_MAIN)).toContain("from '@acme/airlocks/unknown'");
  });

  it('[ALB-16] a literal app gets the dependency even without a changed importer', async () => {
    for (const changed of [[], ['apps/web/src/main.ts']]) {
      const world = fakeWorld({
        files: {
          '/p/package.json': '{"name":"@acme/root"}',
          '/p/pnpm-lock.yaml': '',
          '/p/pnpm-workspace.yaml': 'packages:\n- apps/web\n# shared\n- libs/*/\n',
          '/p/apps/web/package.json': '{"name":"web"}',
          '/p/apps/web/src/main.ts': NAMED_IMPORT,
        },
      });
      const generated = [
        {
          module: 'airlocks/unknown.ts',
          path: 'libs/airlocks/src/unknown.ts',
          status: 'written',
        },
      ] as const;
      await expect(
        valueOfOp(ensureAirlockLibrary(project, generated, changed, world.ports)),
      ).resolves.toStrictEqual(['apps/web/package.json', 'libs/airlocks/package.json']);
      expect(JSON.parse(world.files.get('/p/apps/web/package.json') ?? 'null')).toStrictEqual({
        name: 'web',
        dependencies: { '@acme/airlocks': 'workspace:*' },
      });
      expect(world.files.get('/p/package.json')).toBe('{"name":"@acme/root"}');
      await expect(
        valueOfOp(ensureAirlockLibrary(project, generated, changed, world.ports)),
      ).resolves.toStrictEqual([]);
    }
  });

  it('[ALB-17] an existing library below apps never depends on itself', async () => {
    const saved = '{"name":"@team/doors"}';
    const world = fakeWorld({
      files: {
        '/p/pnpm-workspace.yaml': "packages: ['apps/**']",
        '/p/apps/team/airlocks/package.json': saved,
        '/p/apps/team/web/package.json': '{"name":"web"}',
      },
    });
    const generated = [
      {
        module: 'airlocks/unknown.ts',
        path: 'apps/team/airlocks/src/unknown.ts',
        status: 'written',
      },
    ] as const;
    await expect(
      valueOfOp(ensureAirlockLibrary(project, generated, [], world.ports)),
    ).resolves.toStrictEqual(['apps/team/web/package.json']);
    expect(world.files.get('/p/apps/team/airlocks/package.json')).toBe(saved);
    expect(JSON.parse(world.files.get('/p/apps/team/web/package.json') ?? 'null')).toStrictEqual({
      name: 'web',
      dependencies: { '@team/doors': '*' },
    });
  });
});
