import { symlink } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { ESLint } from 'eslint';
import { tscCommand } from '../../src/repair.ts';
import { PACKAGES_DIR, linkWorkspace, listDir, makeProject, realPorts } from './project.ts';

export const EDGE_RULE = '@better-effect/airlock-at-edges';

export const textOf = (...rows: readonly string[]): string => [...rows, ''].join('\n');

export const HELPER_TEXT: string = textOf(
  `import { airlock } from '@better-effect/core';`,
  `import type { Airlock } from '@better-effect/core';`,
  ``,
  `export function noRetryAirlock<E>(classify: (thrown: unknown) => E): Airlock<E> {`,
  `  return airlock({ classify, retryOnError: false });`,
  `}`,
);

const STUB_MANIFEST = 'node_modules/@better-effect/core/package.json';

export const CORE_STUB: Readonly<Record<string, string>> = Object.freeze({
  [STUB_MANIFEST]: JSON.stringify({
    name: '@better-effect/core',
    type: 'module',
    exports: { '.': { types: './index.d.ts', default: './index.js' } },
  }),
  'node_modules/@better-effect/core/index.js': textOf('export const airlock = () => () => 0;'),
  'node_modules/@better-effect/core/index.d.ts': textOf(
    `export type Airlock<E> = <V>(call: () => Promise<V>) => { readonly value: V; readonly error: E };`,
    `export declare function airlock<E>(options: { classify: (thrown: unknown) => E; retryOnError?: boolean }): Airlock<E>;`,
  ),
});

export function emittingConfig(
  compilerOptions: Readonly<Record<string, unknown>>,
  rest: Readonly<Record<string, unknown>> = { include: ['src'] },
): string {
  return JSON.stringify({
    compilerOptions: {
      target: 'es2023',
      lib: ['es2023', 'dom'],
      module: 'nodenext',
      moduleResolution: 'nodenext',
      types: [],
      strict: true,
      outDir: 'dist',
      ...compilerOptions,
    },
    ...rest,
  });
}

export function eslintConfigOf(
  preset: string,
  rules: Readonly<Record<string, unknown>> = {},
): string {
  return textOf(
    `import { configs } from '@better-effect/lint';`,
    `import tseslint from 'typescript-eslint';`,
    `export default [`,
    `  { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, plugins: { '@typescript-eslint': tseslint.plugin } },`,
    `  ...configs['${preset}'],`,
    `  { files: ['**/*.ts'], rules: ${JSON.stringify(rules)} },`,
    `];`,
  );
}

export async function presetProject(
  preset: string,
  files: Readonly<Record<string, string>>,
): Promise<string> {
  const dir = await makeProject({
    'package.json': JSON.stringify({ type: 'module' }),
    'eslint.config.mjs': eslintConfigOf(preset),
    ...files,
  });
  const hasStub = Object.hasOwn(files, STUB_MANIFEST);
  await linkWorkspace(dir, hasStub ? ['lint', 'kernel'] : ['lint', 'core', 'kernel']);
  await symlink(
    join(PACKAGES_DIR, 'cli', 'node_modules', 'typescript-eslint'),
    join(dir, 'node_modules', 'typescript-eslint'),
  );
  return dir;
}

export async function lintProject(
  dir: string,
): Promise<Readonly<Record<string, readonly string[]>>> {
  const results = await new ESLint({ cwd: dir }).lintFiles(['**/*.ts']);
  return Object.fromEntries(
    results.map((result) => [
      relative(dir, result.filePath).split(sep).join('/'),
      result.messages.map((message) => String(message.ruleId)),
    ]),
  );
}

export async function edgeFindings(dir: string): Promise<readonly string[]> {
  const byFile = await lintProject(dir);
  return Object.entries(byFile)
    .filter(([, rules]) => rules.includes(EDGE_RULE))
    .map(([file]) => file);
}

export async function emitProject(
  dir: string,
): Promise<{ readonly codes: readonly string[]; readonly dist: readonly string[] }> {
  const { command, args } = await tscCommand(dir);
  const { stdout } = await realPorts.exec.run(
    command,
    [...args, '--pretty', 'false', '-p', 'tsconfig.json'],
    dir,
  );
  const codes = [...stdout.matchAll(/error TS([0-9]+)/g)].map((match) => match[1] ?? '');
  return { codes: [...new Set(codes)].toSorted(), dist: await listDir(dir, 'dist') };
}
