import { rs } from '@rstest/core';
import { ESLint } from 'eslint';
import { parser, plugin } from 'typescript-eslint';
import { join } from 'node:path';
import { runCheckCommand } from '../../src/check.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './project.ts';
import { promiseOfOp } from '../../src/airlocks/op-promise.ts';

export { cleanupProjects };

export function usePipelineTimeout(): void {
  rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });
}

export const PACKAGE_JSON = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
  'better-effect': {
    companions: {
      '@better-effect/airlock-at-edges': ['packages/kernel/test/support/classifying-airlock.ts'],
    },
  },
});

export const SPEC_TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'es2023',
    lib: ['es2024'],
    module: 'nodenext',
    moduleResolution: 'nodenext',
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
  },
  include: ['**/*.ts'],
});

export const KERNEL_REFERENCE = JSON.stringify({
  extends: '../../tsconfig.json',
  references: [{ path: '../kernel/tsconfig.spec.json' }],
});

export const NO_REFERENCE = JSON.stringify({ extends: '../../tsconfig.json' });

export const HELPER_SOURCE = [
  "import { airlock } from '../../src/airlock.ts';",
  'export function classifyingAirlock<E>(classify: (thrown: unknown) => E) {',
  '  return airlock({ classify });',
  '}',
  '',
].join('\n');

export interface Rewritten {
  readonly text: string;
  readonly lines: readonly string[];
  readonly exitCode: number;
}

export async function fixtureProject(files: Readonly<Record<string, string>>): Promise<string> {
  return makeProject({
    'package.json': PACKAGE_JSON,
    'tsconfig.json': SPEC_TSCONFIG,
    'packages/core/tsconfig.spec.json': KERNEL_REFERENCE,
    'packages/kernel/tsconfig.spec.json': NO_REFERENCE,
    'packages/kernel/test/support/classifying-airlock.ts': HELPER_SOURCE,
    ...files,
  });
}

export async function rewrite(
  dir: string,
  file: string,
  extra: readonly string[] = [],
): Promise<Rewritten> {
  const outcome = await promiseOfOp(
    runCheckCommand(['--fix', '--yes', ...extra], await projectInfo(dir), realPorts),
  );
  return { text: await readFileText(dir, file), lines: outcome.lines, exitCode: outcome.exitCode };
}

export async function bothRulesReport(dir: string, file: string): Promise<number> {
  const eslint = new ESLint({
    cwd: dir,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        plugins: { '@typescript-eslint': plugin },
        rules: {
          '@typescript-eslint/require-await': 'error',
          '@typescript-eslint/promise-function-async': 'error',
        },
        languageOptions: { parser, parserOptions: { projectService: true, tsconfigRootDir: dir } },
      },
    ],
  });
  const results = await eslint.lintFiles([join(dir, file)]);
  return results.reduce((total, result) => total + result.messages.length, 0);
}

export function awaitSource(body: string): string {
  return [
    "import { op } from '@better-effect/core';",
    "import { imported } from './elsewhere.ts';",
    'declare const bug: Error;',
    'declare const flag: boolean;',
    'declare const base: Record<string, number>;',
    'declare const key: string;',
    'declare const config: { value: number };',
    'declare function fail(error: unknown): number;',
    'declare const error: Error;',
    'let counter = 1;',
    'const value = 2;',
    'const make = (): number => 1;',
    `export const a = op('a')(${body});`,
    'export { imported, counter };',
    '',
  ].join('\n');
}
