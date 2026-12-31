import { mkdir, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ScriptTarget, transpileModule } from 'typescript';
import { writeManifest } from '../src/deps-manifest.ts';
import { ensureAirlockLibrary } from '../src/airlock-library.ts';
import { applyDependencies } from '../src/deps.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import type { Ports } from '../src/ports.ts';
import { readAirlockPlacement } from '../src/init/placement.ts';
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

function libraryWorld(
  log: string[],
  consumer: Readonly<Record<string, Readonly<Record<string, string>>>>,
): FakeWorld {
  const world = monorepoUpgradeWorld(log, 'export const before = true;\n');
  world.files.set(inSrc('pnpm-workspace.yaml'), "packages: ['apps/*', 'libs/*', 'packages/*']\n");
  world.files.set(
    inSrc('apps/api/package.json'),
    '{"name":"@acme/api","dependencies":{"@acme/airlocks":"workspace:*"}}',
  );
  world.files.set(inSrc('libs/airlocks/package.json'), JSON.stringify(LIBRARY_MANIFEST));
  for (const name of ['consumer', 'worker']) {
    world.files.set(
      inSrc(`packages/${name}/package.json`),
      JSON.stringify({ name: `@acme/${name}`, ...consumer }),
    );
  }
  return world;
}

async function notesAfterRepair(
  log: string[],
  world: FakeWorld,
  edits: Readonly<Record<string, string>>,
): Promise<readonly string[]> {
  const stages: Partial<UpgradeStages> = {
    ...installingStages(log, []),
    repair: async () => {
      for (const [file, text] of Object.entries(edits)) {
        await world.ports.fs.writeText(inSrc(file), text);
      }
      return {
        rounds: 1,
        changedFiles: Object.keys(edits),
        remaining: [],
        unknownFailureSites: Object.keys(edits).map((file) => ({ file, line: 1 })),
        exitCode: 0,
      };
    },
  };
  await expect(
    valueOfOp(upgrade({ ...FAKE_BASE, install: true, stages }, installPorts(world, []))),
  ).resolves.toBe(ExitCode.OK);
  return record(world).notes.filter((note) => note.includes('package manager install'));
}

function expectParseable(source: string): void {
  const result = transpileModule(source, {
    fileName: APP_MAIN,
    reportDiagnostics: true,
    compilerOptions: { target: ScriptTarget.ES2022 },
  });
  expect(result.diagnostics).toStrictEqual([]);
}

function racingPorts(world: FakeWorld, target: string): Ports {
  const { fs } = world.ports;
  return {
    ...world.ports,
    fs: {
      ...fs,
      exists: async (path) => {
        const present = await fs.exists(path);
        if (!present && path === target) world.files.set(path, 'user text');
        return present;
      },
      createText: async (path, content) => {
        if (world.files.has(path)) {
          return Promise.reject(Object.assign(new Error('already exists'), { code: 'EEXIST' }));
        }
        return fs.writeText(path, content);
      },
    },
  };
}

describe('airlock library', () => {
  it('[ALB-01] [regression] a generated airlock creates the library module and manifest', async () => {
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

  it('[ALB-02] [regression] each app gets the dependency in the form of its package manager', async () => {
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

  it('[ALB-03] [regression] a single app writes airlocks and changes no manifest', async () => {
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

  it('[ALB-04] [regression] rewriting a relative import preserves matching text in strings and comments', async () => {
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

  it('[ALB-05] [regression] a second run writes no files', async () => {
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

  it('[ALB-06] [regression] an existing library manifest, module and dependency entry are kept', async () => {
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

  it('[ALB-07] [regression] a library that is not linked gets its manifest, relative imports and no dependency', async () => {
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

  it('[ALB-08] [regression] fixUnknownFailure imports from the library, by name when it is linked and else by path', () => {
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

  it('[ALB-09] [regression] a package that is no app and the root get the dependency only when they own an importer', async () => {
    const consumer = 'packages/consumer/src/main.ts';
    const quiet = 'packages/quiet/src/other.ts';
    const world = fakeWorld({
      files: {
        '/p/pnpm-lock.yaml': 'lockfileVersion: 9.0',
        '/p/pnpm-workspace.yaml': "packages: ['apps/*', 'libs/*', 'packages/*']\n",
        '/p/package.json': '{"name":"@acme/root"}',
        '/p/apps/web/package.json': '{"name":"web"}',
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
      expect.arrayContaining([
        'package.json',
        'packages/consumer/package.json',
        'apps/web/package.json',
      ]),
    );
    for (const [manifest, name] of [
      ['/p/package.json', '@acme/root'],
      ['/p/packages/consumer/package.json', 'consumer'],
      ['/p/apps/web/package.json', 'web'],
    ] as const) {
      expect(JSON.parse(world.files.get(manifest) ?? 'null'), manifest).toStrictEqual({
        name,
        dependencies: { '@acme/airlocks': 'workspace:*' },
      });
      expect(world.files.get(manifest)).toContain('"@acme/airlocks": "workspace:*"');
    }
    expect(world.files.get('/p/packages/quiet/package.json')).toBe('{"name":"quiet"}');
  });

  it('[ALB-4477-1] [regression] a second generation keeps a custom-named library and a user edit', async () => {
    const libraryManifest = '{"name":"@team/doors","private":true}';
    const modulePath = '/p/tools/airlocks/src/unknown.ts';
    const world = fakeWorld({
      files: {
        '/p/pnpm-lock.yaml': 'lockfileVersion: 9.0',
        '/p/pnpm-workspace.yaml': "packages: ['apps/*', 'libs/*', 'tools/*']\n",
        '/p/package.json': '{"name":"@acme/root"}',
        '/p/tools/airlocks/package.json': libraryManifest,
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        [`/p/${APP_MAIN}`]: RELATIVE_IMPORT,
      },
    });
    const unknownModule = { module: 'airlocks/unknown.ts', path: 'tools/airlocks/src/unknown.ts' };
    const generated = await generateModules(project, [APP_MAIN], world.ports);
    expect(generated).toStrictEqual([{ ...unknownModule, status: 'written' }]);
    await expect(
      valueOfOp(ensureAirlockLibrary(project, generated, [APP_MAIN], world.ports)),
    ).resolves.toStrictEqual(['apps/api/package.json']);
    expect(world.files.get('/p/tools/airlocks/package.json')).toBe(libraryManifest);
    expect(world.files.get(`/p/${APP_MAIN}`)).toBe(
      "import { UnknownFailure } from '@team/doors/unknown';",
    );
    expect(world.files.get(modulePath)).toContain('class UnknownFailure');
    expect(JSON.parse(world.files.get('/p/apps/api/package.json') ?? 'null')).toStrictEqual({
      name: '@acme/api',
      dependencies: { '@team/doors': 'workspace:*' },
    });

    world.files.set(modulePath, `${world.files.get(modulePath) ?? ''}// kept by the user\n`);
    const edited = new Map(world.files);
    const writesBefore = world.writes.length;
    await expect(
      valueOfOp(readAirlockPlacement('/p', project.packageJSON, world.ports)),
    ).resolves.toMatchObject({
      kind: 'library',
      folder: 'tools/airlocks',
      name: '@team/doors',
      isLinked: true,
    });
    const again = await generateModules(project, [APP_MAIN], world.ports);
    expect(again).toStrictEqual([{ ...unknownModule, status: 'present' }]);
    await expect(
      valueOfOp(ensureAirlockLibrary(project, again, [APP_MAIN], world.ports)),
    ).resolves.toStrictEqual([]);
    expect(world.files).toStrictEqual(edited);
    expect(world.writes).toHaveLength(writesBefore);
  });

  it(
    '[ALB-10] [regression] the rewritten project type-checks with the library linked',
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

  it('[ALB-11] [regression] upgrade on a pnpm monorepo writes the library before the install', async () => {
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

  it('[ALB-12] [regression] a first airlock after repair adds the install note', async () => {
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
    expect(
      JSON.parse(world.files.get(inSrc('libs/airlocks/package.json')) ?? 'null'),
    ).toStrictEqual(LIBRARY_MANIFEST);
    expect(JSON.parse(world.files.get(inSrc('apps/api/package.json')) ?? 'null')).toStrictEqual({
      name: '@acme/api',
      dependencies: { '@acme/airlocks': 'workspace:*' },
    });
  });

  it('[ALB-13] [regression] no airlock import creates no library', async () => {
    const world = fakeWorld({
      files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: 'export const other = true;' },
    });
    await expect(generateLibrary(project, [APP_MAIN], world.ports)).resolves.toStrictEqual([]);
    expect(world.writes).toStrictEqual([]);
  });

  it('[ALB-14] [regression] an import of a library module, by name or by path, generates it there', async () => {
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

  it('[ALB-15] [regression] repairLoop in a monorepo imports UnknownFailure from the library', async () => {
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

  it('[ALB-16] [regression] a literal app gets the dependency even without a changed importer', async () => {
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

  it('[ALB-17] [regression] an existing library below apps never depends on itself', async () => {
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

describe('airlock library edge cases', () => {
  it('[ALB-18] unrelated spellings, computed expressions and local loaders are inert', async () => {
    const literal = "'../../../airlocks/unknown.ts'";
    const call = `require(${literal})`;
    for (const source of [
      `declare module ${literal} { export const id: string; }`,
      "import 'airlocks/unknown';",
      "import 'libs/airlocks/src/unknown';",
      "import '../../../@acme/airlocks/unknown';",
      "import '@else/airlocks/unknown';",
      `client.${call}`,
      `client?.${call}`,
      `client['require'](${literal})`,
      `function use(require) { return ${call} }`,
      `const require = loader; ${call}`,
      `if (flag) { var require = loader; } ${call}`,
      `enum require { one } ${call}`,
      `namespace require { export const id = 1 } ${call}`,
      `import(${literal} + '.map')`,
      'import("")',
      'import(path)',
      `const alias = require; alias(${literal})`,
      `const s = ${literal}; // ${call}`,
      'void require; typeof require; other = require; export { require };',
      `use(require); new require(${literal});`,
    ]) {
      const world = fakeWorld({ files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: source } });
      expect(await generateLibrary(project, [APP_MAIN], world.ports), source).toStrictEqual([]);
      expect(world.writes, source).toStrictEqual([]);
    }
    const app = fakeWorld({ files: { [`/p/${APP_MAIN}`]: "import 'airlocks/unknown';" } });
    expect(await generateModules(project, [APP_MAIN], app.ports)).toStrictEqual([]);
    expect(app.writes).toStrictEqual([]);
  });

  it('[ALB-19] raw token spans preserve delimiters, comments and repeated references', async () => {
    const path = '../../../airlocks/unknown.ts';
    const name = '@acme/airlocks/unknown';
    const refs = [
      "import/* gap */{ A, B as C } from 'PATH';",
      "import * as ns from 'PATH';",
      'import type { T } from "PATH";',
      "export type { T as U } from 'PATH';",
      "import { promises } from 'node:fs';",
      "export * from 'PATH';",
      "type Q = typeof import('PATH').A;",
      "type R = import('PATH').T;",
      'interface Base extends ns.A {}',
      'class Child extends ns.A implements T {}',
      'type Union = (T | C) & { x?: ns.A };',
      "import fs = require('PATH');",
      "const value = require('PATH');",
      "void [import('PATH'), import(('PATH'))];",
      "void import(('PATH' as const)! satisfies string);",
      'void import(`PATH`);',
      "void import('PATH').then(() => import('PATH'));",
      "import '@acme/airlocks/unknown';",
    ].join('\r\n');
    const before = `import '../../../airlocks/unk\\u006eown.ts';\r\n${refs.replaceAll('PATH', path)}`;
    const after = `import '@acme/airlocks/unknown';\r\n${refs.replaceAll('PATH', name)}`;
    const world = fakeWorld({ files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: before } });
    await generateLibrary(project, [APP_MAIN], world.ports);
    expect(world.files.get(`/p/${APP_MAIN}`)).toBe(after);
    expectParseable(after);
    const writes = [...world.writes];
    await generateLibrary(project, [APP_MAIN], world.ports);
    expect(world.writes).toStrictEqual(writes);
  });

  it('[ALB-20] an unrelated named call cannot add a root dependency', async () => {
    const world = fakeWorld({
      files: {
        ...LINKED_WORLD,
        [`/p/${APP_MAIN}`]: RELATIVE_IMPORT,
        '/p/package.json': '{}',
        '/p/start.ts': "client.require('@acme/airlocks/unknown');",
      },
    });
    await generateLibrary(project, [APP_MAIN, 'start.ts'], world.ports);
    expect(world.files.get('/p/package.json')).toBe('{}');
  });

  it('[ALB-21] unlinked paths are encoded for the original delimiter and for repair', async () => {
    for (const [parent, quote, encoded] of [
      ['team`s', '`', 'team\\`s'],
      ["team's", "'", "team\\'s"],
      ['the "team"', '"', 'the \\"team\\"'],
    ] as const) {
      const workspaces = [`${parent}/*`, `!${parent}/airlocks`];
      const target = { ...project, packageJSON: { name: '@acme/root', workspaces } };
      const statement = (path: string): string =>
        quote === '`' ? `void import(${quote}${path}${quote});` : `import ${quote}${path}${quote};`;
      const source = statement('../../../airlocks/unknown.ts');
      expectParseable(source);
      const world = fakeWorld({ files: { [`/p/${APP_MAIN}`]: source } });
      await generateLibrary(target, [APP_MAIN], world.ports);
      const expected = statement(`../../../${encoded}/airlocks/src/unknown.ts`);
      expect(world.files.get(`/p/${APP_MAIN}`)).toBe(expected);
      expectParseable(expected);
      const writes = [...world.writes];
      await generateLibrary(target, [APP_MAIN], world.ports);
      expect(world.writes).toStrictEqual(writes);
    }
    const at = locate(CLASSIFY_SOURCE, '=> cause');
    const fixed = fixUnknownFailure(
      CLASSIFY_SOURCE,
      [
        {
          file: APP_MAIN,
          line: at.line,
          column: at.column + 3,
          code: 2322,
          message: "Type 'unknown' is not assignable to type 'FetchFailed'.",
        },
      ],
      {
        file: APP_MAIN,
        importStyle: 'packages',
        extension: '.ts',
        airlocks: { ...library, isLinked: false, moduleFolder: "team's/airlocks/src" },
      },
    );
    expectParseable(fixed.text ?? '');
    expect(fixed.text).toContain("from '../../../team\\'s/airlocks/src/unknown.ts';");
  });

  it('[ALB-22] invalid dependency maps leave the entire app manifest untouched', async () => {
    const path = '/p/apps/api/package.json';
    for (const field of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ]) {
      for (const value of [['keep'], 'keep', null]) {
        const original = JSON.stringify({ [field]: value });
        const world = fakeWorld({
          files: { ...LINKED_WORLD, [path]: original, [`/p/${APP_MAIN}`]: RELATIVE_IMPORT },
        });
        const changed = await generateLibrary(project, [APP_MAIN], world.ports);
        expect(changed).not.toContain('apps/api/package.json');
        expect(world.files.get(path)).toBe(original);
      }
    }
  });

  it('[ALB-23] an addition preserves unrelated empty overrides', async () => {
    const path = '/p/apps/api/package.json';
    const original = { name: 'api', pnpm: { overrides: {} }, scripts: { test: 'test' } };
    const world = fakeWorld({
      files: {
        ...LINKED_WORLD,
        [path]: JSON.stringify(original),
        '/p/pnpm-lock.yaml': '',
        [`/p/${APP_MAIN}`]: RELATIVE_IMPORT,
      },
    });
    await generateLibrary(project, [APP_MAIN], world.ports);
    expect(JSON.parse(world.files.get(path) ?? 'null')).toStrictEqual({
      ...original,
      dependencies: { '@acme/airlocks': 'workspace:*' },
    });
  });

  it('[ALB-24] reject redirects before any create or importer edit', async () => {
    for (const dir of ['/p/libs', '/p/libs/airlocks', '/p/libs/airlocks/src']) {
      const world = fakeWorld({
        files: {
          ...LINKED_WORLD,
          [`/p/${APP_MAIN}`]: RELATIVE_IMPORT,
          [`${dir}/keep`]: 'user text',
        },
      });
      const ports: Ports = {
        ...world.ports,
        fs: {
          ...world.ports.fs,
          realpath: async (path) => Promise.resolve(path === dir ? '/outside' : path),
        },
      };
      await expect(generateLibrary(project, [APP_MAIN], ports)).rejects.toThrow();
      expect(world.writes).toStrictEqual([]);
      expect(world.files.get(`/p/${APP_MAIN}`)).toBe(RELATIVE_IMPORT);
      if (dir.endsWith('/src')) continue;
      await expect(
        valueOfOp(
          ensureAirlockLibrary(
            project,
            [
              {
                module: 'airlocks/unknown.ts',
                path: 'libs/airlocks/src/unknown.ts',
                status: 'present',
              },
            ],
            [APP_MAIN],
            ports,
          ),
        ),
      ).rejects.toThrow();
      expect(world.writes).toStrictEqual([]);
    }
  });

  it('[ALB-25] a concurrent module survives and is reported as present', async () => {
    const target = '/p/libs/airlocks/src/unknown.ts';
    const world = fakeWorld({ files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: RELATIVE_IMPORT } });
    const ports = racingPorts(world, target);
    const result = await generateModules(project, [APP_MAIN], ports);
    expect(world.files.get(target)).toBe('user text');
    expect(result).toStrictEqual([
      { module: 'airlocks/unknown.ts', path: target.slice(3), status: 'present' },
    ]);
    expect(await generateModules(project, [APP_MAIN], ports)).toStrictEqual(result);
    expect(world.writes).not.toContain(target);
  });

  it('[ALB-26] a concurrent manifest stops linking and survives the retry', async () => {
    const target = '/p/libs/airlocks/package.json';
    const world = fakeWorld({ files: { ...LINKED_WORLD, [`/p/${APP_MAIN}`]: RELATIVE_IMPORT } });
    const ports = racingPorts(world, target);
    const generated = await generateModules(project, [APP_MAIN], ports);
    await expect(
      valueOfOp(ensureAirlockLibrary(project, generated, [APP_MAIN], ports)),
    ).rejects.toThrow();
    expect(world.files.get(target)).toBe('user text');
    expect(
      await valueOfOp(ensureAirlockLibrary(project, generated, [APP_MAIN], ports)),
    ).toStrictEqual([]);
    expect(world.files.get('/p/apps/api/package.json')).toBe(
      LINKED_WORLD['/p/apps/api/package.json'],
    );
    expect(world.writes).not.toContain(target);
  });

  it('[ALB-27] only a real override removal prunes the empty holder', async () => {
    const path = '/p/package.json';
    for (const [overrides, expected] of [
      [{}, { pnpm: { overrides: {} } }],
      [{ effect: '1' }, {}],
      [{ effect: '1', other: '2' }, { pnpm: { overrides: { other: '2' } } }],
    ] as const) {
      const original = { pnpm: { overrides } };
      const text = JSON.stringify(original);
      const world = fakeWorld({ files: { [path]: text } });
      await valueOfOp(
        writeManifest(
          path,
          text,
          original,
          {
            packageJsonPath: 'package.json',
            changes: [{ name: 'effect', field: 'pnpm.overrides', action: 'removed', spec: '1' }],
            install: false,
          },
          world.ports,
        ),
      );
      expect(JSON.parse(world.files.get(path) ?? 'null')).toStrictEqual(expected);
    }
  });

  it('[ALB-28] existing invalid package names preserve bytes and use relative imports', async () => {
    for (const name of ['..', '.hidden', '_hidden']) {
      const path = '/p/libs/airlocks/package.json';
      const original = JSON.stringify({ name });
      const world = fakeWorld({
        files: { ...LINKED_WORLD, [path]: original, [`/p/${APP_MAIN}`]: RELATIVE_IMPORT },
      });
      expect(await generateLibrary(project, [APP_MAIN], world.ports)).toStrictEqual([]);
      expect(world.files.get(path)).toBe(original);
      expect(world.files.get(`/p/${APP_MAIN}`)).toBe(
        "import { UnknownFailure } from '../../../libs/airlocks/src/unknown.ts';",
      );
      expect(world.files.get('/p/apps/api/package.json')).toBe(
        LINKED_WORLD['/p/apps/api/package.json'],
      );
    }
  });

  it('[ALB-29] a dangling parent or a rejected create stops before import edits', async () => {
    for (const { dangling, files, expected } of [
      { dangling: true, files: UNLINKED_WORLD, expected: [] },
      { dangling: false, files: LINKED_WORLD, expected: ['/p/libs/airlocks/src/unknown.ts'] },
    ]) {
      const world = fakeWorld({ files: { ...files, [`/p/${APP_MAIN}`]: RELATIVE_IMPORT } });
      const attempts: string[] = [];
      const ports: Ports = {
        ...world.ports,
        fs: {
          ...world.ports.fs,
          realpath: async (path) =>
            dangling && path === '/p/libs'
              ? Promise.reject(Object.assign(new Error('dangling'), { code: 'ENOENT' }))
              : Promise.resolve(path),
          entryExists: async (path) => Promise.resolve(path === '/p/libs'),
          createText: async (path, text) => {
            attempts.push(path);
            return dangling
              ? world.ports.fs.writeText(path, text)
              : Promise.reject(Object.assign(new Error('denied'), { code: 'EACCES' }));
          },
        },
      };
      await expect(generateLibrary(project, [APP_MAIN], ports)).rejects.toThrow();
      expect(attempts).toStrictEqual(expected);
      expect(world.writes).toStrictEqual([]);
      expect(world.files.get(`/p/${APP_MAIN}`)).toBe(RELATIVE_IMPORT);
      expect(await generateLibrary(project, [APP_MAIN], world.ports)).toContain(
        'libs/airlocks/package.json',
      );
    }
  });

  describe('generated helper and library imports', () => {
    it('[ALB-30] linked event-log imports the library and the root keeps its dependency on retry', async () => {
      const world = fakeWorld({
        files: {
          ...LINKED_WORLD,
          '/p/package.json': '{}',
          '/p/pnpm-lock.yaml': '',
          [`/p/${APP_MAIN}`]: "import '../../../src/migrated/event-log.ts';",
        },
      });
      const run = async (): Promise<readonly string[]> =>
        generateLibrary(project, [APP_MAIN], world.ports);
      expect(await run()).toContain('package.json');
      const helper = '/p/src/migrated/event-log.ts';
      const text = world.files.get(helper);
      expect(text).toContain("import type { DatabaseFailure } from '@acme/airlocks/sql-failures';");
      expect(text).not.toContain('../../airlocks/');
      expect(world.files.has('/p/libs/airlocks/src/sql-failures.ts')).toBe(true);
      expect(world.files.has('/p/airlocks/sql-failures.ts')).toBe(false);
      for (const path of ['/p/package.json', '/p/apps/api/package.json']) {
        expect(world.files.get(path)).toContain('"@acme/airlocks": "workspace:*"');
      }
      const writes = [...world.writes];
      expect(await run()).toStrictEqual([]);
      expect(world.writes).toStrictEqual(writes);
      world.files.set('/p/package.json', '{}');
      expect(await run()).toStrictEqual(['package.json']);
      expect(JSON.parse(world.files.get('/p/package.json') ?? 'null')).toStrictEqual({
        dependencies: { '@acme/airlocks': 'workspace:*' },
      });
      expect(world.files.get(helper)).toBe(text);
      expect(world.writes.filter((path) => path === helper)).toHaveLength(1);
    });

    it('[ALB-31] unlinked event-log reaches the library from the helper folder', async () => {
      for (const extension of ['.ts', '.js', ''] as const) {
        const world = fakeWorld({
          files: {
            ...UNLINKED_WORLD,
            '/p/package.json': '{}',
            [`/p/${APP_MAIN}`]: "import '../../../src/migrated/event-log.ts';",
          },
        });
        const target = { ...project, extension };
        await generateLibrary(target, [APP_MAIN], world.ports);
        expect(world.files.get('/p/src/migrated/event-log.ts')).toContain(
          `import type { DatabaseFailure } from '../../libs/airlocks/src/sql-failures${extension}';`,
        );
        expect(world.files.has('/p/libs/airlocks/src/sql-failures.ts')).toBe(true);
        expect(world.files.has('/p/airlocks/sql-failures.ts')).toBe(false);
        expect(world.files.get('/p/package.json')).toBe('{}');
        expect(world.files.get('/p/apps/api/package.json')).toBe(
          UNLINKED_WORLD['/p/apps/api/package.json'],
        );
        const writes = [...world.writes];
        expect(await generateLibrary(target, [APP_MAIN], world.ports)).toStrictEqual([]);
        expect(world.writes).toStrictEqual(writes);
      }
    });

    it('[ALB-32] [regression] a single app retains the complete event-log template', async () => {
      const world = fakeWorld({
        files: {
          '/p/package.json': '{}',
          '/p/start.ts': "import './src/migrated/event-log.ts';",
        },
      });
      expect(await generateLibrary(project, ['start.ts'], world.ports)).toStrictEqual([]);
      const text = world.files.get('/p/src/migrated/event-log.ts');
      expect(text).toBe(TEMPLATES['src/migrated/event-log.ts'].text(project));
      expect(text).toContain("from '../../airlocks/sql-failures.ts';");
      expect(world.files.has('/p/airlocks/sql-failures.ts')).toBe(true);
      expect(world.files.get('/p/package.json')).toBe('{}');
      const writes = [...world.writes];
      await generateLibrary(project, ['start.ts'], world.ports);
      expect(world.writes).toStrictEqual(writes);
    });

    it('[ALB-33] changed library modules keep siblings and convert only root references', async () => {
      const file = 'libs/airlocks/src/pg.ts';
      const manifest = '{"name":"@team/doors"}';
      const sibling = "import './sql-failures.ts';\nimport './sql-failures';\n";
      const world = fakeWorld({
        files: {
          ...LINKED_WORLD,
          '/p/libs/airlocks/package.json': manifest,
          '/p/package.json': '{}',
          [`/p/${file}`]: `${sibling}import '../../../airlocks/unknown.js';`,
        },
      });
      await generateLibrary(project, [file], world.ports);
      expect(world.files.get(`/p/${file}`)).toBe(`${sibling}import './unknown.js';`);
      expect(world.files.get('/p/libs/airlocks/package.json')).toBe(manifest);
      expect(world.files.get('/p/package.json')).toBe('{}');
      for (const id of ['unknown', 'sql-failures']) {
        expect(world.files.has(`/p/libs/airlocks/src/${id}.ts`)).toBe(true);
      }
      const writes = [...world.writes];
      await generateLibrary(project, [file], world.ports);
      expect(world.writes).toStrictEqual(writes);
    });

    it('[ALB-34] upgrade records the root helper dependency during generation and after repair', async () => {
      const source = "import '../../../src/migrated/event-log.ts';";
      for (const afterRepair of [true, false]) {
        const log: string[] = [];
        const world = monorepoUpgradeWorld(log, afterRepair ? 'export {};' : source);
        const stages = installingStages(log, afterRepair ? [] : [APP_MAIN]);
        const repair: UpgradeStages['repair'] = async () => {
          await world.ports.fs.writeText(inSrc(APP_MAIN), `${source}\n${NAMED_IMPORT}`);
          return {
            rounds: 1,
            changedFiles: [APP_MAIN],
            remaining: [],
            unknownFailureSites: [{ file: APP_MAIN, line: 2 }],
            exitCode: 0,
          };
        };
        const options = {
          ...FAKE_BASE,
          install: true,
          stages: afterRepair ? { ...stages, repair } : stages,
        };
        expect(await valueOfOp(upgrade(options, installPorts(world, [])))).toBe(ExitCode.OK);
        expect(world.files.get(inSrc('package.json'))).toContain('"@acme/airlocks": "workspace:*"');
        expect(world.files.get(inSrc('src/migrated/event-log.ts'))).toContain(
          "from '@acme/airlocks/sql-failures';",
        );
        expect(formattedArgs(world).flat()).toContain(inSrc('package.json'));
      }
    });

    it('[ALB-35] a redirected single-app folder stops creation even inside the root', async () => {
      const world = fakeWorld({ files: { [`/p/${APP_MAIN}`]: RELATIVE_IMPORT } });
      const ports: Ports = {
        ...world.ports,
        fs: {
          ...world.ports.fs,
          realpath: async (path) => Promise.resolve(path === '/p/airlocks' ? '/p/other' : path),
        },
      };
      await expect(generateLibrary(project, [APP_MAIN], ports)).rejects.toThrow();
      expect(world.writes).toStrictEqual([]);
    });

    it('[ALB-36] repair inside a linked library imports a sibling', () => {
      const file = 'libs/airlocks/src/pg.ts';
      const at = locate(CLASSIFY_SOURCE, '=> cause');
      const fixed = fixUnknownFailure(
        CLASSIFY_SOURCE,
        [
          {
            file,
            line: at.line,
            column: at.column + 3,
            code: 2322,
            message: "Type 'unknown' is not assignable to type 'FetchFailed'.",
          },
        ],
        { file, importStyle: 'packages', extension: '.ts', airlocks: library },
      );
      expect(fixed.text).toContain("from './unknown.ts';");
    });

    it('[ALB-37] retry links an intact helper after the later SQL create failed', async () => {
      const world = fakeWorld({
        files: {
          ...LINKED_WORLD,
          '/p/package.json': '{}',
          [`/p/${APP_MAIN}`]: "import '../../../src/migrated/event-log.ts';",
        },
      });
      const helper = '/p/src/migrated/event-log.ts';
      const sql = '/p/libs/airlocks/src/sql-failures.ts';
      const attempts: string[] = [];
      const ports: Ports = {
        ...world.ports,
        fs: {
          ...world.ports.fs,
          createText: async (path, text) => {
            attempts.push(path);
            return path === sql
              ? Promise.reject(Object.assign(new Error('denied'), { code: 'EACCES' }))
              : world.ports.fs.writeText(path, text);
          },
        },
      };
      await expect(generateLibrary(project, [APP_MAIN], ports)).rejects.toThrow();
      expect(attempts).toStrictEqual([helper, sql]);
      expect(world.writes).toStrictEqual([helper]);
      expect(world.files.get('/p/package.json')).toBe('{}');
      expect(world.files.get(helper)).toContain("from '@acme/airlocks/sql-failures';");
      expect(await generateLibrary(project, [APP_MAIN], world.ports)).toContain('package.json');
      expect(JSON.parse(world.files.get('/p/package.json') ?? 'null')).toStrictEqual({
        dependencies: { '@acme/airlocks': '*' },
      });
      expect(world.files.has(sql)).toBe(true);
      expect(world.writes.filter((path) => path === helper)).toHaveLength(1);
    });
  });
});

describe('install note for an airlock library after repair', () => {
  const imports = {
    'packages/consumer/src/main.ts': `${NAMED_IMPORT}\nvoid UnknownFailure;\n`,
    'packages/worker/src/main.ts': `${NAMED_IMPORT}\nvoid UnknownFailure;\n`,
  };
  const listed = { dependencies: { '@acme/airlocks': 'workspace:*' } };

  it('[ALB-4304-1] dependency entries added after the install give the install note once', async () => {
    const log: string[] = [];
    const world = libraryWorld(log, {});
    await expect(notesAfterRepair(log, world, imports)).resolves.toStrictEqual([
      'init: run the package manager install to link @acme/airlocks',
    ]);
    for (const name of ['consumer', 'worker']) {
      const manifest = world.files.get(inSrc(`packages/${name}/package.json`)) ?? 'null';
      expect(JSON.parse(manifest), name).toStrictEqual({ name: `@acme/${name}`, ...listed });
    }
    expect(world.files.get(inSrc('libs/airlocks/package.json'))).toBe(
      JSON.stringify(LIBRARY_MANIFEST),
    );
  });

  it('[ALB-4304-2] [regression] manifests that already list the library give no install note', async () => {
    const log: string[] = [];
    const world = libraryWorld(log, listed);
    await expect(notesAfterRepair(log, world, imports)).resolves.toStrictEqual([]);
    expect(world.files.has(inSrc('libs/airlocks/src/unknown.ts'))).toBe(true);
  });

  it('[ALB-4304-3] [regression] a single app gets no install note', async () => {
    const log: string[] = [];
    const world = formatterWorld(log, ['oxfmt']);
    await expect(
      notesAfterRepair(log, world, {
        'src/main.ts':
          "import { UnknownFailure } from '../airlocks/unknown.ts';\nvoid UnknownFailure;\n",
      }),
    ).resolves.toStrictEqual([]);
    expect(world.files.has(inSrc('airlocks/unknown.ts'))).toBe(true);
  });

  it('[ALB-4304-4] [regression] a new library that is not linked gets no install note', async () => {
    const log: string[] = [];
    const world = monorepoUpgradeWorld(log, 'export const before = true;\n');
    world.files.delete(inSrc('pnpm-workspace.yaml'));
    world.files.set(inSrc('nx.json'), '{}');
    await expect(
      notesAfterRepair(log, world, {
        [APP_MAIN]: `${RELATIVE_IMPORT}\nvoid UnknownFailure;\n`,
      }),
    ).resolves.toStrictEqual([]);
    expect(
      JSON.parse(world.files.get(inSrc('libs/airlocks/package.json')) ?? 'null'),
    ).toStrictEqual(LIBRARY_MANIFEST);
  });
});
