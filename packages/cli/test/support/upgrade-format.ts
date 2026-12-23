import { chmod, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { expect } from '@rstest/core';
import type { CodemodResult } from '../../src/codemod.ts';
import { ExitCode } from '../../src/exit-codes.ts';
import type { ExecResult, Ports } from '../../src/ports.ts';
import type { CheckResult, GeneratedFile } from '../../src/types.ts';
import type { UpgradeOptions, UpgradeStages } from '../../src/upgrade.ts';
import { fakeWorld } from './fake-ports.ts';
import type { ExecCall, FakeWorld } from './fake-ports.ts';
import { OXFMT_WRAPPER, makeProject, readFileText, realPorts } from './project.ts';

const OK: ExecResult = { code: 0, stdout: '', stderr: '' };
export const BOOM: ExecResult = { code: 2, stdout: '', stderr: 'boom\n' };

export function withFindings(count: number): CheckResult {
  return {
    findings: Array.from({ length: count }, (_, i) => ({
      rule: 'CK-01',
      file: 'src/index.ts',
      line: i + 1,
      message: 'left',
    })),
    warnings: [],
    clean: count === 0,
    progress: { files: 1, filesWithEffect: count },
    exitCode: count === 0 ? 0 : 1,
  };
}

function codemodResult(changedFiles: readonly string[]): CodemodResult {
  return { passes: 1, changedFiles, residual: [], maxPassesReached: false, errors: [] };
}

function repairResult(): Awaited<ReturnType<UpgradeStages['repair']>> {
  return { rounds: 0, changedFiles: [], remaining: [], unknownFailureSites: [], exitCode: 0 };
}

type Applied = Awaited<ReturnType<UpgradeStages['applyDependencies']>>;

export const INSTALLED: Applied = {
  changes: [],
  installCode: undefined,
  installOutput: '',
  exitCode: 0,
};
export const INSTALL_FAILED: Applied = {
  changes: [],
  installCode: 1,
  installOutput: 'registry down',
  exitCode: ExitCode.INTERNAL,
};

export interface StageChoices {
  readonly codemodChanged: readonly string[];
  readonly generated: readonly GeneratedFile[];
  readonly install: Applied;
}

export function fakeStages(
  log: string[],
  state: { findings: number },
  choices: StageChoices,
): Partial<UpgradeStages> {
  return {
    codemod: async () => Promise.resolve(codemodResult(choices.codemodChanged)),
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    generate: async () => Promise.resolve(choices.generated),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async () => Promise.resolve(choices.install),
    lintConfig: async () => Promise.resolve({ outcomes: [], changedFiles: [], notes: [] }),
    repair: async () => Promise.resolve(repairResult()),
    check: async () => {
      log.push('check');
      return Promise.resolve(withFindings(state.findings));
    },
  };
}

const CWD = '/work/app';
const BIN = `${CWD}/node_modules/.bin/`;

const FAKE_FILES: Readonly<Record<string, string>> = {
  [`${CWD}/package.json`]: JSON.stringify({ name: 'app', dependencies: { effect: '3.0.0' } }),
  [`${CWD}/pnpm-lock.yaml`]: 'lockfileVersion: 9\n',
  [`${CWD}/tsconfig.json`]: '{}',
  [`${CWD}/src/index.ts`]: 'export const x = 1;\n',
  [`${CWD}/src/keep.ts`]: 'export const k = 1;\n',
  [`${CWD}/src/polished.ts`]: 'export const p = 1;\n',
  [`${CWD}/src/a.ts`]: 'export const a = 1;\n',
  [`${CWD}/src/b.ts`]: 'export const b = 1;\n',
  [`${CWD}/src/c.ts`]: 'export const c = 1;\n',
  [`${CWD}/src/d.ts`]: 'export const d = 1;\n',
  [`${CWD}/src/e.ts`]: 'export const e = 1;\n',
  [`${CWD}/src/f.ts`]: 'export const f = 1;\n',
  [`${CWD}/src/migrated/log.ts`]: 'export const l = 1;\n',
};

export const FAKE_BASE: UpgradeOptions = {
  cwd: CWD,
  install: false,
  bench: false,
  reportDir: 'be-migration',
  timeout: 'wait-for-cleanup',
  importStyle: 'packages',
  allowNodeMismatch: false,
  nodeVersion: 'v24.0.0',
};

export const RECORD = `${CWD}/be-migration/upgrade.json`;

export function formatterWorld(
  log: string[],
  bins: readonly string[],
  answer: ExecResult = OK,
): FakeWorld {
  const files: Record<string, string> = { ...FAKE_FILES };
  for (const bin of bins) files[`${BIN}${bin}`] = '';
  return fakeWorld({
    files,
    exec: (call) => {
      if (!call.command.startsWith(BIN)) return OK;
      log.push('format');
      return answer;
    },
  });
}

export function formatterCalls(w: FakeWorld): readonly ExecCall[] {
  return w.execCalls.filter((call) => call.command.startsWith(BIN));
}

export function formattedArgs(w: FakeWorld): readonly (readonly string[])[] {
  return formatterCalls(w).map((call) => call.args.toSorted());
}

export interface StoredUpgrade {
  readonly exitCode: number;
  readonly notes: readonly string[];
  readonly filesRewritten: boolean;
  readonly node: { readonly mismatch: boolean; readonly allowed: boolean };
  readonly harness: { readonly exitCode: number } | undefined;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isStoredNode = (value: unknown): value is StoredUpgrade['node'] =>
  isRecord(value) &&
  typeof value['mismatch'] === 'boolean' &&
  typeof value['allowed'] === 'boolean';

const isStoredHarness = (value: unknown): value is { readonly exitCode: number } =>
  isRecord(value) && typeof value['exitCode'] === 'number';

export function record(w: FakeWorld): StoredUpgrade {
  const text = w.files.get(RECORD);
  expect(text, 'no upgrade.json written').toBeDefined();
  const parsed: unknown = JSON.parse(String(text));
  if (!isRecord(parsed)) return unreachable('upgrade.json is not an object');
  const { exitCode, notes, filesRewritten, node, harness } = parsed;
  if (
    typeof exitCode !== 'number' ||
    !Array.isArray(notes) ||
    !notes.every((note: unknown) => typeof note === 'string') ||
    typeof filesRewritten !== 'boolean' ||
    !isStoredNode(node) ||
    (harness !== undefined && !isStoredHarness(harness))
  ) {
    return unreachable('upgrade.json lacks exitCode, notes, filesRewritten, node or harness');
  }
  return { exitCode, notes, filesRewritten, node, harness };
}

export const inSrc = (file: string): string => `${CWD}/${file}`;

const OXFMT_CONFIG = `${JSON.stringify(
  { printWidth: 100, singleQuote: true, ignorePatterns: ['pnpm-lock.yaml'] },
  null,
  2,
)}\n`;

const MIGRATED =
  "import { consoleLogger } from './migrated/log.ts';\n\nexport const log = consoleLogger();\n";

export async function oxfmtProject(): Promise<string> {
  const dir = await makeProject({
    'package.json': JSON.stringify({ name: 'sample', dependencies: { effect: '3.0.0' } }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    '.oxfmtrc.json': OXFMT_CONFIG,
    'src/index.ts': "import { Effect } from 'effect';\n\nexport const x = Effect.succeed(1);\n",
    'node_modules/.bin/oxfmt': OXFMT_WRAPPER,
  });
  await chmod(join(dir, 'node_modules', '.bin', 'oxfmt'), 0o755);
  await realPorts.exec.run(join(dir, 'node_modules', '.bin', 'oxfmt'), [], dir);
  return dir;
}

export async function formatCheck(dir: string): Promise<ExecResult> {
  return realPorts.exec.run(join(dir, 'node_modules', '.bin', 'oxfmt'), ['--check'], dir);
}

export function projectPorts(): Ports {
  return {
    ...realPorts,
    git: {
      isClean: async () => Promise.resolve(true),
      headSha: async () => Promise.resolve('abc1234'),
    },
  };
}

export async function sourceTree(dir: string): Promise<ReadonlyMap<string, string>> {
  const tree = new Map<string, string>();
  for (const path of await readdir(dir, { recursive: true })) {
    if (path.startsWith('node_modules') || path.startsWith('be-migration')) continue;
    if (!(await stat(join(dir, path))).isFile()) continue;
    tree.set(path, await readFileText(dir, path));
  }
  return tree;
}

export function realStages(dir: string, ports: Ports, install: Applied): Partial<UpgradeStages> {
  const index = join(dir, 'src', 'index.ts');
  const polished = join(dir, 'src', 'polished.ts');
  return {
    codemod: async () => {
      const text = await ports.fs.readText(index);
      if (!text.includes("from 'effect'")) return codemodResult([]);
      await ports.fs.writeText(index, MIGRATED);
      return codemodResult(['src/index.ts']);
    },
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async () => Promise.resolve(install),
    repair: async () => Promise.resolve(repairResult()),
    check: async () => withFindings((await ports.fs.exists(polished)) ? 0 : 1),
  };
}

export async function expectFormatCheckPasses(dir: string): Promise<void> {
  const checked = await formatCheck(dir);
  expect(`${checked.stdout}${checked.stderr}`).not.toMatch(/src\/|be-migration\//);
  expect(checked.code).toBe(0);
}
