import { chmod, mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import { planDependencies } from '../src/deps.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Exec, Fs, Ports } from '../src/ports.ts';
import { bundlerEntriesOf } from '../src/project.ts';
import type { CheckResult } from '../src/types.ts';
import { DEFAULT_STAGES, upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import { runPlan } from '../src/upgrade/plan.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  realPorts,
  writeTree,
} from './support/project.ts';

afterAll(cleanupProjects);

const WORKSPACE = ['core', 'wire', 'cache', 'schedule', 'test'];

const FILES: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({
    name: 'sample',
    type: 'module',
    main: 'dist/index.js',
    engines: { node: '>=20' },
    dependencies: { effect: '3.0.0' },
  }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'tsconfig.json': FIXTURE_TSCONFIG,
  'src/index.ts': [
    "import { Effect } from 'effect';",
    'export const load = (url: string) => Effect.tryPromise(() => fetch(url));',
    '',
  ].join('\n'),
};

const CONFIG_NOTE =
  'plan: the rslib config was not run, so entry files named only there are not composed';

const CLEAN_CHECK: CheckResult = {
  findings: [],
  warnings: [],
  clean: true,
  progress: { files: 1, filesWithEffect: 0 },
  exitCode: 0,
};

interface Project {
  readonly top: string;
  readonly dir: string;
}

async function project(
  files: Readonly<Record<string, string>> = FILES,
  outside: Readonly<Record<string, string>> = {},
): Promise<Project> {
  const top = await makeProject({});
  const dir = join(top, 'proj');
  await mkdir(join(dir, '.git'), { recursive: true });
  await writeTree(dir, files);
  await writeTree(top, outside);
  await linkWorkspace(dir, WORKSPACE);
  return { top, dir };
}

interface Recorder {
  readonly exec: Exec;
  readonly calls: string[];
}

function recorder(): Recorder {
  const calls: string[] = [];
  const exec: Exec = {
    run: async (command, args) => {
      calls.push([command, ...args].join(' '));
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    },
  };
  return { exec, calls };
}

const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

const withFs = (overrides: Partial<Fs>): Ports => ({ ...PORTS, fs: { ...nodeFs, ...overrides } });

async function stagesWith(overrides: Partial<UpgradeStages> = {}): Promise<Partial<UpgradeStages>> {
  const plugin = await loadRealPlugin();
  return {
    codemod: async (options, ports) => valueOfOp(runCodemod({ ...options, plugin }, ports)),
    ...overrides,
  };
}

function realOptions(dir: string, stages: Partial<UpgradeStages>): UpgradeOptions {
  return {
    cwd: dir,
    install: true,
    bench: true,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
    stages,
  };
}

const optionsFor = (dir: string, stages: Partial<UpgradeStages>): UpgradeOptions => ({
  ...realOptions(dir, stages),
  plan: 'text',
});

async function planWith(
  sample: Project,
  ports: Ports = PORTS,
): Promise<{ readonly exitCode: number; readonly text: string }> {
  return valueOfOp(runPlan(optionsFor(sample.dir, await stagesWith()), ports, 'text'));
}

const entriesOf = async (dir: string): Promise<readonly string[]> =>
  (await readdir(dir)).toSorted();

async function withBin(dir: string, script: string): Promise<void> {
  await writeTree(dir, { 'node_modules/.bin/oxfmt': script });
  await chmod(join(dir, 'node_modules', '.bin', 'oxfmt'), 0o755);
}

const writingScript = (target: string): string => `#!/bin/sh\necho ran > '${target}'\n`;

describe('upgrade --plan write boundary', () => {
  it(
    '[UPB-01] UP-18 an inherited outDir above the project is never written to',
    async () => {
      const sample = await project(
        {
          ...FILES,
          'tsconfig.json': JSON.stringify({
            extends: '../base.json',
            include: ['src', 'airlocks'],
          }),
        },
        {
          'base.json': JSON.stringify({
            compilerOptions: {
              strict: true,
              module: 'nodenext',
              allowImportingTsExtensions: true,
              noEmit: true,
              outDir: 'out',
              tsBuildInfoFile: 'out/build.tsbuildinfo',
            },
          }),
          'out/sentinel.txt': 'original\n',
        },
      );

      const result = await planWith(sample);

      expect(result.exitCode).toBe(0);
      expect(await entriesOf(join(sample.top, 'out'))).toStrictEqual(['sentinel.txt']);
      expect(await readFile(join(sample.top, 'out', 'sentinel.txt'), 'utf8')).toBe('original\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-02] UP-18 a plan needs no process, so the project formatter and its config never run',
    async () => {
      const sample = await project();
      const sentinel = join(sample.top, 'ran.txt');
      await withBin(sample.dir, writingScript(sentinel));
      await writeTree(sample.dir, {
        'prettier.config.cjs': `require('node:fs').writeFileSync(${JSON.stringify(sentinel)}, 'config');\nmodule.exports = {};\n`,
      });
      const recorded = recorder();

      const result = await planWith(sample, { ...PORTS, exec: recorded.exec });

      expect(result.exitCode).toBe(0);
      expect(recorded.calls).toStrictEqual([]);
      expect(await nodeFs.exists(sentinel)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('upgrade --plan stage set', () => {
  it(
    '[UPB-03] UP-19 repair, check, polish and harness never run and the other stages do in order',
    async () => {
      const sample = await project();
      const ran: string[] = [];
      const installs: (boolean | undefined)[] = [];
      const recorded = recorder();
      const plugin = await loadRealPlugin();
      const unexpected = (name: string) => async (): Promise<never> => {
        ran.push(name);
        return Promise.reject(new Error(`${name} ran`));
      };
      const stages = await stagesWith({
        init: async (...args) => {
          ran.push('init');
          return DEFAULT_STAGES.init(...args);
        },
        appLayout: async (...args) => {
          ran.push('appLayout');
          return DEFAULT_STAGES.appLayout(...args);
        },
        codemod: async (options, ports) => {
          ran.push('codemod');
          return DEFAULT_STAGES.codemod({ ...options, plugin }, ports);
        },
        compose: async () => {
          ran.push('compose');
          return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
        },
        generate: async () => {
          ran.push('generate');
          return Promise.resolve([]);
        },
        planDependencies: (info, used, source, options) => {
          ran.push('planDependencies');
          installs.push(options?.install);
          return planDependencies(info, used, source, options);
        },
        applyDependencies: async (_info, plan) => {
          ran.push('applyDependencies');
          return Promise.resolve({
            changes: plan.changes,
            installCode: undefined,
            installOutput: '',
            exitCode: 0,
          });
        },
        repair: unexpected('repair'),
        check: unexpected('check'),
        polish: unexpected('polish'),
        harness: unexpected('harness'),
      });
      const options: UpgradeOptions = {
        ...optionsFor(sample.dir, stages),
        polish: {
          harness: {
            name: 'claude-code',
            promptFile: 'prompt.md',
            promptHash: 'hash',
            version: unexpected('harness version'),
            fix: unexpected('harness fix'),
          },
        },
      };

      const result = await valueOfOp(runPlan(options, { ...PORTS, exec: recorded.exec }, 'text'));

      expect(result.exitCode).toBe(0);
      expect(ran).toStrictEqual([
        'init',
        'appLayout',
        'codemod',
        'compose',
        'generate',
        'planDependencies',
        'applyDependencies',
      ]);
      expect(installs).toStrictEqual([false]);
      expect(recorded.calls).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-04] UP-19 a plan never looks for the formatter binary',
    async () => {
      const sample = await project();
      await withBin(sample.dir, writingScript(join(sample.top, 'ran.txt')));
      const asked: string[] = [];
      const recorded = recorder();
      const ports: Ports = {
        ...withFs({
          exists: async (path) => {
            asked.push(path);
            return nodeFs.exists(path);
          },
        }),
        exec: recorded.exec,
      };

      const result = await planWith(sample, ports);

      expect(result.exitCode).toBe(0);
      expect(asked.filter((path) => path.includes('node_modules/.bin/'))).toStrictEqual([]);
      expect(recorded.calls).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-05][regression] UP-19 upgrade without --plan still formats with the project formatter',
    async () => {
      const sample = await project();
      await withBin(sample.dir, '#!/bin/sh\nexit 0\n');
      const recorded = recorder();
      const options = realOptions(
        sample.dir,
        await stagesWith({
          repair: async () =>
            Promise.resolve({
              rounds: 0,
              changedFiles: [],
              remaining: [],
              unknownFailureSites: [],
              exitCode: 0,
            }),
          check: async () => Promise.resolve(CLEAN_CHECK),
        }),
      );

      await valueOfOp(
        upgrade({ ...options, install: false, bench: false }, { ...PORTS, exec: recorded.exec }),
      );

      expect(recorded.calls.some((call) => call.includes('oxfmt'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

async function configured(): Promise<{ readonly sample: Project; readonly imported: string }> {
  const sample = await project({
    ...FILES,
    'package.json': JSON.stringify({
      name: 'sample',
      type: 'module',
      main: 'dist/cli.js',
      engines: { node: '>=20' },
      dependencies: { effect: '3.0.0' },
    }),
    'src/cli.ts': 'export const cli = 1;\n',
  });
  const imported = join(sample.top, 'imported.txt');
  await writeTree(sample.dir, {
    'rslib.config.mjs': [
      "import { writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(imported)}, 'imported');`,
      "export default { source: { entry: { extra: './src/extra.ts' } } };",
      '',
    ].join('\n'),
  });
  return { sample, imported };
}

async function composedEntries(
  sample: Project,
): Promise<{ readonly text: string; readonly entries: readonly (readonly string[])[] }> {
  const entries: (readonly string[])[] = [];
  const stages = await stagesWith({
    compose: async (info) => {
      entries.push(info.bundlerEntries);
      return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
    },
  });
  const result = await valueOfOp(runPlan(optionsFor(sample.dir, stages), PORTS, 'text'));
  expect(result.exitCode).toBe(0);
  return { text: result.text, entries };
}

describe('upgrade --plan loads no project module', () => {
  it(
    '[UPB-06] UP-21 the rslib config is not imported, the manifest entry is composed and a note says so',
    async () => {
      const { sample, imported } = await configured();

      const { text, entries } = await composedEntries(sample);

      expect(await nodeFs.exists(imported)).toBe(false);
      expect(text).toContain(CONFIG_NOTE);
      expect(entries).toStrictEqual([['src/cli.ts']]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-07] UP-21 a project without an rslib config gets no such note',
    async () => {
      const { text } = await composedEntries(await project());

      expect(text).not.toContain(CONFIG_NOTE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UPB-08][regression] UP-21 the entries of a real run still come from the imported config', async () => {
    const { sample, imported } = await configured();

    const entries = await valueOfOp(bundlerEntriesOf(sample.dir, PORTS));

    expect(entries).toStrictEqual(['./src/extra.ts']);
    expect(await nodeFs.exists(imported)).toBe(true);
  });
});

async function codemodRun(
  format: 'none' | undefined,
  source = FILES['src/index.ts'] ?? '',
): Promise<{ readonly result: CodemodResult; readonly calls: readonly string[]; dir: string }> {
  const sample = await project({ ...FILES, 'src/index.ts': source });
  await withBin(sample.dir, '#!/bin/sh\nexit 0\n');
  const recorded = recorder();
  const plugin = await loadRealPlugin();
  const result = await valueOfOp(
    runCodemod(
      {
        cwd: sample.dir,
        files: ['src/index.ts'],
        plugin,
        ...(format === undefined ? {} : { format }),
      },
      { ...PORTS, exec: recorded.exec },
    ),
  );
  return { result, calls: recorded.calls, dir: sample.dir };
}

describe('codemod format option', () => {
  it(
    '[UPB-09] UP-22 format none writes the merged files and starts no formatter',
    async () => {
      const { result, calls, dir } = await codemodRun(
        'none',
        [
          "import { airlock } from '@better-effect/core';",
          "import { panic } from '@better-effect/core';",
          "import { Effect } from 'effect';",
          'export const plain = () => Effect.runPromise(Effect.succeed(1));',
          'export const kept = [airlock, panic];',
          '',
        ].join('\n'),
      );

      expect(result.changedFiles).toStrictEqual(['src/index.ts']);
      expect(result.formatter).toBe('none');
      expect(calls).toStrictEqual([]);
      const source = await readFile(join(dir, 'src', 'index.ts'), 'utf8');
      const coreImports = source
        .split('\n')
        .filter((line) => line.startsWith('import ') && line.includes("'@better-effect/core'"));
      expect(coreImports).toHaveLength(1);
      expect(coreImports[0]).toMatch(/\bairlock\b/u);
      expect(coreImports[0]).toMatch(/\bpanic\b/u);
      expect(coreImports[0]).toMatch(/\bop\b/u);
      expect(coreImports[0]).toMatch(/\brun\b/u);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-10][regression] UP-22 without a format the formatter runs once over the changed files',
    async () => {
      const { result, calls } = await codemodRun(undefined);

      expect(result.formatter).toBe('oxfmt');
      expect(calls.map((call) => call.includes('oxfmt'))).toStrictEqual([true]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
