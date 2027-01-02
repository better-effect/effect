import { chmod, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { runCodemod } from '../../src/codemod.ts';
import { nodeFs } from '../../src/node-host.ts';
import type { Exec, Fs, Ports } from '../../src/ports.ts';
import type { CheckResult } from '../../src/types.ts';
import type { UpgradeOptions, UpgradeStages } from '../../src/upgrade.ts';
import { runPlan } from '../../src/upgrade/plan.ts';
import { valueOfOp } from './op-value.ts';
import {
  FIXTURE_TSCONFIG,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  realPorts,
  writeTree,
} from './project.ts';

const WORKSPACE = ['core', 'wire', 'cache', 'schedule', 'test'];

export const FILES: Readonly<Record<string, string>> = {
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

export const CONFIG_NOTE =
  'plan: the rslib config was not run, so entry files named only there are not composed';

export const CLEAN_CHECK: CheckResult = {
  findings: [],
  warnings: [],
  clean: true,
  progress: { files: 1, filesWithEffect: 0 },
  exitCode: 0,
};

export interface Project {
  readonly top: string;
  readonly dir: string;
}

export async function project(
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

export function recorder(): Recorder {
  const calls: string[] = [];
  const exec: Exec = {
    run: async (command, args) => {
      calls.push([command, ...args].join(' '));
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    },
  };
  return { exec, calls };
}

export const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

export const withFs = (overrides: Partial<Fs>): Ports => ({
  ...PORTS,
  fs: { ...nodeFs, ...overrides },
});

export async function stagesWith(
  overrides: Partial<UpgradeStages> = {},
): Promise<Partial<UpgradeStages>> {
  const plugin = await loadRealPlugin();
  return {
    codemod: async (options, ports) => valueOfOp(runCodemod({ ...options, plugin }, ports)),
    ...overrides,
  };
}

export function realOptions(dir: string, stages: Partial<UpgradeStages>): UpgradeOptions {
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

export const optionsFor = (dir: string, stages: Partial<UpgradeStages>): UpgradeOptions => ({
  ...realOptions(dir, stages),
  plan: 'text',
});

export async function planWith(
  sample: Project,
  ports: Ports = PORTS,
): Promise<{ readonly exitCode: number; readonly text: string }> {
  return valueOfOp(runPlan(optionsFor(sample.dir, await stagesWith()), ports, 'text'));
}

export const entriesOf = async (dir: string): Promise<readonly string[]> =>
  (await readdir(dir)).toSorted();

export async function withBin(dir: string, script: string): Promise<void> {
  await writeTree(dir, { 'node_modules/.bin/oxfmt': script });
  await chmod(join(dir, 'node_modules', '.bin', 'oxfmt'), 0o755);
}

export const writingScript = (target: string): string => `#!/bin/sh\necho ran > '${target}'\n`;
