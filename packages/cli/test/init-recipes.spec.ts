import { ok as assert } from 'node:assert/strict';
import { stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { causeOf, run } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import { checkDuplicates } from '../src/check/jscpd.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { TEMPLATES, generateModules } from '../src/generate.ts';
import { runInit } from '../src/init/stage.ts';
import type { InitResult, TemplateStyle } from '../src/init/stage.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { withVersionLine } from '../src/template-version.ts';
import type { GeneratedFile, GeneratedModuleId } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import {
  hasFields,
  isBoolean,
  isListOf,
  isRecord,
  isString,
  isStringList,
  readJSON,
} from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  IGNORED_OUTPUT,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import {
  FAKE_BASE,
  INSTALLED,
  RECORD,
  fakeStages,
  formattedArgs,
  formatterWorld,
  record,
} from './support/upgrade-format.ts';

afterAll(cleanupProjects);

const ROOT = '/work/app';
const STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const KIT_STYLE = { importStyle: 'kit', extension: '.js' } as const;
const PG = 'airlocks/pg.ts';
const SQL = 'airlocks/sql-failures.ts';
const LIBRARY_PG = 'libs/airlocks/src/pg.ts';
const LIBRARY_SQL = 'libs/airlocks/src/sql-failures.ts';
const LIBRARY_MANIFEST = 'libs/airlocks/package.json';
const API_MANIFEST = 'apps/api/package.json';
const API_TEXT = '{"name":"@acme/api"}';
const USER_MODULE = 'airlocks/user.ts';
const USER_TEXT = 'export const mine = 1;\n';
const FOREIGN_MANIFEST = '{"name":"@other/doors"}';
const LIBRARY_PATHS = [LIBRARY_SQL, LIBRARY_PG, API_MANIFEST, LIBRARY_MANIFEST];
const STOP = new Error('stop now');
const RESTORE_NOTE =
  'Source files were rewritten and kept. To return to the original tree run `git restore .` and `git clean -fd` (or `git checkout .`).';
const STOPPED_LINE = 'init: the airlocks are not complete: the files above stay in the tree';
const PG_LINE = 'init: airlock airlocks/pg.ts = written (evidence: pg in package.json)';
const SQL_LINE =
  'init: airlock airlocks/sql-failures.ts = written (evidence: a recipe airlock imports it)';

const manifestOf = (dependencies: Readonly<Record<string, string>>): string =>
  JSON.stringify({ name: 'app', dependencies });

function worldWith(files: Readonly<Record<string, string>>): FakeWorld {
  return fakeWorld({
    files: Object.fromEntries(Object.entries(files).map(([name, text]) => [at(ROOT, name), text])),
  });
}

const appWith = (...names: readonly string[]): FakeWorld =>
  worldWith({ 'package.json': manifestOf(Object.fromEntries(names.map((name) => [name, '1']))) });

const workspaceManifest = (dependencies: Readonly<Record<string, string>>): string =>
  JSON.stringify({ name: '@acme/root', workspaces: ['apps/*', 'libs/*'], dependencies });

const workspaceWorld = (): FakeWorld =>
  worldWith({
    'package.json': workspaceManifest({ pg: '8' }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    [API_MANIFEST]: API_TEXT,
  });

const held = (world: FakeWorld, name: string): string | undefined =>
  world.files.get(at(ROOT, name));

const withFs = (ports: Ports, fs: Partial<Fs>): Ports => ({ ...ports, fs: { ...ports.fs, ...fs } });

const init = async (ports: Ports, style: TemplateStyle = STYLE): Promise<InitResult> =>
  valueOfOp(runInit(ROOT, ports, style));

const airlockLines = (result: InitResult): readonly string[] =>
  result.lines.filter((line) => line.startsWith('init: airlock '));

const textOf = (id: GeneratedModuleId, style: TemplateStyle = STYLE): string =>
  withVersionLine(id, TEMPLATES[id].text(style));

const entryOf = (
  module: GeneratedModuleId,
  status: GeneratedFile['status'],
  folder = 'airlocks',
): GeneratedFile => ({
  module,
  path: `${folder}/${module.slice('airlocks/'.length)}`,
  status,
});

const failingWrite = (world: FakeWorld, name: string, error: Error): Ports =>
  withFs(world.ports, {
    writeText: async (path, content) =>
      path === at(ROOT, name) ? Promise.reject(error) : world.ports.fs.writeText(path, content),
  });

const addedAfter = (world: FakeWorld, trigger: string, name: string, text: string): Ports =>
  withFs(world.ports, {
    writeText: async (path, content) => {
      await world.ports.fs.writeText(path, content);
      if (path === at(ROOT, trigger)) world.files.set(at(ROOT, name), text);
    },
  });

const isManifestFields = hasFields({ name: isString });

const libraryName = (world: FakeWorld): string =>
  readJSON(held(world, LIBRARY_MANIFEST) ?? 'null', isManifestFields, LIBRARY_MANIFEST).name;

const appDependencies = (world: FakeWorld): unknown =>
  readJSON(held(world, API_MANIFEST) ?? 'null', isRecord, API_MANIFEST)['dependencies'];

const writeCount = (world: FakeWorld, name: string): number =>
  world.writes.filter((path) => path === at(ROOT, name)).length;

function upgradeOptions(more: Partial<UpgradeStages> = {}): UpgradeOptions {
  const choices = { codemodChanged: [], generated: [], install: INSTALLED };
  const stages = fakeStages([], { findings: 0 }, choices);
  return { ...FAKE_BASE, stages: { ...stages, generate: generateModules, ...more } };
}

function upgradeWorld(files: Readonly<Record<string, string>>): FakeWorld {
  const world = formatterWorld([], ['oxfmt']);
  for (const [name, text] of Object.entries(files)) world.files.set(at(ROOT, name), text);
  return world;
}

const pgUpgradeWorld = (): FakeWorld =>
  upgradeWorld({ 'package.json': manifestOf({ effect: '3.0.0', pg: '8' }) });

const workspaceUpgradeWorld = (): FakeWorld =>
  upgradeWorld({
    'package.json': workspaceManifest({ effect: '3.0.0', pg: '8' }),
    [API_MANIFEST]: API_TEXT,
  });

const isUpgradeReport = hasFields({
  generated: hasFields({ airlocks: isStringList }),
  files: isListOf(hasFields({ file: isString, changed: isBoolean, sha256Before: isString })),
});

const reportOf = (world: FakeWorld) =>
  readJSON(
    world.files.get(at(ROOT, 'be-migration/report.json')) ?? 'null',
    isUpgradeReport,
    'report.json',
  );

const stagesOf = (world: FakeWorld): readonly string[] =>
  readJSON(world.files.get(RECORD) ?? 'null', hasFields({ stages: isStringList }), 'upgrade.json')
    .stages;

async function abortedUpgrade(
  world: FakeWorld,
  fsOf: (abort: () => void) => Partial<Fs>,
): Promise<unknown> {
  const controller = cancellation();
  const ports = withFs(
    world.ports,
    fsOf(() => {
      controller.abort(STOP);
    }),
  );
  const ended = await run(upgrade(upgradeOptions(), ports, { signal: controller.signal }));
  return ended.kind === 'ok' ? { resolved: ended.value } : causeOf(ended);
}

describe('[init-recipes] the stage alone', () => {
  it('[IR-01] pg in dependencies gets the pg airlock and the module that it imports', async () => {
    const world = appWith('pg');
    const result = await init(world.ports);
    expect(result.airlocks).toStrictEqual([entryOf(SQL, 'written'), entryOf(PG, 'written')]);
    expect(held(world, SQL)).toBe(textOf(SQL));
    expect(held(world, PG)).toBe(textOf(PG));
    expect(airlockLines(result)).toStrictEqual([SQL_LINE, PG_LINE]);
    expect(result.stopped?.cause).toBeUndefined();
  });

  it('[IR-02] each other dependency field counts, and a library in two fields counts once', async () => {
    const manifests = [
      { devDependencies: { pg: '8' } },
      { peerDependencies: { pg: '8' } },
      { optionalDependencies: { pg: '8' } },
      { dependencies: { pg: '8' }, devDependencies: { pg: '8' } },
    ];
    for (const fields of manifests) {
      const world = worldWith({ 'package.json': JSON.stringify({ name: 'app', ...fields }) });
      const result = await init(world.ports);
      expect(result.airlocks).toStrictEqual([entryOf(SQL, 'written'), entryOf(PG, 'written')]);
      expect(held(world, PG)).toBe(textOf(PG));
      expect(airlockLines(result)).toStrictEqual([SQL_LINE, PG_LINE]);
    }
  });

  it('[IR-03] each other driver gets its airlock, and two SQLite drivers share one', async () => {
    const rows = [
      { names: ['mysql2'], module: 'airlocks/mysql.ts', evidence: 'mysql2' },
      { names: ['better-sqlite3'], module: 'airlocks/sqlite.ts', evidence: 'better-sqlite3' },
      { names: ['@libsql/client'], module: 'airlocks/sqlite.ts', evidence: '@libsql/client' },
      {
        names: ['@libsql/client', 'better-sqlite3'],
        module: 'airlocks/sqlite.ts',
        evidence: 'better-sqlite3, @libsql/client',
      },
    ] as const;
    for (const { names, module, evidence } of rows) {
      const world = appWith(...names);
      const result = await init(world.ports);
      expect(result.airlocks).toStrictEqual([entryOf(SQL, 'written'), entryOf(module, 'written')]);
      expect(held(world, module)).toBe(textOf(module));
      expect(airlockLines(result)).toStrictEqual([
        SQL_LINE,
        `init: airlock ${module} = written (evidence: ${evidence} in package.json)`,
      ]);
      expect(writeCount(world, module)).toBe(1);
    }
  });

  it('[IR-04] an airlock of the user is kept and reported, and the missing one is written', async () => {
    const world = worldWith({ 'package.json': manifestOf({ pg: '8' }), [PG]: '// mine' });
    const result = await init(world.ports);
    expect(held(world, PG)).toBe('// mine');
    expect(writeCount(world, PG)).toBe(0);
    expect(result.airlocks).toStrictEqual([entryOf(SQL, 'written'), entryOf(PG, 'present')]);
    expect(result.changedFiles).toStrictEqual([SQL]);
    expect(airlockLines(result)).toStrictEqual([
      SQL_LINE,
      'init: airlock airlocks/pg.ts = kept (the file exists; init never overwrites an airlock)',
    ]);
  });

  it('[IR-05] a second run finds every airlock and writes nothing', async () => {
    const world = appWith('pg');
    await init(world.ports);
    const written = [...world.writes];
    const second = await init(world.ports);
    expect(second.airlocks).toStrictEqual([entryOf(SQL, 'present'), entryOf(PG, 'present')]);
    expect(second.changedFiles).toStrictEqual([]);
    expect(world.writes).toStrictEqual(written);
    expect(written).toStrictEqual([at(ROOT, SQL), at(ROOT, PG)]);
  });

  it('[IR-06] [regression] a library with no recipe and a prototype name write nothing', async () => {
    const world = worldWith({
      'package.json':
        '{"name":"app","dependencies":{"left-pad":"1","kysely-extra":"1","drizzle":"1","postgres":"1","mysql":"1","sqlite3":"1","__proto__":"1","constructor":"1"}}',
    });
    const result = await init(world.ports);
    expect(result.airlocks).toStrictEqual([]);
    expect(result.changedFiles).toStrictEqual([]);
    expect(world.writes).toStrictEqual([]);
    expect(airlockLines(result)).toStrictEqual([]);
  });

  it('[IR-07] the airlocks follow the import style and the extension of the project', async () => {
    const world = appWith('pg');
    await init(world.ports, KIT_STYLE);
    expect(textOf(PG, KIT_STYLE)).not.toBe(textOf(PG));
    expect(held(world, PG)).toBe(textOf(PG, KIT_STYLE));
    expect(held(world, SQL)).toBe(textOf(SQL, KIT_STYLE));
  });

  it(
    '[IR-08] the duplicate-code scan of check finds nothing in the generated airlocks',
    async () => {
      const dependencies = { pg: '8', mysql2: '3', 'better-sqlite3': '12' };
      const dir = await makeProject({ 'package.json': JSON.stringify({ dependencies }) });
      await valueOfOp(runInit(dir, realPorts, STYLE));
      await expect(readFileText(dir, PG)).resolves.toBe(textOf(PG));
      const project = await projectInfo(dir);
      expect(await valueOfOp(checkDuplicates(project, realPorts))).toStrictEqual({
        duplicates: [],
        unavailable: [],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[IR-28] Kysely and Drizzle init writes four versioned modules and the duplicate scan is clean',
    async () => {
      const modules: readonly GeneratedModuleId[] = [
        SQL,
        'airlocks/transaction-guard.ts',
        'airlocks/kysely.ts',
        'airlocks/drizzle.ts',
      ];
      const dir = await makeProject({
        'package.json': manifestOf({ kysely: '0.27.2', 'drizzle-orm': '0.38.4' }),
        '.gitignore': IGNORED_OUTPUT,
      });
      const result = await valueOfOp(runInit(dir, realPorts, STYLE));

      expect(result.stopped).toBeUndefined();
      expect(result.airlocks).toStrictEqual(modules.map((module) => entryOf(module, 'written')));
      expect(result.changedFiles).toStrictEqual(modules);
      for (const module of modules)
        expect(await readFileText(dir, module)).toBe(
          withVersionLine(module, TEMPLATES[module].text(STYLE)),
        );
      expect(await valueOfOp(checkDuplicates(await projectInfo(dir), realPorts))).toStrictEqual({
        duplicates: [],
        unavailable: [],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[IR-29] kysely evidence writes its helper and recipe without the Drizzle sibling', async () => {
    const world = appWith('kysely');
    const result = await init(world.ports);
    expect(result.airlocks).toStrictEqual([
      entryOf(SQL, 'written'),
      entryOf('airlocks/transaction-guard.ts', 'written'),
      entryOf('airlocks/kysely.ts', 'written'),
    ]);
    expect(airlockLines(result)).toStrictEqual([
      SQL_LINE,
      'init: airlock airlocks/transaction-guard.ts = written (evidence: a recipe airlock imports it)',
      'init: airlock airlocks/kysely.ts = written (evidence: kysely in package.json)',
    ]);
    expect(held(world, SQL)).toBe(textOf(SQL));
    expect(held(world, 'airlocks/transaction-guard.ts')).toBe(
      textOf('airlocks/transaction-guard.ts'),
    );
    expect(held(world, 'airlocks/kysely.ts')).toBe(textOf('airlocks/kysely.ts'));
    expect(held(world, 'airlocks/drizzle.ts')).toBeUndefined();
    expect(
      [SQL, 'airlocks/transaction-guard.ts', 'airlocks/kysely.ts'].map((path) =>
        writeCount(world, path),
      ),
    ).toStrictEqual([1, 1, 1]);
    expect(writeCount(world, 'airlocks/drizzle.ts')).toBe(0);
  });

  it('[IR-30] drizzle-orm evidence writes its helper and recipe without the Kysely sibling', async () => {
    const world = appWith('drizzle-orm');
    const result = await init(world.ports);
    expect(result.airlocks).toStrictEqual([
      entryOf(SQL, 'written'),
      entryOf('airlocks/transaction-guard.ts', 'written'),
      entryOf('airlocks/drizzle.ts', 'written'),
    ]);
    expect(airlockLines(result)).toStrictEqual([
      SQL_LINE,
      'init: airlock airlocks/transaction-guard.ts = written (evidence: a recipe airlock imports it)',
      'init: airlock airlocks/drizzle.ts = written (evidence: drizzle-orm in package.json)',
    ]);
    expect(held(world, SQL)).toBe(textOf(SQL));
    expect(held(world, 'airlocks/transaction-guard.ts')).toBe(
      textOf('airlocks/transaction-guard.ts'),
    );
    expect(held(world, 'airlocks/drizzle.ts')).toBe(textOf('airlocks/drizzle.ts'));
    expect(held(world, 'airlocks/kysely.ts')).toBeUndefined();
    expect(
      [SQL, 'airlocks/transaction-guard.ts', 'airlocks/drizzle.ts'].map((path) =>
        writeCount(world, path),
      ),
    ).toStrictEqual([1, 1, 1]);
    expect(writeCount(world, 'airlocks/kysely.ts')).toBe(0);
  });

  it('[IR-31] a workspace writes the kit JavaScript modules once and keeps an edited guard on rerun', async () => {
    const world = worldWith({
      'package.json': workspaceManifest({ 'drizzle-orm': '0.38.4', kysely: '0.27.2' }),
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
      [API_MANIFEST]: API_TEXT,
    });
    const modules: readonly GeneratedModuleId[] = [
      SQL,
      'airlocks/transaction-guard.ts',
      'airlocks/kysely.ts',
      'airlocks/drizzle.ts',
    ];
    const paths = modules.map((module) => `libs/airlocks/src/${module.slice('airlocks/'.length)}`);
    const first = await init(world.ports, KIT_STYLE);
    expect(first.stopped?.cause).toBeUndefined();
    expect(first.airlocks).toStrictEqual(
      modules.map((module) => entryOf(module, 'written', 'libs/airlocks/src')),
    );
    expect(first.changedFiles).toStrictEqual([...paths, API_MANIFEST, LIBRARY_MANIFEST]);
    for (const [index, module] of modules.entries()) {
      const path = paths[index];
      expect(path).toBeDefined();
      expect(held(world, path ?? '')).toBe(
        withVersionLine(
          module,
          TEMPLATES[module].text({
            ...KIT_STYLE,
            policiesImport: './policies',
          }),
        ),
      );
    }
    const kyselyText = held(world, paths[2] ?? '');
    const drizzleText = held(world, paths[3] ?? '');
    expect(kyselyText).toContain("from './transaction-guard.js'");
    expect(kyselyText).toContain("from './sql-failures.js'");
    expect(kyselyText).toContain("from './policies.js'");
    expect(drizzleText).toContain("from './transaction-guard.js'");
    expect(drizzleText).toContain("from './sql-failures.js'");
    expect(drizzleText).toContain("from './policies.js'");
    expect(held(world, paths[1] ?? '')).toContain("from '@better-effect/kit/core'");
    expect(held(world, paths[1] ?? '')).toContain("from './sql-failures.js'");
    expect(paths.map((path) => writeCount(world, path))).toStrictEqual([1, 1, 1, 1]);
    const guardPath = paths[1];
    assert(guardPath !== undefined, 'the generated guard path is missing');
    const currentGuard = held(world, guardPath);
    assert(currentGuard !== undefined, 'the generated guard is missing');
    const edited = `${currentGuard}// user edit\n`;
    world.files.set(at(ROOT, guardPath), edited);
    const written = [...world.writes];
    const second = await init(world.ports, KIT_STYLE);
    expect(second.stopped).toBeUndefined();
    expect(second.airlocks).toStrictEqual(
      modules.map((module) => entryOf(module, 'present', 'libs/airlocks/src')),
    );
    expect(second.changedFiles).toStrictEqual([]);
    expect(world.writes).toStrictEqual(written);
    expect(held(world, guardPath)).toBe(edited);
  });

  it(
    '[IR-11] check reports a generated airlock only after the user edits it, and leaves it',
    async () => {
      const dir = await makeProject({ 'package.json': manifestOf({ pg: '8' }) });
      await valueOfOp(runInit(dir, realPorts, STYLE));
      await expect(readFileText(dir, PG)).resolves.toBe(textOf(PG));
      const project = await projectInfo(dir);
      const options = { strict: false, json: false, duplicates: false };
      const drifted = async (): Promise<readonly string[]> =>
        (await valueOfOp(check(project, options, realPorts))).warnings
          .filter((found) => found.rule === 'be/airlock-differs-from-template')
          .map((found) => found.file);
      expect(await drifted()).toStrictEqual([]);
      const edited = `${textOf(PG)}export const mine = 1;`;
      await writeFile(join(dir, PG), edited);
      const before = await stat(join(dir, PG), { bigint: true });
      expect(await drifted()).toStrictEqual([PG]);
      const after = await stat(join(dir, PG), { bigint: true });
      expect(await readFileText(dir, PG)).toBe(edited);
      expect(after.mtimeNs).toBe(before.mtimeNs);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[IR-12] [regression] a monorepo gets the airlocks in its library and not in the root folder', async () => {
    const world = workspaceWorld();
    const result = await init(world.ports);
    expect(result.airlocks).toStrictEqual([
      entryOf(SQL, 'written', 'libs/airlocks/src'),
      entryOf(PG, 'written', 'libs/airlocks/src'),
    ]);
    expect(held(world, LIBRARY_SQL)).toBe(textOf(SQL));
    expect(held(world, LIBRARY_PG)).toBe(
      textOf(PG).replace("'../src/policies.ts'", "'./policies.ts'"),
    );
    expect(held(world, PG)).toBeUndefined();
    expect(airlockLines(result)).toStrictEqual([
      'init: airlock libs/airlocks/src/sql-failures.ts = written (evidence: a recipe airlock imports it)',
      'init: airlock libs/airlocks/src/pg.ts = written (evidence: pg in package.json)',
    ]);
  });

  it('[IR-13] a new library gets its manifest and each app lists it, once', async () => {
    const world = workspaceWorld();
    const first = await init(world.ports);
    expect(first.changedFiles).toStrictEqual(LIBRARY_PATHS);
    expect(libraryName(world)).toBe('@acme/airlocks');
    expect(appDependencies(world)).toStrictEqual({ '@acme/airlocks': 'workspace:*' });
    const written = [...world.writes];
    const second = await init(world.ports);
    expect(second.changedFiles).toStrictEqual([]);
    expect(second.stopped?.cause).toBeUndefined();
    expect(world.writes).toStrictEqual(written);
  });

  it('[IR-15] a failed write stops init with what it wrote, and the next run adds the rest', async () => {
    const world = appWith('pg');
    const full = new RangeError('disk full');
    const failed = await init(failingWrite(world, PG, full));
    expect(failed.stopped?.cause).toBe(full);
    expect(failed.changedFiles).toStrictEqual([SQL]);
    expect(failed.lines.slice(-2)).toStrictEqual([SQL_LINE, STOPPED_LINE]);
    const retry = await init(world.ports);
    expect(retry.airlocks).toStrictEqual([entryOf(SQL, 'present'), entryOf(PG, 'written')]);
    expect(held(world, PG)).toBe(textOf(PG));
  });

  it('[IR-21] a failed app manifest write keeps the files, and the next run adds only that', async () => {
    const world = workspaceWorld();
    const full = new RangeError('disk full');
    const ports = withFs(world.ports, {
      rename: async (from, to) =>
        to === at(ROOT, API_MANIFEST) ? Promise.reject(full) : world.ports.fs.rename(from, to),
    });
    const failed = await init(ports);
    expect(failed.stopped?.cause).toBe(full);
    expect(failed.changedFiles).toStrictEqual([LIBRARY_SQL, LIBRARY_PG, LIBRARY_MANIFEST]);
    expect(held(world, API_MANIFEST)).toBe(API_TEXT);
    const retry = await init(world.ports);
    expect(retry.changedFiles).toStrictEqual([API_MANIFEST]);
    expect(appDependencies(world)).toStrictEqual({ '@acme/airlocks': 'workspace:*' });
  });

  it('[IR-24] an app manifest that cannot be read stops init, and the next run adds it', async () => {
    const world = workspaceWorld();
    const denied = new RangeError('denied');
    const ports = withFs(world.ports, {
      readText: async (path) =>
        path === at(ROOT, API_MANIFEST) ? Promise.reject(denied) : world.ports.fs.readText(path),
    });
    const failed = await init(ports);
    expect(failed.stopped?.cause).toBe(denied);
    expect(failed.changedFiles).toStrictEqual([LIBRARY_SQL, LIBRARY_PG, LIBRARY_MANIFEST]);
    expect(held(world, API_MANIFEST)).toBe(API_TEXT);
    const retry = await init(world.ports);
    expect(retry.changedFiles).toStrictEqual([API_MANIFEST]);
    expect(appDependencies(world)).toStrictEqual({ '@acme/airlocks': 'workspace:*' });
  });
});

async function expectLinkedLibrary(world: FakeWorld, ports: Ports): Promise<void> {
  const result = await init(ports);
  expect(result.changedFiles).toStrictEqual(LIBRARY_PATHS);
  expect(result.stopped?.cause).toBeUndefined();
  expect(libraryName(world)).toBe('@acme/airlocks');
  expect(appDependencies(world)).toStrictEqual({ '@acme/airlocks': 'workspace:*' });
  expect(held(world, PG)).toBeUndefined();
}

describe('[init-recipes] a layout that changes after the airlocks were written', () => {
  const written = (world: FakeWorld): boolean => held(world, LIBRARY_PG) !== undefined;
  const denied = new RangeError('denied');

  it('[IR-22] control: an unchanged workspace links the library', async () => {
    const world = workspaceWorld();
    await expectLinkedLibrary(world, world.ports);
  });

  it('[IR-25] IR-22: a root airlocks listing that fails late does not stop the link', async () => {
    const world = workspaceWorld();
    const ports = withFs(world.ports, {
      list: async (path) =>
        written(world) && path === at(ROOT, 'airlocks')
          ? Promise.reject(denied)
          : world.ports.fs.list(path),
    });
    await expectLinkedLibrary(world, ports);
  });

  it('[IR-26] IR-22: a marker check that fails late does not stop the link', async () => {
    const world = workspaceWorld();
    const ports = withFs(world.ports, {
      exists: async (path) =>
        written(world) && path === at(ROOT, 'turbo.json')
          ? Promise.reject(denied)
          : world.ports.fs.exists(path),
    });
    await expectLinkedLibrary(world, ports);
  });

  it('[IR-27] IR-22: a root module that appears late keeps its text and the library', async () => {
    const world = workspaceWorld();
    await expectLinkedLibrary(world, addedAfter(world, LIBRARY_PG, USER_MODULE, USER_TEXT));
    expect(held(world, USER_MODULE)).toBe(USER_TEXT);
  });
});

describe('[init-recipes] inside upgrade', () => {
  it('[IR-09] upgrade writes the pg airlock, notes it and formats the files', async () => {
    const world = pgUpgradeWorld();
    expect(await valueOfOp(upgrade(upgradeOptions(), world.ports))).toBe(ExitCode.OK);
    const lines = record(world).notes.filter((note) => note.startsWith('init: airlock '));
    expect(lines).toStrictEqual([SQL_LINE, PG_LINE]);
    expect(held(world, PG)).toBe(textOf(PG));
    expect(formattedArgs(world).flat()).toStrictEqual(
      expect.arrayContaining([at(ROOT, SQL), at(ROOT, PG)]),
    );
  });

  it('[IR-10] a first write that fails ends the run with no rewritten file', async () => {
    const world = pgUpgradeWorld();
    const ports = failingWrite(world, SQL, new RangeError('disk full'));
    expect(await valueOfOp(upgrade(upgradeOptions(), ports))).toBe(ExitCode.INTERNAL);
    const { notes, filesRewritten } = record(world);
    expect(notes).toContain('disk full');
    expect(filesRewritten).toBe(false);
    expect(notes).not.toContain(RESTORE_NOTE);
    expect(notes).not.toContain(STOPPED_LINE);
  });

  it('[IR-14] the report names each airlock of init once', async () => {
    const world = pgUpgradeWorld();
    await valueOfOp(upgrade(upgradeOptions(), world.ports));
    expect(reportOf(world).generated.airlocks).toStrictEqual([SQL, PG]);
  });

  it('[IR-16] a later write that fails records the rewritten file and how to restore', async () => {
    const world = pgUpgradeWorld();
    const ports = failingWrite(world, PG, new RangeError('disk full'));
    expect(await valueOfOp(upgrade(upgradeOptions(), ports))).toBe(ExitCode.INTERNAL);
    const { notes, filesRewritten } = record(world);
    expect(filesRewritten).toBe(true);
    expect(notes).toStrictEqual(
      expect.arrayContaining([SQL_LINE, STOPPED_LINE, 'disk full', RESTORE_NOTE]),
    );
  });

  it('[IR-17] an abort after a write records the rewritten file and how to restore', async () => {
    const world = pgUpgradeWorld();
    const { fs } = world.ports;
    const ended = await abortedUpgrade(world, (abort) => ({
      writeText: async (path, content) => {
        await fs.writeText(path, content);
        if (path === at(ROOT, SQL)) abort();
      },
    }));
    expect(ended).toBe(STOP);
    const { notes, filesRewritten } = record(world);
    expect(filesRewritten).toBe(true);
    expect(notes).toStrictEqual(
      expect.arrayContaining([SQL_LINE, STOPPED_LINE, 'aborted: stop now', RESTORE_NOTE]),
    );
    expect(held(world, PG)).toBeUndefined();
  });

  it('[IR-18] [regression] an abort before the first write records no rewritten file', async () => {
    const world = pgUpgradeWorld();
    const { fs } = world.ports;
    const ended = await abortedUpgrade(world, (abort) => ({
      exists: async (path) => {
        if (path === at(ROOT, 'turbo.json')) abort();
        return fs.exists(path);
      },
    }));
    expect(ended).toBe(STOP);
    expect(stagesOf(world)).toStrictEqual(['preflight', 'init']);
    const { notes, filesRewritten } = record(world);
    expect(filesRewritten).toBe(false);
    expect(notes).not.toContain(RESTORE_NOTE);
    expect([held(world, SQL), held(world, PG)]).toStrictEqual([undefined, undefined]);
  });

  it('[IR-19] the report and the codemod see the tree from before init', async () => {
    const world = pgUpgradeWorld();
    const scanned: string[] = [];
    const codemod: UpgradeStages['codemod'] = async (options) => {
      scanned.push(...options.files);
      return Promise.resolve({
        passes: 1,
        changedFiles: [],
        residual: [],
        maxPassesReached: false,
        errors: [],
      });
    };
    await valueOfOp(upgrade(upgradeOptions({ codemod }), world.ports));
    const { files } = reportOf(world);
    const added = files.find((entry) => entry.file === PG);
    expect([added?.sha256Before, added?.changed]).toStrictEqual(['', true]);
    expect(files.find((entry) => entry.file === 'src/index.ts')?.changed).toBe(false);
    expect(scanned).toContain('src/index.ts');
    expect(scanned).not.toContain(PG);
    expect(scanned).not.toContain(SQL);
  });

  it('[IR-20] upgrade on a monorepo reports, formats and writes each library file once', async () => {
    const world = workspaceUpgradeWorld();
    expect(await valueOfOp(upgrade(upgradeOptions(), world.ports))).toBe(ExitCode.OK);
    expect(reportOf(world).generated.airlocks).toStrictEqual([LIBRARY_SQL, LIBRARY_PG]);
    expect(formattedArgs(world).flat()).toStrictEqual(
      expect.arrayContaining(LIBRARY_PATHS.map((name) => at(ROOT, name))),
    );
    expect(LIBRARY_PATHS.map((name) => writeCount(world, name))).toStrictEqual([1, 1, 1, 1]);
  });

  it('[IR-23] a library manifest of another process stops upgrade and is not changed', async () => {
    const world = workspaceUpgradeWorld();
    const ports = addedAfter(world, LIBRARY_PG, LIBRARY_MANIFEST, FOREIGN_MANIFEST);
    expect(await valueOfOp(upgrade(upgradeOptions(), ports))).toBe(ExitCode.INTERNAL);
    const { notes, filesRewritten } = record(world);
    expect(filesRewritten).toBe(true);
    expect(notes).toStrictEqual(
      expect.arrayContaining([
        STOPPED_LINE,
        'Library appeared during generation: libs/airlocks/package.json',
        RESTORE_NOTE,
      ]),
    );
    expect(held(world, LIBRARY_MANIFEST)).toBe(FOREIGN_MANIFEST);
    expect(held(world, API_MANIFEST)).toBe(API_TEXT);
  });
});
