import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, readlink } from 'node:fs/promises';
import { join } from 'node:path';
import { runCodemod } from '../../src/codemod.ts';
import { nodeFs } from '../../src/node-host.ts';
import type { Fs, Io, Ports } from '../../src/ports.ts';
import type { CheckResult } from '../../src/types.ts';
import type { UpgradeOptions, UpgradeStages } from '../../src/upgrade.ts';
import { runPlan } from '../../src/upgrade/plan.ts';
import { PLAN_FOLDER_PREFIX } from '../../src/upgrade/workspace.ts';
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

export const EFFECT_SITE = [
  "import { Effect } from 'effect';",
  'export const load = (url: string) => Effect.tryPromise(() => fetch(url));',
  '',
].join('\n');

const manifest = (dependencies: Readonly<Record<string, string>>): string =>
  JSON.stringify({ name: 'sample', type: 'module', engines: { node: '>=20' }, dependencies });

export const FILES: Readonly<Record<string, string>> = {
  'package.json': manifest({ effect: '3.0.0' }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'tsconfig.json': FIXTURE_TSCONFIG,
  'src/index.ts': EFFECT_SITE,
  'src/other.ts': 'export const other = 1;\n',
};

export const PLAIN_FILES: Readonly<Record<string, string>> = {
  ...FILES,
  'package.json': manifest({}),
  'src/index.ts': 'export const x = 1;\n',
};

interface Row {
  readonly file: string;
  readonly change: 'added' | 'changed' | 'removed';
  readonly sites: number;
}

export const row = (file: string, change: Row['change'], sites = 0): Row => ({
  file,
  change,
  sites,
});

export const SETUP_CHANGES: readonly Row[] = [
  row('.gitignore', 'added'),
  row('package.json', 'changed'),
  row('src/config.ts', 'added'),
  row('src/deps.ts', 'added'),
  row('src/ops/.gitkeep', 'added'),
  row('src/policies.ts', 'added'),
];

export const CHANGES: readonly Row[] = [
  row('.gitignore', 'added'),
  row('airlocks/unknown.ts', 'added'),
  row('package.json', 'changed'),
  row('src/config.ts', 'added'),
  row('src/deps.ts', 'added'),
  row('src/index.ts', 'changed', 1),
  row('src/ops/.gitkeep', 'added'),
  row('src/policies.ts', 'added'),
];

export const byFile = (rows: readonly Row[]): readonly Row[] =>
  rows.toSorted((leftRow, rightRow) => (leftRow.file < rightRow.file ? -1 : 1));

export const BY_OUTCOME = { exact: 0, inferred: 1, defaulted: 0, fallback: 0 };

export const IGNORE_NOTE =
  'plan: upgrade leaves .gitignore unchanged if a pattern already ignores be-check.jsonl';

const CLEAN_CHECK: CheckResult = {
  findings: [],
  warnings: [],
  clean: true,
  progress: { files: 1, filesWithEffect: 0 },
  exitCode: 0,
};

export const SAME_STAGE_SET: Partial<UpgradeStages> = {
  repair: async () =>
    Promise.resolve({
      rounds: 0,
      changedFiles: [],
      remaining: [],
      unknownFailureSites: [],
      exitCode: 0,
    }),
  check: async () => Promise.resolve(CLEAN_CHECK),
};

export const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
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

async function realStages(overrides: Partial<UpgradeStages> = {}): Promise<Partial<UpgradeStages>> {
  const plugin = await loadRealPlugin();
  return {
    codemod: async (options, ports) => valueOfOp(runCodemod({ ...options, plugin }, ports)),
    ...overrides,
  };
}

export async function realOptions(
  dir: string,
  overrides: Partial<UpgradeStages> = {},
): Promise<UpgradeOptions> {
  return {
    cwd: dir,
    install: false,
    bench: false,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
    stages: await realStages(overrides),
  };
}

export async function optionsFor(
  dir: string,
  overrides: Partial<UpgradeStages> = {},
): Promise<UpgradeOptions> {
  return { ...(await realOptions(dir, overrides)), install: true, bench: true, plan: 'json' };
}

export async function tree(root: string, relative = ''): Promise<Readonly<Record<string, string>>> {
  const found: Record<string, string> = {};
  for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
    const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      found[`${path}/`] = 'dir';
      Object.assign(found, await tree(root, path));
    } else if (entry.isSymbolicLink()) found[path] = `link ${await readlink(join(root, path))}`;
    else
      found[path] = createHash('sha256')
        .update(await readFile(join(root, path)))
        .digest('hex');
  }
  return found;
}

export async function snapshot({ top, dir }: Project): Promise<unknown> {
  return { files: await tree(dir), parent: (await readdir(top)).toSorted() };
}

function changeKind(before: string | undefined, after: string | undefined): string {
  if (before === undefined) return 'added';
  if (after === undefined) return 'removed';
  return 'changed';
}

export function changesBetween(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): readonly { file: string; change: string }[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(
      (file) =>
        !file.endsWith('/') && !file.startsWith('be-migration/') && before[file] !== after[file],
    )
    .toSorted()
    .map((file) => ({ file, change: changeKind(before[file], after[file]) }));
}

export function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? new Map<string, unknown>(Object.entries(value)).get(key)
    : undefined;
}

export const keysOf = (value: unknown): readonly string[] =>
  typeof value === 'object' && value !== null ? Object.keys(value) : [];

export const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

export const parse = (text: string): unknown => JSON.parse(text);

export async function json(dir: string, path: string): Promise<unknown> {
  return parse(await readFile(join(dir, path), 'utf8'));
}

const SECTIONS = ['dependencies', 'devDependencies'];

const dependencyRows = (
  value: unknown,
): readonly { name: string; version: unknown; dev: boolean }[] =>
  SECTIONS.flatMap((section) =>
    Object.entries(field(value, section) ?? {}).map(([name, version]: [string, unknown]) => ({
      name,
      version,
      dev: section === 'devDependencies',
    })),
  );

export function packageChanges(before: unknown, after: unknown): unknown {
  const old = dependencyRows(before);
  const next = dependencyRows(after);
  const lacks = (rows: typeof old, name: string): boolean =>
    rows.every((entry) => entry.name !== name);
  return {
    added: next
      .filter((entry) => lacks(old, entry.name))
      .toSorted((a, b) => (a.name < b.name ? -1 : 1)),
    removed: old
      .filter((entry) => lacks(next, entry.name))
      .toSorted((a, b) => (a.name < b.name ? -1 : 1))
      .map(({ name, version }) => ({ name, version })),
  };
}

interface Planned {
  readonly exitCode: number;
  readonly plan: unknown;
}

export async function planOf(options: UpgradeOptions, ports: Ports = PORTS): Promise<Planned> {
  const result = await valueOfOp(runPlan(options, ports, 'json'));
  return { exitCode: result.exitCode, plan: parse(result.text) };
}

interface Captured {
  readonly io: Io;
  readonly out: string[];
}

export function capture(cwd: string): Captured {
  const out: string[] = [];
  const io: Io = {
    ...PORTS,
    cwd,
    out: (text) => {
      out.push(text);
    },
    err: () => undefined,
  };
  return { io, out };
}

export const withFs = (overrides: Partial<Fs>): Ports => ({
  ...PORTS,
  fs: { ...nodeFs, ...overrides },
});

export const inCopy = (path: string): boolean => path.includes(PLAN_FOLDER_PREFIX);
