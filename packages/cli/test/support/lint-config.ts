import { readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configs, filterByCompilerFlags } from '@better-effect/lint';
import type { Ports } from '../../src/ports.ts';
import type { UpgradeStages } from '../../src/upgrade.ts';
import { upgrade } from '../../src/upgrade.ts';
import { valueOfOp } from './op-value.ts';
import { hasFields, isNumber, isStringList, readJson } from './json-read.ts';
import { INSTALLED, FAKE_BASE, fakeStages } from './upgrade-format.ts';
import { makeProject, readFileText, realPorts } from './project.ts';

export const LINT_PACKAGE = '@better-effect/lint';
export const NOTE_PREFIX = 'lint-config: ';
export const OXLINT_DIR = './node_modules/@better-effect/lint/presets/oxlint';
export const STRICT_PATH = `${OXLINT_DIR}/strict.json`;
export const MIGRATE_PATH = `${OXLINT_DIR}/migrate-from-effect.json`;
export const RECOMMENDED_PATH = `${OXLINT_DIR}/recommended.json`;
export const OXLINT_FILE = '.oxlintrc.json';
export const OXLINT_LINE = `"extends": ["${STRICT_PATH}"]`;
export const ESLINT_IMPORT =
  "import { configs as betterEffectConfigs } from '@better-effect/lint';";
export const STRICT_SPREAD = '...betterEffectConfigs.strict,';
export const MIGRATE_SPREAD = "...betterEffectConfigs['migrate-from-effect'],";
export const OFF_RULE = '@better-effect/explicit-return-type';
export const INSTALL_LINE = 'pnpm add -D @better-effect/lint';

const PLAIN_SOURCE = 'export const x = 1;\n';
const EFFECT_SOURCE = "import { Effect } from 'effect';\n\nexport const x = Effect.succeed(1);\n";
const ISOLATED_TSCONFIG = JSON.stringify({
  compilerOptions: { strict: true, isolatedDeclarations: true, declaration: true },
  include: ['src'],
});

export type LintDependency = 'dependencies' | 'devDependencies' | 'none';

export interface SeedOptions {
  readonly lint?: LintDependency;
  readonly tools?: readonly string[];
  readonly effectRemains?: boolean;
  readonly tsconfig?: string;
}

function manifestOf(lint: LintDependency, tools: readonly string[]): string {
  const toolVersions = Object.fromEntries(tools.map((name) => [name, '1.0.0']));
  const lintEntry = { [LINT_PACKAGE]: '1.0.0' };
  return JSON.stringify({
    name: 'sample',
    dependencies: { effect: '3.0.0', ...(lint === 'dependencies' ? lintEntry : {}) },
    devDependencies: { ...toolVersions, ...(lint === 'devDependencies' ? lintEntry : {}) },
  });
}

export async function seed(
  files: Readonly<Record<string, string>> = {},
  options: SeedOptions = {},
): Promise<string> {
  const dir = await makeProject({
    'package.json': manifestOf(options.lint ?? 'devDependencies', options.tools ?? []),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    'src/index.ts': options.effectRemains === true ? EFFECT_SOURCE : PLAIN_SOURCE,
    ...files,
  });
  if (options.tsconfig === 'none') await rm(join(dir, 'tsconfig.json'));
  else if (options.tsconfig !== undefined) {
    await writeFile(join(dir, 'tsconfig.json'), options.tsconfig);
  }
  return dir;
}

export const isolatedDeclarations = (): string => ISOLATED_TSCONFIG;

export function lintPorts(base: Ports = realPorts): Ports {
  return {
    ...base,
    git: {
      isClean: async () => Promise.resolve(true),
      headSha: async () => Promise.resolve('abc1234'),
    },
  };
}

export interface Ran {
  readonly code: number;
  readonly notes: readonly string[];
  readonly stages: readonly string[];
}

const isStoredRun = hasFields({ exitCode: isNumber, notes: isStringList, stages: isStringList });

export async function runUpgrade(
  dir: string,
  ports: Ports = lintPorts(),
  overrides: Partial<UpgradeStages> = {},
): Promise<Ran> {
  const stages = {
    ...fakeStages([], { findings: 0 }, { codemodChanged: [], generated: [], install: INSTALLED }),
    ...overrides,
  };
  const code = await valueOfOp(upgrade({ ...FAKE_BASE, cwd: dir, stages }, ports));
  const stored = readJson(
    await readFileText(dir, 'be-migration/upgrade.json'),
    isStoredRun,
    'upgrade.json',
  );
  return { code, notes: stored.notes, stages: stored.stages };
}

export const lintNotes = (notes: readonly string[]): readonly string[] =>
  notes.filter((note) => note.startsWith(NOTE_PREFIX));

export const noteOf = (
  tool: string,
  file: string,
  presets: string,
  action: string,
  reason = '',
): string => `${NOTE_PREFIX}${tool} ${file} ${presets} ${action}${reason}`;

export async function sourceTree(dir: string): Promise<ReadonlyMap<string, string>> {
  const tree = new Map<string, string>();
  for (const path of await readdir(dir, { recursive: true })) {
    if (path.startsWith('node_modules') || path.startsWith('be-migration')) continue;
    if (!(await stat(join(dir, path))).isFile()) continue;
    tree.set(path, await readFileText(dir, path));
  }
  return tree;
}

const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

export const withoutEntry = (text: string, entry: string): string =>
  text.replace(new RegExp(String.raw`,\s*"${escaped(entry)}"`, 'u'), '');

export const withoutSpread = (text: string, spread: string): string =>
  text.replace(new RegExp(String.raw`\s*${escaped(spread)}`, 'u'), '');

export function leftOutLine(): string {
  const { leftOut } = filterByCompilerFlags(configs.strict, { isolatedDeclarations: true });
  return leftOut[0]?.line ?? '';
}
