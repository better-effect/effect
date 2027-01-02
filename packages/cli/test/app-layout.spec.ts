import { createRequire } from 'node:module';
import { causeOf, run } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { cancellation } from '@better-effect/kernel/internal';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { generateAppLayout } from '../src/init/app-layout.ts';
import type { AppLayoutOptions, AppLayoutResult } from '../src/init/app-layout.ts';
import type { Ports } from '../src/ports.ts';
import { DEFAULT_STAGES, upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import { creatingWorld } from './support/creating-world.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  failingWritePorts,
  linkWorkspace,
  listDir,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formattedArgs,
  formatterWorld,
  record,
} from './support/upgrade-format.ts';

afterAll(cleanupProjects);

const ROOT = '/work/app';
const WIRE = '@better-effect/wire';
const OWN_CONFIG = 'export const port = 3000;\n';
const STOP = new Error('stop now');
const NO_FLAG = FIXTURE_TSCONFIG.replace('"allowImportingTsExtensions":true,', '');
const BUNDLER = NO_FLAG.replace(
  '"module":"nodenext","moduleResolution":"nodenext"',
  '"module":"esnext","moduleResolution":"bundler"',
);
const APP_FILES = ['src/config.ts', 'src/deps.ts', 'src/ops/.gitkeep'];
const WROTE_LINES = ['init: wrote src/config.ts', 'init: wrote src/deps.ts', 'init: wrote src/ops'];
const STOPPED_LINE =
  'init: the app layout is not complete: the files above stay, and the next run adds the rest';
const { planDependencies, applyDependencies } = DEFAULT_STAGES;
const REAL_DEPENDENCIES = { planDependencies, applyDependencies };
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const PROBE = `import { run } from '@better-effect/core';
import { readConfig } from './src/config.ts';
import { makeApp } from './src/deps.ts';

const environmentOf = async (environment: Record<string, string>): Promise<string> => {
  await using app = makeApp(readConfig(environment));
  const result = await run(app);
  return result.kind === 'ok' ? result.value.config.environment : result.kind;
};
console.log(await environmentOf({}), await environmentOf({ APP_ENV: 'staging' }));
`;

const inRoot = (files: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [at(ROOT, name), text]));

const appAt = (folder: string): Record<string, string> => ({
  [at(folder, 'tsconfig.json')]: '{}',
  [at(folder, 'src/index.ts')]: 'export const x = 1;\n',
});

const worldWith = (files: Readonly<Record<string, string>>): FakeWorld =>
  creatingWorld(fakeWorld({ files: inRoot(files) }));

async function layoutIn(
  world: Pick<FakeWorld, 'ports'>,
  more: Partial<AppLayoutOptions> = {},
): Promise<AppLayoutResult> {
  const options = { cwd: ROOT, layout: 'single-app', importStyle: 'packages', ...more } as const;
  return valueOfOp(generateAppLayout(options, world.ports));
}

const failingOn = (world: FakeWorld, suffix: string): Ports => ({
  ...world.ports,
  fs: {
    ...world.ports.fs,
    createText: async (path, content) =>
      path.endsWith(suffix)
        ? Promise.reject(new RangeError('disk full'))
        : world.ports.fs.createText?.(path, content),
  },
});

async function realLayout(
  tsconfig: string,
  files: Readonly<Record<string, string>> = {},
): Promise<string> {
  const dir = await makeProject({ 'package.json': '{"type":"module"}', ...appAt(''), ...files });
  await writeTree(dir, { 'tsconfig.json': tsconfig });
  await linkWorkspace(dir, ['core', 'wire']);
  await valueOfOp(
    generateAppLayout({ cwd: dir, layout: 'single-app', importStyle: 'packages' }, realPorts),
  );
  return dir;
}

async function problemsIn(dir: string): Promise<readonly string[]> {
  const args = [tscPath, '--noEmit', '-p', 'tsconfig.json'];
  const { stdout, stderr } = await realPorts.exec.run(process.execPath, args, dir);
  return `${stdout}${stderr}`.split('\n').filter((line) => line.startsWith('src/'));
}

async function expectOnlyControl(
  tsconfig: string,
  name: string,
  files: Readonly<Record<string, string>> = {},
): Promise<void> {
  const control = `export { ${name} as held } from './config.ts';\n`;
  const dir = await realLayout(tsconfig, { ...files, 'src/control.ts': control });
  const problems = await problemsIn(dir);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain('src/control.ts');
  expect(problems[0]).toContain('TS5097');
}

async function reportedIn(dir: string, files: readonly string[]): Promise<readonly string[]> {
  const options = { strict: false, json: false };
  const result = await valueOfOp(check(await projectInfo(dir), options, realPorts));
  return [...result.findings, ...result.warnings]
    .filter((found) => files.includes(found.file))
    .map((found) => `${found.file} ${found.rule} ${found.message}`);
}

function pipelineOptions(more: Partial<UpgradeOptions> = {}): UpgradeOptions {
  const choices = { codemodChanged: [], generated: [], install: INSTALLED };
  const stages = fakeStages([], { findings: 0 }, choices);
  return {
    ...FAKE_BASE,
    ...more,
    stages: { ...stages, appLayout: DEFAULT_STAGES.appLayout, ...more.stages },
  };
}

function pipelineWorld(files: Readonly<Record<string, string>> = {}): FakeWorld {
  const world = creatingWorld(formatterWorld([], ['oxfmt']));
  for (const [path, text] of Object.entries(inRoot(files))) world.files.set(path, text);
  return world;
}

const depsFilesIn = (world: FakeWorld): readonly string[] =>
  [...world.files.keys()].filter((path) => path.endsWith('/src/deps.ts')).toSorted();

const layoutFilesIn = (world: FakeWorld): readonly string[] =>
  APP_FILES.filter((name) => world.files.has(at(ROOT, name)));

describe('[app-layout] the stage alone', () => {
  it('[AL-01] a single app gets config.ts, deps.ts and ops in src', async () => {
    const world = worldWith(appAt(''));
    const result = await layoutIn(world);
    expect(result.written).toStrictEqual(APP_FILES);
    expect(result.lines).toStrictEqual(WROTE_LINES);
    expect(world.writes).toStrictEqual(APP_FILES.map((name) => at(ROOT, name)));
    expect(world.files.get(at(ROOT, 'src/ops/.gitkeep'))).toBe('');
  });

  it(
    '[AL-02] [regression] the files type-check with each module resolution, also beside a kept config.ts',
    async () => {
      const own = { 'src/config.ts': OWN_CONFIG };
      expect(await problemsIn(await realLayout(FIXTURE_TSCONFIG))).toStrictEqual([]);
      expect(await problemsIn(await realLayout(FIXTURE_TSCONFIG, own))).toStrictEqual([]);
      expect(BUNDLER).toContain('"bundler"');
      await expectOnlyControl(NO_FLAG, 'readConfig');
      await expectOnlyControl(NO_FLAG, 'port', own);
      await expectOnlyControl(BUNDLER, 'readConfig');
      await expectOnlyControl(BUNDLER, 'port', own);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AL-03] [regression] config takes the default and the override of the environment',
    async () => {
      const dir = await realLayout(FIXTURE_TSCONFIG, { 'probe.ts': PROBE });
      const args = ['--conditions=@better-effect/source', 'probe.ts'];
      const { stdout, stderr } = await realPorts.exec.run(process.execPath, args, dir);
      expect(stdout, stderr).toBe('development staging\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[AL-04] [regression] check reports nothing in the generated files',
    async () => {
      const fresh = await realLayout(FIXTURE_TSCONFIG);
      expect(await reportedIn(fresh, ['src/config.ts', 'src/deps.ts'])).toStrictEqual([]);
      const kept = await realLayout(FIXTURE_TSCONFIG, { 'src/config.ts': OWN_CONFIG });
      expect(await reportedIn(kept, ['src/deps.ts'])).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[AL-05] each existing file is kept byte for byte and reported', async () => {
    const own = { 'src/config.ts': OWN_CONFIG, 'src/deps.ts': '// mine', 'src/ops/a.ts': '' };
    const world = worldWith({ ...appAt(''), ...own });
    const before = [...world.files];
    const result = await layoutIn(world);
    expect(result.written).toStrictEqual([]);
    expect(result.lines).toStrictEqual([
      'init: kept src/config.ts',
      'init: kept src/deps.ts',
      'init: kept src/ops',
    ]);
    expect([...world.files]).toStrictEqual(before);
    expect(world.writes).toStrictEqual([]);
  });

  it('[AL-06] each app of a monorepo gets its files and a second run writes nothing', async () => {
    const world = worldWith({
      ...appAt(''),
      ...appAt('apps/b'),
      ...appAt('apps/a'),
      ...appAt('apps/a-e2e'),
      'apps/no-source/tsconfig.json': '{}',
      'apps/no-tsconfig/src/index.ts': '',
    });
    const expected = ['apps/a', 'apps/b'].flatMap((folder) =>
      APP_FILES.map((name) => at(folder, name)),
    );
    const first = await layoutIn(world, { layout: 'monorepo' });
    expect(first.written).toStrictEqual(expected);
    const second = await layoutIn(world, { layout: 'monorepo' });
    expect(second.written).toStrictEqual([]);
    expect(second.lines).toStrictEqual([
      'init: kept apps/a/src/config.ts',
      'init: kept apps/a/src/deps.ts',
      'init: kept apps/a/src/ops',
      'init: kept apps/b/src/config.ts',
      'init: kept apps/b/src/deps.ts',
      'init: kept apps/b/src/ops',
    ]);
    expect(world.writes).toStrictEqual(expected.map((name) => at(ROOT, name)));
  });

  it('[AL-07] [regression] a project with no app folder gets one line and no file', async () => {
    const line = 'init: no app layout written (no app folder found)';
    const library = worldWith({ 'nx.json': '{}', 'libs/x/src/index.ts': '' });
    expect((await layoutIn(library, { layout: 'monorepo' })).lines).toStrictEqual([line]);
    const bare = worldWith({ 'tsconfig.json': '{}' });
    expect((await layoutIn(bare)).lines).toStrictEqual([line]);
    expect([...library.writes, ...bare.writes]).toStrictEqual([]);
  });

  it('[AL-08] --only limits the layout to the apps that it matches', async () => {
    const apps = { ...appAt('apps/a'), ...appAt('apps/b') };
    const folder = await layoutIn(worldWith(apps), { layout: 'monorepo', only: 'apps/a/**' });
    expect(folder.written).toStrictEqual(APP_FILES.map((name) => at('apps/a', name)));
    const file = await layoutIn(worldWith(apps), {
      layout: 'monorepo',
      only: 'apps/b/src/deps.ts',
    });
    expect(file.written).toStrictEqual(APP_FILES.map((name) => at('apps/b', name)));
  });

  it('[AL-12] a failed write keeps every file, and the next run adds only what is missing', async () => {
    const own = { 'apps/b/src/deps.ts': '// mine' };
    const dir = await makeProject({ ...appAt('apps/a'), ...appAt('apps/b'), ...own });
    const options = { cwd: dir, layout: 'monorepo', importStyle: 'packages' } as const;
    const full = failingWritePorts((path) => path.endsWith(at('apps/b', 'src/config.ts')));
    const failed = await valueOfOp(generateAppLayout(options, full));
    expect(errorMessage(failed.stopped?.cause)).toContain('disk full');
    expect(failed.written).toStrictEqual(APP_FILES.map((name) => at('apps/a', name)));
    const names = ['config.ts', 'deps.ts', 'index.ts', 'ops'];
    expect(await listDir(dir, 'apps/a/src')).toStrictEqual(names);
    expect(await readFileText(dir, 'apps/b/src/deps.ts')).toBe('// mine');
    const retry = await valueOfOp(generateAppLayout(options, realPorts));
    expect(retry.written).toStrictEqual(['apps/b/src/config.ts', 'apps/b/src/ops/.gitkeep']);
    expect(retry.ownDeps).toStrictEqual(['apps/a/src/deps.ts']);
  });

  it('[AL-13] a stopped layout names what it wrote and gives the first error', async () => {
    const world = worldWith(appAt(''));
    const result = await layoutIn({ ports: failingOn(world, '/src/ops/.gitkeep') });
    expect(errorMessage(result.stopped?.cause)).toBe('disk full');
    expect(result.lines).toStrictEqual([...WROTE_LINES.slice(0, 2), STOPPED_LINE]);
    expect(layoutFilesIn(world)).toStrictEqual(APP_FILES.slice(0, 2));
  });
});

describe('[app-layout] inside upgrade', () => {
  it('[AL-33] upgrade records an unusable ops listing after both writes', async () => {
    const world = pipelineWorld({ 'src/Ops/keep.ts': OWN_CONFIG });
    const { fs } = world.ports;
    let faulted = false;
    const unusableFs = { ...fs };
    Object.defineProperty(unusableFs, 'list', {
      value: async (folder: string): Promise<unknown> => {
        if (folder === at(ROOT, 'src/Ops') && world.writes.length === 2) {
          faulted = true;
          return null;
        }
        return fs.list(folder);
      },
    });
    const ports: Ports = { ...world.ports, fs: unusableFs };
    const failed = await valueOfOp(upgrade(pipelineOptions({ stages: REAL_DEPENDENCIES }), ports));
    const { notes } = record(world);
    expect(faulted).toBe(true);
    expect(failed).toBe(ExitCode.INTERNAL);
    expect(notes).toStrictEqual(
      expect.arrayContaining([
        ...WROTE_LINES.slice(0, 2),
        STOPPED_LINE,
        expect.stringMatching(/could not read|invalid/u),
      ]),
    );
    expect(layoutFilesIn(world)).toStrictEqual(APP_FILES.slice(0, 2));
    expect(world.files.get(at(ROOT, 'src/Ops/keep.ts'))).toBe(OWN_CONFIG);
    expect(world.files.get(at(ROOT, 'package.json'))).not.toContain(WIRE);
  });

  it('[AL-09] upgrade notes and formats the files and adds wire to package.json', async () => {
    const world = pipelineWorld();
    const options = pipelineOptions({ stages: REAL_DEPENDENCIES });
    expect(await valueOfOp(upgrade(options, world.ports))).toBe(ExitCode.OK);
    const { notes } = record(world);
    expect(notes.filter((note) => note.startsWith('init: wrote'))).toStrictEqual(WROTE_LINES);
    const formatted = formattedArgs(world)[0] ?? [];
    expect(formatted).toContain(at(ROOT, 'src/config.ts'));
    expect(formatted).toContain(at(ROOT, 'src/deps.ts'));
    expect(formatted).not.toContain(at(ROOT, 'src/ops/.gitkeep'));
    expect(world.files.get(at(ROOT, 'package.json'))).toContain(WIRE);
  });

  it('[AL-10] a file that cannot be written ends the run, and the next run ends like one good run', async () => {
    const options = pipelineOptions({ stages: REAL_DEPENDENCIES });
    for (const [index, file] of APP_FILES.entries()) {
      const world = pipelineWorld();
      const failed = await valueOfOp(upgrade(options, failingOn(world, at('/', file))));
      expect(failed, file).toBe(ExitCode.INTERNAL);
      const written = WROTE_LINES.slice(0, index);
      const notes = record(world).notes;
      expect(notes).toStrictEqual(
        expect.arrayContaining([...written, ...(index === 0 ? [] : [STOPPED_LINE]), 'disk full']),
      );
      if (index === 0) expect(notes, file).not.toContain(STOPPED_LINE);
      expect(layoutFilesIn(world)).toStrictEqual(APP_FILES.slice(0, index));
      expect(world.files.get(at(ROOT, 'package.json'))).not.toContain(WIRE);
      for (const name of APP_FILES.slice(0, index)) {
        const text = world.files.get(at(ROOT, name)) ?? '';
        const reformatted = text.replaceAll("'", '"').replaceAll(';', '');
        const changed =
          name === 'src/config.ts'
            ? reformatted.replace(
                '{ environment: "development" }',
                '{\n  environment: "development",\n}',
              )
            : reformatted.replace(
                '(config: AppConfig): Wiring',
                '(\n  config: AppConfig,\n): Wiring',
              );
        expect(changed, name).not.toBe(reformatted);
        world.files.set(at(ROOT, name), changed);
      }
      expect(await valueOfOp(upgrade(options, world.ports)), file).toBe(ExitCode.OK);
      expect(layoutFilesIn(world)).toStrictEqual(APP_FILES);
      expect(world.files.get(at(ROOT, 'src/deps.ts'))).toMatch(/from ['"]\.\/config\.ts['"]/u);
      expect(world.files.get(at(ROOT, 'src/config.ts'))).toContain('readConfig');
      expect(world.files.get(at(ROOT, 'package.json'))).toContain(WIRE);
    }
  });

  it('[AL-14] an abort between two files keeps and names them in the record', async () => {
    const world = pipelineWorld();
    const controller = cancellation();
    const { fs } = world.ports;
    const createText: Ports['fs']['createText'] = async (path, content) => {
      await fs.createText?.(path, content);
      if (path.endsWith('/src/deps.ts')) controller.abort(STOP);
    };
    const ports: Ports = { ...world.ports, fs: { ...fs, createText } };
    const ended = await run(upgrade(pipelineOptions(), ports, { signal: controller.signal }));
    expect(ended.kind === 'ok' ? undefined : causeOf(ended)).toBe(STOP);
    expect(layoutFilesIn(world)).toStrictEqual(APP_FILES.slice(0, 2));
    const { notes, filesRewritten } = record(world);
    const named = [...WROTE_LINES.slice(0, 2), STOPPED_LINE, 'aborted: stop now'];
    expect(notes).toStrictEqual(expect.arrayContaining(named));
    expect(filesRewritten).toBe(true);
  });

  it('[AL-30][regression] a kept deps.ts changes no declared version, and one of the user adds no package', async () => {
    const options = pipelineOptions({ stages: REAL_DEPENDENCIES });
    const world = pipelineWorld();
    await valueOfOp(upgrade(options, world.ports));
    const manifest = JSON.stringify({ name: 'app', dependencies: { [WIRE]: '9.9.9' } });
    world.files.set(at(ROOT, 'package.json'), manifest);
    expect(await valueOfOp(upgrade(options, world.ports))).toBe(ExitCode.OK);
    expect(world.files.get(at(ROOT, 'package.json'))).toContain('9.9.9');
    const own = `import { wire } from '${WIRE}';\nexport const app = wire({});\n`;
    const other = pipelineWorld({ 'src/deps.ts': own });
    expect(await valueOfOp(upgrade(options, other.ports))).toBe(ExitCode.OK);
    expect(other.files.get(at(ROOT, 'package.json'))).not.toContain(WIRE);
  });

  it('[AL-11] [regression] upgrade passes the layout, its override and --only to the stage', async () => {
    const apps = { 'nx.json': '{}', ...appAt('apps/a'), ...appAt('apps/b') };
    const every = pipelineWorld(apps);
    await valueOfOp(upgrade(pipelineOptions(), every.ports));
    expect(depsFilesIn(every)).toStrictEqual([
      at(ROOT, 'apps/a/src/deps.ts'),
      at(ROOT, 'apps/b/src/deps.ts'),
    ]);
    const limited = pipelineWorld(apps);
    await valueOfOp(upgrade(pipelineOptions({ only: 'apps/a/**' }), limited.ports));
    expect(depsFilesIn(limited)).toStrictEqual([at(ROOT, 'apps/a/src/deps.ts')]);
    const override = { name: 'app', 'better-effect': { init: { layout: 'single-app' } } };
    const single = pipelineWorld({ ...apps, 'package.json': JSON.stringify(override) });
    await valueOfOp(upgrade(pipelineOptions(), single.ports));
    expect(depsFilesIn(single)).toStrictEqual([at(ROOT, 'src/deps.ts')]);
  });
});
