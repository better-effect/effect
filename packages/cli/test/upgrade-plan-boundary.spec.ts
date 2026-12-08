import { chmod, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import { nodeFs } from '../src/airlocks/node.ts';
import type { Exec, Fs, Ports } from '../src/ports.ts';
import { bundlerEntriesOf } from '../src/project.ts';
import { runPlan } from '../src/upgrade/plan.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import type { CheckResult } from '../src/types.ts';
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
    run: (command, args) => {
      calls.push([command, ...args].join(' '));
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    },
  };
  return { exec, calls };
}

const PORTS: Ports = {
  ...realPorts,
  git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
};

const withFs = (overrides: Partial<Fs>): Ports => ({ ...PORTS, fs: { ...nodeFs, ...overrides } });

type Extra = (cwd: string, ports: Ports) => Promise<unknown>;

async function stagesWith(
  extra: Extra = () => Promise.resolve(),
  overrides: Partial<UpgradeStages> = {},
): Promise<Partial<UpgradeStages>> {
  const plugin = await loadRealPlugin();
  const codemod = async (
    options: Parameters<UpgradeStages['codemod']>[0],
    ports: Ports,
  ): Promise<CodemodResult> => {
    const result = await runCodemod({ ...options, plugin }, ports);
    await extra(options.cwd, ports);
    return result;
  };
  return { codemod, ...overrides };
}

function realOptions(dir: string, stages: Partial<UpgradeStages>): UpgradeOptions {
  return {
    cwd: dir,
    install: true,
    bench: true,
    gate: false,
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
  extra?: Extra,
  ports: Ports = PORTS,
): Promise<{ readonly exitCode: number; readonly text: string }> {
  return runPlan(optionsFor(sample.dir, await stagesWith(extra)), ports, 'text');
}

const entriesOf = async (dir: string): Promise<readonly string[]> =>
  (await readdir(dir)).toSorted();

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const failure = (reason: string): string => `plan: the run on the copy failed: ${reason}`;

async function withBin(dir: string, script: string): Promise<void> {
  await writeTree(dir, { 'node_modules/.bin/oxfmt': script });
  await chmod(join(dir, 'node_modules', '.bin', 'oxfmt'), 0o755);
}

const writingScript = (target: string): string => `#!/bin/sh\necho ran > '${target}'\n`;

describe('upgrade --plan write boundary', () => {
  it(
    '[UP-18] a write through the linked dependency tree is refused and changes nothing',
    async () => {
      const sample = await project({ ...FILES, 'node_modules/x/sentinel.txt': 'original\n' });
      const sentinel = join(sample.dir, 'node_modules', 'x', 'sentinel.txt');
      const before = await stat(sentinel);
      const parent = await entriesOf(sample.top);

      const result = await planWith(sample, (cwd, ports) =>
        ports.fs.writeText(join(cwd, 'node_modules', 'x', 'sentinel.txt'), 'changed\n'),
      );

      expect(result.exitCode).toBe(7);
      expect(result.text).toContain('plan: refused to write outside the copy: ');
      expect(result.text.trimEnd().endsWith(join('node_modules', 'x', 'sentinel.txt'))).toBe(true);
      expect(await readFile(sentinel, 'utf8')).toBe('original\n');
      expect((await stat(sentinel)).mtimeMs).toBe(before.mtimeMs);
      expect(await entriesOf(sample.top)).toEqual(parent);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-18] an inherited outDir above the project is never written to',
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
      expect(await entriesOf(join(sample.top, 'out'))).toEqual(['sentinel.txt']);
      expect(await readFile(join(sample.top, 'out', 'sentinel.txt'), 'utf8')).toBe('original\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-18] a plan needs no process, so the project formatter and its config never run',
    async () => {
      const sample = await project();
      const sentinel = join(sample.top, 'ran.txt');
      await withBin(sample.dir, writingScript(sentinel));
      await writeTree(sample.dir, {
        'prettier.config.cjs': `require('node:fs').writeFileSync(${JSON.stringify(sentinel)}, 'config');\nmodule.exports = {};\n`,
      });
      const recorded = recorder();

      const result = await planWith(sample, undefined, { ...PORTS, exec: recorded.exec });

      expect(result.exitCode).toBe(0);
      expect(recorded.calls).toEqual([]);
      expect(await exists(sentinel)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [program, args] of [
    ['npm', ['install']],
    ['git', ['commit', '-m', 'x']],
  ] as const) {
    it(
      `[UP-18] a stage that starts ${program} fails the plan and starts nothing`,
      async () => {
        const sample = await project();
        const recorded = recorder();
        const parent = await entriesOf(sample.top);

        const result = await planWith(sample, (cwd, ports) => ports.exec.run(program, args, cwd), {
          ...PORTS,
          exec: recorded.exec,
        });

        expect(result).toEqual({
          exitCode: 7,
          text: `${failure(`plan: refused to start ${program}`)}\n`,
        });
        expect(recorded.calls).toEqual([]);
        expect(await entriesOf(sample.top)).toEqual(parent);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    "[UP-18] the caller's Git port is never called, on a dirty tree too",
    async () => {
      const sample = await project();
      const recorded = recorder();
      const gitCalls: string[] = [];
      const ports: Ports = {
        ...PORTS,
        exec: recorded.exec,
        git: {
          isClean: () => {
            gitCalls.push('isClean');
            return Promise.resolve(false);
          },
          headSha: () => {
            gitCalls.push('headSha');
            return Promise.resolve('abc1234');
          },
        },
      };

      const result = await planWith(sample, undefined, ports);

      expect(result.exitCode).toBe(0);
      expect(gitCalls).toEqual([]);
      expect(recorded.calls).toEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('upgrade --plan stage set', () => {
  it(
    '[UP-19] repair, check, polish and harness never run and the other stages do',
    async () => {
      const sample = await project();
      const ran: string[] = [];
      const installs: (boolean | undefined)[] = [];
      const recorded = recorder();
      const unexpected = (name: string) => (): Promise<never> => {
        ran.push(name);
        return Promise.reject(new Error(`${name} ran`));
      };
      const stages = await stagesWith(undefined, {
        compose: () => {
          ran.push('compose');
          return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
        },
        generate: () => {
          ran.push('generate');
          return Promise.resolve([]);
        },
        planDependencies: (_project, _used, _source, options) => {
          ran.push('planDependencies');
          installs.push(options?.install);
          return { packageJsonPath: 'package.json', changes: [], install: false };
        },
        applyDependencies: (_project, plan) => {
          ran.push('applyDependencies');
          return Promise.resolve({
            changes: plan.changes,
            installCode: undefined,
            installOutput: '',
            exitCode: 0,
          });
        },
        repair: async (info, ports) => {
          ran.push('repair');
          await ports.fs.writeText(join(info.cwd, 'src', 'from-repair.ts'), 'export {};\n');
          return {
            rounds: 1,
            changedFiles: ['src/from-repair.ts'],
            remaining: [],
            unknownFailureSites: [],
            exitCode: 0,
          };
        },
        check: () => {
          ran.push('check');
          return Promise.resolve(CLEAN_CHECK);
        },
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

      const result = await runPlan(options, { ...PORTS, exec: recorded.exec }, 'text');

      expect(result.exitCode).toBe(0);
      expect(ran).toEqual(['compose', 'generate', 'planDependencies', 'applyDependencies']);
      expect(installs).toEqual([false]);
      expect(recorded.calls).toEqual([]);
      expect(result.text).not.toContain('from-repair');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-19] a plan never looks for the formatter binary',
    async () => {
      const sample = await project();
      await withBin(sample.dir, writingScript(join(sample.top, 'ran.txt')));
      const asked: string[] = [];
      const recorded = recorder();
      const ports: Ports = {
        ...withFs({
          exists: (path) => {
            asked.push(path);
            return nodeFs.exists(path);
          },
        }),
        exec: recorded.exec,
      };

      const result = await planWith(sample, undefined, ports);

      expect(result.exitCode).toBe(0);
      expect(asked.filter((path) => path.includes('node_modules/.bin/'))).toEqual([]);
      expect(recorded.calls).toEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-19] [regression] upgrade without --plan still formats with the project formatter',
    async () => {
      const sample = await project();
      await withBin(sample.dir, '#!/bin/sh\nexit 0\n');
      const recorded = recorder();
      const options = realOptions(
        sample.dir,
        await stagesWith(undefined, {
          repair: () =>
            Promise.resolve({
              rounds: 0,
              changedFiles: [],
              remaining: [],
              unknownFailureSites: [],
              exitCode: 0,
            }),
          check: () => Promise.resolve(CLEAN_CHECK),
        }),
      );

      await upgrade(
        { ...options, install: false, bench: false },
        { ...PORTS, exec: recorded.exec },
      );

      expect(recorded.calls.some((call) => call.includes('oxfmt'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

const errnoError = (code: string): Error => Object.assign(new Error(code), { code });

const nodeRealpath = (path: string): Promise<string> =>
  nodeFs.realpath === undefined
    ? Promise.reject(new Error('the Node Fs has no realpath'))
    : nodeFs.realpath(path);

const nodeEntryExists = (path: string): Promise<boolean> =>
  nodeFs.entryExists === undefined
    ? Promise.reject(new Error('the Node Fs has no entryExists'))
    : nodeFs.entryExists(path);

describe('upgrade --plan containment', () => {
  for (const [name, ports] of [
    ['realpath', withFs({ realpath: undefined })],
    ['entryExists', withFs({ entryExists: undefined })],
  ] as const) {
    it(
      `[UP-20] a file system without ${name} is refused before any folder is made`,
      async () => {
        const sample = await project();
        const parent = await entriesOf(sample.top);

        const result = await planWith(sample, undefined, ports);

        expect(result.exitCode).toBe(7);
        expect(result.text.trimEnd()).toBe(
          `plan: cannot confirm containment: the file system has no ${name}`,
        );
        expect(await entriesOf(sample.top)).toEqual(parent);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[UP-20] a path whose resolution fails for another reason than absence is refused',
    async () => {
      const sample = await project();
      const ports = withFs({
        realpath: (path) =>
          path.includes('blocked') ? Promise.reject(errnoError('EACCES')) : nodeRealpath(path),
      });

      const result = await planWith(
        sample,
        (cwd, planPorts) => planPorts.fs.writeText(join(cwd, 'blocked', 'file.ts'), 'x\n'),
        ports,
      );

      expect(result.exitCode).toBe(7);
      expect(result.text).toContain('plan: cannot confirm containment: ');
      expect(result.text.trimEnd().endsWith(join('blocked', 'file.ts'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-20] a path that does not resolve and whose entry lookup rejects is refused before the write',
    async () => {
      const sample = await project();
      const parent = await entriesOf(sample.top);
      const writes: string[] = [];
      const lookups: string[] = [];
      const ports = withFs({
        realpath: (path) =>
          path.includes('unresolved') ? Promise.reject(errnoError('ENOENT')) : nodeRealpath(path),
        entryExists: (path) => {
          lookups.push(path);
          return path.includes('unresolved')
            ? Promise.reject(errnoError('EIO'))
            : nodeEntryExists(path);
        },
        writeText: (path, content) => {
          writes.push(path);
          return nodeFs.writeText(path, content);
        },
      });

      const result = await planWith(
        sample,
        (cwd, planPorts) => planPorts.fs.writeText(join(cwd, 'unresolved', 'file.ts'), 'x\n'),
        ports,
      );

      expect(result.exitCode).toBe(7);
      expect(result.text).toContain('plan: cannot confirm containment: ');
      expect(result.text.trimEnd().endsWith(join('unresolved', 'file.ts'))).toBe(true);
      expect(lookups.some((path) => path.includes('unresolved'))).toBe(true);
      expect(writes.some((path) => path.includes('unresolved'))).toBe(false);
      expect(await entriesOf(sample.top)).toEqual(parent);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [label, target, written] of [
    ['a dangling link', ['outside', 'new.txt'], ['dangling']],
    ['a link to a missing folder', ['outside', 'missing'], ['dangling', 'child.txt']],
  ] as const) {
    it(
      `[UP-20] a write through ${label} that leads outside is refused`,
      async () => {
        const sample = await project(FILES, { 'outside/keep.txt': 'keep\n' });

        const result = await planWith(sample, async (cwd, ports) => {
          await ports.fs.link?.(join(sample.top, ...target), join(cwd, 'dangling'));
          await ports.fs.writeText(join(cwd, ...written), 'x\n');
        });

        expect(result.exitCode).toBe(7);
        expect(result.text).toContain('plan: cannot confirm containment: ');
        expect(await entriesOf(join(sample.top, 'outside'))).toEqual(['keep.txt']);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[UP-20] a new deep file and a rename inside the copy go through',
    async () => {
      const sample = await project({ ...FILES, 'src/old-name.ts': 'export const n = 1;\n' });

      const result = await planWith(sample, async (cwd, ports) => {
        await ports.fs.writeText(join(cwd, 'new', 'deep', 'file.ts'), 'export {};\n');
        await ports.fs.rename(join(cwd, 'src', 'old-name.ts'), join(cwd, 'src', 'new-name.ts'));
      });

      expect(result.exitCode).toBe(0);
      for (const file of ['new/deep/file.ts', 'src/old-name.ts', 'src/new-name.ts']) {
        expect(result.text).toContain(file);
      }
      expect(await exists(join(sample.dir, 'new'))).toBe(false);
      expect(await exists(join(sample.dir, 'src', 'old-name.ts'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-20] the checked path is the written path, so ".." after the linked folder stays in the copy',
    async () => {
      const sample = await project();

      const result = await planWith(sample, (cwd, ports) =>
        ports.fs.writeText(`${cwd}/node_modules/../planted.txt`, 'x\n'),
      );

      expect(result.exitCode).toBe(0);
      expect(result.text).toContain('planted.txt');
      expect(await exists(join(sample.dir, 'planted.txt'))).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-20] a copy root that cannot be resolved ends the plan and is removed',
    async () => {
      const sample = await project();
      const parent = await entriesOf(sample.top);
      const ports = withFs({
        realpath: (path) =>
          /[/\\]\.be-plan-[^/\\]+$/u.test(path)
            ? Promise.reject(errnoError('EACCES'))
            : nodeRealpath(path),
      });

      const result = await planWith(sample, undefined, ports);

      expect(result.exitCode).toBe(7);
      expect(result.text).toContain('plan: cannot confirm containment');
      expect(await entriesOf(sample.top)).toEqual(parent);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [label, from, to] of [
    ['whose source is outside the copy', ['..', 'outside.txt'], ['in.txt']],
    ['whose destination is outside the copy', ['package.json'], ['..', 'moved.json']],
  ] as const) {
    it(
      `[UP-20] a rename ${label} is refused and both ends stay`,
      async () => {
        const sample = await project(FILES, { 'outside.txt': 'outside\n' });
        const parent = await entriesOf(sample.top);

        const result = await planWith(sample, (cwd, ports) =>
          ports.fs.rename(join(cwd, ...from), join(cwd, ...to)),
        );

        expect(result.exitCode).toBe(7);
        expect(result.text).toContain('plan: refused to write outside the copy: ');
        expect(await entriesOf(sample.top)).toEqual(parent);
        expect(await readFile(join(sample.top, 'outside.txt'), 'utf8')).toBe('outside\n');
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }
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
  const stages = await stagesWith(undefined, {
    compose: (info) => {
      entries.push(info.bundlerEntries);
      return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
    },
  });
  const result = await runPlan(optionsFor(sample.dir, stages), PORTS, 'text');
  expect(result.exitCode).toBe(0);
  return { text: result.text, entries };
}

describe('upgrade --plan loads no project module', () => {
  it(
    '[UP-21] the rslib config is not imported, the manifest entry is composed and a note says so',
    async () => {
      const { sample, imported } = await configured();

      const { text, entries } = await composedEntries(sample);

      expect(await exists(imported)).toBe(false);
      expect(text).toContain(CONFIG_NOTE);
      expect(entries).toEqual([['src/cli.ts']]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-21] a project without an rslib config gets no such note',
    async () => {
      const { text } = await composedEntries(await project());

      expect(text).not.toContain(CONFIG_NOTE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UP-21] [regression] the entries of a real run still come from the imported config', async () => {
    const { sample, imported } = await configured();

    const entries = await bundlerEntriesOf(sample.dir, PORTS);

    expect(entries).toEqual(['./src/extra.ts']);
    expect(await exists(imported)).toBe(true);
  });
});

async function codemodRun(
  format: 'none' | undefined,
): Promise<{ readonly result: CodemodResult; readonly calls: readonly string[]; dir: string }> {
  const sample = await project();
  await withBin(sample.dir, '#!/bin/sh\nexit 0\n');
  const recorded = recorder();
  const plugin = await loadRealPlugin();
  const result = await runCodemod(
    {
      cwd: sample.dir,
      files: ['src/index.ts'],
      plugin,
      ...(format === undefined ? {} : { format }),
    },
    { ...PORTS, exec: recorded.exec },
  );
  return { result, calls: recorded.calls, dir: sample.dir };
}

describe('codemod format option', () => {
  it(
    '[UP-22] format none writes the merged files and starts no formatter',
    async () => {
      const { result, calls, dir } = await codemodRun('none');

      expect(result.changedFiles).toEqual(['src/index.ts']);
      expect(result.formatter).toBe('none');
      expect(calls).toEqual([]);
      expect(await readFile(join(dir, 'src', 'index.ts'), 'utf8')).toContain(
        "from '@better-effect/core'",
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-22] [regression] without a format the formatter runs once over the changed files',
    async () => {
      const { result, calls } = await codemodRun(undefined);

      expect(result.formatter).toBe('oxfmt');
      expect(calls).toHaveLength(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
