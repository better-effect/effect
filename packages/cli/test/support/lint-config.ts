import { rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { unreachable } from '@better-effect/core';
import plugin, { filterByCompilerFlags } from '@better-effect/lint';
import type { Ports } from '../../src/ports.ts';
import { DEFAULT_STAGES, upgrade } from '../../src/upgrade.ts';
import type { UpgradeStages } from '../../src/upgrade.ts';
import { hasFields, isListOf, isNumber, isPresent, isStringList, readJson } from './json-read.ts';
import { valueOfOp } from './op-value.ts';
import { PACKAGES_DIR, makeProject, readFileText, realPorts } from './project.ts';
import { FAKE_BASE, INSTALLED, fakeStages } from './upgrade-format.ts';

export const LINT_PACKAGE = '@better-effect/lint';
export const TS_PACKAGE = 'typescript-eslint';
export const NOTE_PREFIX = 'lint-config: ';
export const OXLINT_DIR = './node_modules/@better-effect/lint/presets/oxlint';
export const STRICT_PATH = `${OXLINT_DIR}/strict.json`;
export const MIGRATE_PATH = `${OXLINT_DIR}/migrate-from-effect.json`;
export const RECOMMENDED_PATH = `${OXLINT_DIR}/recommended.json`;
export const OXLINT_FILE = '.oxlintrc.json';
export const ESLINT_FILE = 'eslint.config.mjs';
export const OXLINT_LINE = `"extends": ["${STRICT_PATH}"]`;
export const ESLINT_IMPORT = "import betterEffect from '@better-effect/lint';";
export const TS_IMPORT = "import tseslint from 'typescript-eslint';";
export const STRICT_SPREAD = '...betterEffect.configs.strict,';
export const MIGRATE_SPREAD = "...betterEffect.configs['migrate-from-effect'],";
export const TS_ENTRY =
  "{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, plugins: { '@typescript-eslint': tseslint.plugin } },";
export const ESLINT_STRICT_CREATED = `${ESLINT_IMPORT}\n${TS_IMPORT}\n\nexport default [\n  ${STRICT_SPREAD}\n  ${TS_ENTRY}\n];\n`;
export const OFF_RULE = '@better-effect/explicit-return-type';
export const NAMESPACE_RULE = '@typescript-eslint/no-namespace';
export const INSTALL_LINE = 'pnpm add -D @better-effect/lint';

const PLAIN_SOURCE = 'export const x = 1;\n';
const EFFECT_SOURCE = "import { Effect } from 'effect';\n\nexport const x = Effect.succeed(1);\n";
const NAMESPACE_SOURCE = 'namespace Demo {\n  export const value: number = 42;\n}\n';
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
    lintConfig: DEFAULT_STAGES.lintConfig,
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

export const noteOf = (tool: string, file: string, presets: string, action: string): string =>
  `${NOTE_PREFIX}${tool} ${file} ${presets} ${action}`;

export const occurrences = (text: string, part: string): number => text.split(part).length - 1;

const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

export const withoutEntry = (text: string, entry: string): string =>
  text.replace(new RegExp(String.raw`,\s*"${escaped(entry)}"`, 'u'), '');

export const withoutSpread = (text: string, spread: string): string =>
  text.replace(new RegExp(String.raw`\s*${escaped(spread)}`, 'u'), '');

export function leftOutLine(): string {
  const { leftOut } = filterByCompilerFlags(plugin.configs.strict, { isolatedDeclarations: true });
  return leftOut[0]?.line ?? unreachable('strict leaves no rule out under isolatedDeclarations');
}

const isLintReport = isListOf(
  hasFields({ fatalErrorCount: isNumber, messages: isListOf(hasFields({ ruleId: isPresent })) }),
);

export interface Linted {
  readonly code: number;
  readonly namespace: readonly unknown[];
  readonly fatal: number;
}

export async function lintTypeScript(config: string): Promise<Linted> {
  const dir = await makeProject({ [ESLINT_FILE]: config, 'a.ts': NAMESPACE_SOURCE });
  const cli = join(PACKAGES_DIR, 'cli');
  await symlink(join(cli, 'node_modules'), join(dir, 'node_modules'), 'dir');
  const manifest = createRequire(join(cli, 'package.json')).resolve('eslint/package.json');
  const ran = await realPorts.exec.run(
    process.execPath,
    [join(dirname(manifest), 'bin', 'eslint.js'), '--format', 'json', 'a.ts'],
    dir,
  );
  const output = ran.stdout === '' ? '[]' : ran.stdout;
  const results = readJson(output, isLintReport, 'the ESLint report');
  return {
    code: ran.code,
    namespace: results
      .flatMap((result) => result.messages.map((message) => message.ruleId))
      .filter((rule) => rule === NAMESPACE_RULE),
    fatal: results.reduce((total, result) => total + result.fatalErrorCount, 0),
  };
}
