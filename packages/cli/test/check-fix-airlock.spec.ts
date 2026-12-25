import { afterAll, describe, expect, it } from '@rstest/core';
import {
  LEFT_CLASSIFY_OPTIONS,
  LEFT_CLASSIFY_SHAPE,
  LEFT_HELPER_UNREACHABLE,
} from '../src/check/fix-sites.ts';
import {
  usePipelineTimeout,
  cleanupProjects,
  fixtureProject,
  rewrite,
} from './support/check-fix-sites.ts';
import { loadRealPlugin } from './support/project.ts';
import { ESLint } from 'eslint';
import { parser } from 'typescript-eslint';
import { join } from 'node:path';

usePipelineTimeout();

afterAll(cleanupProjects);

const FILE = 'packages/core/test/a.spec.ts';
const HELPER =
  "import { classifyingAirlock } from '../../kernel/test/support/classifying-airlock.ts';";
const NO_FIXES = 'check --fix: no mechanical fixes';
const KERNEL_MANIFEST = JSON.stringify({ name: '@better-effect/kernel' });

function source(
  body: string,
  importLine = "import { airlock } from '@better-effect/core';",
): string {
  return [
    importLine,
    'class DbError extends Error {}',
    'class ConnectFailed extends Error {}',
    'declare const classify: (thrown: unknown) => Error;',
    'declare const m: Error;',
    'declare const f: (thrown: unknown) => Error;',
    'declare const dial: () => Promise<number>;',
    'declare const options: { classify: typeof classify };',
    'declare const base: { times: number };',
    `export const subject = ${body};`,
    '',
  ].join('\n');
}

const SHAPES: readonly string[] = [
  'airlock(options)',
  'airlock({ ...base, classify })',
  'airlock({ classify() { return m; } })',
  "airlock({ ['classify']: f })",
  'airlock<Error>({ classify })',
];

async function airlockFindings(dir: string, file: string): Promise<number> {
  const plugin = await loadRealPlugin();
  const eslint = new ESLint({
    cwd: dir,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        plugins: { be: plugin },
        rules: { 'be/airlock-at-edges': 'error' },
        languageOptions: { parser, parserOptions: { projectService: true, tsconfigRootDir: dir } },
      },
    ],
  });
  const results = await eslint.lintFiles([join(dir, file)]);
  return results.reduce((total, result) => total + result.messages.length, 0);
}

describe('check --fix: test-local airlock constructions', () => {
  it('[CFL-01] rewrites the construction, adds the helper import and drops the unused specifier', async () => {
    const dir = await fixtureProject({
      [FILE]: source('airlock({ classify: (cause) => new DbError({ cause }) })'),
    });
    const result = await rewrite(dir, FILE);
    expect(result.text).toContain('classifyingAirlock((cause) => new DbError({ cause }))');
    expect(result.text).toContain(HELPER);
    expect(result.text).not.toContain("import { airlock } from '@better-effect/core';");
    expect(result.lines.some((line) => line.includes('mechanical (allow-list)'))).toBe(true);
  });

  it('[CFL-02] copies a shorthand classifier', async () => {
    const dir = await fixtureProject({ [FILE]: source('airlock({ classify })') });
    expect((await rewrite(dir, FILE)).text).toContain('classifyingAirlock(classify)');
  });

  it('[CFL-02] copies a typed block classifier byte for byte', async () => {
    const classifier = '(): never => { throw m; }';
    const dir = await fixtureProject({ [FILE]: source(`airlock({ classify: ${classifier} })`) });
    expect((await rewrite(dir, FILE)).text).toContain(`classifyingAirlock(${classifier})`);
  });

  it('[CFL-02] keeps the trailing call', async () => {
    const dir = await fixtureProject({
      [FILE]: source('airlock({ classify: (cause) => new ConnectFailed({ cause }) })(dial)'),
    });
    expect((await rewrite(dir, FILE)).text).toContain(
      'classifyingAirlock((cause) => new ConnectFailed({ cause }))(dial)',
    );
  });

  it('[CFL-03] rewrites the construction and leaves the call that passes a signal alone', async () => {
    const charged = 'export const charged = chargeCall((signal: AbortSignal) => signal);';
    const dir = await fixtureProject({
      [FILE]: `${source('airlock({ classify })').replace('export const subject', 'const chargeCall')}${charged}\n`,
    });
    const { text } = await rewrite(dir, FILE);
    expect(text).toContain('const chargeCall = classifyingAirlock(classify);');
    expect(text.split('\n')).toContain(charged);
  });

  it('[CFL-04] rewrites every construction and imports the helper once', async () => {
    const dir = await fixtureProject({
      [FILE]: `${source('airlock({ classify })')}export const second = airlock({ classify });\n`,
    });
    const { text } = await rewrite(dir, FILE);
    expect(text.split('classifyingAirlock(').length - 1).toBe(2);
    expect(text.split(HELPER).length - 1).toBe(1);
  });

  it('[CFL-05] keeps the specifier when airlock is used elsewhere', async () => {
    const dir = await fixtureProject({
      [FILE]: `${source('airlock({ classify })')}export const make = airlock;\n`,
    });
    const { text } = await rewrite(dir, FILE);
    expect(text).toContain('classifyingAirlock(classify)');
    expect(text).toContain("import { airlock } from '@better-effect/core';");
  });

  it('[CFL-06] imports the helper relative to a kernel test file, whose relative airlock import names the kernel package by its package.json', async () => {
    const dir = await fixtureProject({
      'packages/kernel/package.json': KERNEL_MANIFEST,
      'packages/kernel/test/b.spec.ts': source(
        'airlock({ classify })',
        "import { airlock } from '../src/airlock.ts';",
      ),
    });
    const { text } = await rewrite(dir, 'packages/kernel/test/b.spec.ts');
    expect(text).toContain(
      "import { classifyingAirlock } from './support/classifying-airlock.ts';",
    );
  });

  it('[CFL-14] [regression] leaves a relative airlock import whose package is not core or kernel, wherever its folder is', async () => {
    const file = 'packages/kernel/test/b.spec.ts';
    const original = source(
      'airlock({ classify })',
      "import { airlock } from '../src/airlock.ts';",
    );
    const dir = await fixtureProject({
      'packages/kernel/package.json': JSON.stringify({ name: 'other-airlocks' }),
      [file]: original,
    });
    expect((await rewrite(dir, file)).text).toBe(original);
  });

  it('[CFL-15] a relative airlock import is a site in a kernel package under any folder name', async () => {
    const file = 'libs/base/test/b.spec.ts';
    const dir = await fixtureProject({
      'libs/base/package.json': KERNEL_MANIFEST,
      'libs/base/tsconfig.spec.json': JSON.stringify({
        extends: '../../tsconfig.json',
        references: [{ path: '../../packages/kernel/tsconfig.spec.json' }],
      }),
      [file]: source('airlock({ classify })', "import { airlock } from '../src/airlock.ts';"),
    });
    expect((await rewrite(dir, file)).text).toContain('classifyingAirlock(classify)');
  });

  it('[CFL-07] treats a kernel import as a site', async () => {
    const dir = await fixtureProject({
      [FILE]: source('airlock({ classify })', "import { airlock } from '@better-effect/kernel';"),
    });
    expect((await rewrite(dir, FILE)).text).toContain('classifyingAirlock(classify)');
  });

  it('[CFL-08] leaves a call with options', async () => {
    const original = source('airlock({ classify, times: 3 })');
    const dir = await fixtureProject({ [FILE]: original });
    const result = await rewrite(dir, FILE);
    expect(result.text).toBe(original);
    expect(result.lines[0]).toBe(NO_FIXES);
    expect(result.lines.some((line) => line.includes(LEFT_CLASSIFY_OPTIONS))).toBe(true);
  });

  for (const shape of SHAPES) {
    it(`[CFL-09] leaves ${shape}`, async () => {
      const original = source(shape);
      const dir = await fixtureProject({ [FILE]: original });
      const result = await rewrite(dir, FILE);
      expect(result.text).toBe(original);
      expect(result.lines.some((line) => line.includes(LEFT_CLASSIFY_SHAPE))).toBe(true);
    });
  }

  it('[CFL-10] leaves a file whose package cannot reach the helper', async () => {
    const file = 'packages/wire/test/a.spec.ts';
    const original = source('airlock({ classify })');
    const dir = await fixtureProject({
      'packages/wire/tsconfig.spec.json': JSON.stringify({ extends: '../../tsconfig.json' }),
      [file]: original,
    });
    const result = await rewrite(dir, file);
    expect(result.text).toBe(original);
    expect(result.lines.some((line) => line.includes(LEFT_HELPER_UNREACHABLE))).toBe(true);
  });

  it('[CFL-13] a helper of another package comes only from better-effect.companions in the root package.json', async () => {
    const original = source('airlock({ classify })');
    const dir = await fixtureProject({
      'package.json': JSON.stringify({ name: 'fixture' }),
      [FILE]: original,
    });
    const result = await rewrite(dir, FILE);
    expect(result.text).toBe(original);
    expect(result.lines.some((line) => line.includes(LEFT_HELPER_UNREACHABLE))).toBe(true);
  });

  it('[CFL-11] [regression] ignores another package, the helper and non-test files', async () => {
    const other = source('airlock({ classify })', "import { airlock } from 'other-lib';");
    const dir = await fixtureProject({
      [FILE]: other,
      'packages/core/src/a.ts': source('airlock({ classify })'),
    });
    await rewrite(dir, FILE);
    const { text } = await rewrite(dir, 'packages/core/src/a.ts');
    expect(text).toBe(source('airlock({ classify })'));
    expect((await rewrite(dir, FILE)).text).toBe(other);
  });

  it('[CFL-12] the rule reports the original and nothing after the rewrite', async () => {
    const dir = await fixtureProject({ [FILE]: source('airlock({ classify })') });
    expect(await airlockFindings(dir, FILE)).toBeGreaterThan(0);
    await rewrite(dir, FILE);
    expect(await airlockFindings(dir, FILE)).toBe(0);
  });
});
