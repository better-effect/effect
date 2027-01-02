import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { diagnosticsOf } from './support/named-error-fixtures.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const execute = promisify(execFile);
const FILE = 'src/sample.test.ts';

const STAND_IN = {
  'package.json': JSON.stringify({ type: 'module' }),
  'node_modules/vitest/package.json': JSON.stringify({
    name: 'vitest',
    type: 'module',
    exports: { '.': { types: './index.d.ts', default: './index.js' } },
  }),
  'node_modules/vitest/index.js': [
    'export const tests = [];',
    'export const it = (title, body) => { tests.push([title, body]); };',
    'export const expect = (actual) => ({',
    '  toBe: (expected) => { if (actual !== expected) throw new Error(`${actual} is not ${expected}`); },',
    '});',
    '',
  ].join('\n'),
  'node_modules/vitest/index.d.ts': [
    'export declare const it: (title: string, body: () => Promise<void>) => void;',
    'export declare const expect: (actual: unknown) => { toBe(expected: unknown): void };',
    '',
  ].join('\n'),
  'check.mjs': [
    "import { tests } from 'vitest';",
    "await import('./src/sample.test.ts');",
    'const states = [];',
    'for (const [title, body] of tests) {',
    '  const [settled] = await Promise.allSettled([body()]);',
    '  states.push([title, settled.status]);',
    '}',
    'console.log(JSON.stringify(states));',
    '',
  ].join('\n'),
};

const PLUGIN = "import { expect, it } from '@effect/vitest';";
const EFFECT = "import { Effect } from 'effect';";
const CLOCK = "import { TestClock } from 'effect/testing';";
const CORE = "import { NamedError, op, run } from '@better-effect/core';";
const READS = "const reads = op('reads')(async () => 1);";
const BREAKS = [
  "class Broken extends NamedError('Broken')<{ readonly message: string }> {}",
  "const breaks = op<{ errors: Broken }>('breaks')(async (c) => c.fail(new Broken({ message: 'boom' })));",
];

async function migrate(rows: readonly string[]) {
  const source = [...rows, ''].join('\n');
  const dir = await makeProject({ ...STAND_IN, [FILE]: source });
  await linkWorkspace(dir, ['core', 'test']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  const first = await valueOfOp(runCodemod(options, realPorts));
  const text = await readFileText(dir, FILE);
  await valueOfOp(runCodemod(options, realPorts));
  return { dir, source, first, text, second: await readFileText(dir, FILE) };
}

async function statesOf(dir: string): Promise<unknown> {
  const { stdout } = await execute(
    process.execPath,
    ['--conditions=@better-effect/source', 'check.mjs'],
    { cwd: dir, timeout: 20_000 },
  );
  return JSON.parse(stdout);
}

async function settled(rows: readonly string[]) {
  const { dir, text } = await migrate(rows);
  expect(text).not.toContain('@effect/vitest');
  expect(diagnosticsOf(dir, FILE)).toStrictEqual([]);
  return { text, states: await statesOf(dir) };
}

describe('codemod over tests of the runner plugin', () => {
  it(
    '[VTC-01] a right test passes and a wrong one fails',
    async () => {
      const { states } = await settled([
        PLUGIN,
        EFFECT,
        'const addOne = (n: number) => Effect.succeed(n + 1);',
        "it.effect('right', () => Effect.gen(function* () { expect(yield* addOne(1)).toBe(2); }));",
        "it.effect('wrong', () => Effect.gen(function* () { expect(yield* addOne(1)).toBe(3); }));",
      ]);
      expect(states).toStrictEqual([
        ['right', 'fulfilled'],
        ['wrong', 'rejected'],
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VTC-02] a program that fails makes its test fail',
    async () => {
      const { states } = await settled([
        PLUGIN,
        CORE,
        ...BREAKS,
        READS,
        "it.effect('reads', () => reads);",
        "it.effect('breaks', () => breaks);",
      ]);
      expect(states).toStrictEqual([
        ['reads', 'fulfilled'],
        ['breaks', 'rejected'],
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VTC-03] a test that expects a failure still fails on success and on another failure',
    async () => {
      const { states } = await settled([
        PLUGIN,
        CORE,
        ...BREAKS,
        READS,
        "class Other extends NamedError('Other')<{ readonly message: string }> {}",
        "const other = op<{ errors: Other }>('other')(async (c) => c.fail(new Other({ message: 'other' })));",
        "const nameOf = (result: object): string => 'error' in result && result.error instanceof Error ? result.error.name : 'none';",
        "const onBroken = op('onBroken')(async () => { expect(nameOf(await run(breaks, {}))).toBe('Broken'); });",
        "const onSuccess = op('onSuccess')(async () => { expect(nameOf(await run(reads, {}))).toBe('Broken'); });",
        "const onOther = op('onOther')(async () => { expect(nameOf(await run(other, {}))).toBe('Broken'); });",
        "it.effect('broken', () => onBroken);",
        "it.effect('success', () => onSuccess);",
        "it.effect('other', () => onOther);",
      ]);
      expect(states).toStrictEqual([
        ['broken', 'fulfilled'],
        ['success', 'rejected'],
        ['other', 'rejected'],
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VTC-04] two tests move their own clocks',
    async () => {
      const { text, states } = await settled([
        PLUGIN,
        EFFECT,
        CLOCK,
        "it.effect('first', () => Effect.gen(function* () { yield* TestClock.adjust(1000); }));",
        "it.effect('second', () => Effect.gen(function* () { yield* TestClock.adjust(2000); }));",
      ]);
      expect(text).toContain('.advance(1000)');
      expect(text).toContain('.advance(2000)');
      expect(states).toStrictEqual([
        ['first', 'fulfilled'],
        ['second', 'fulfilled'],
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VTC-05] a live test gets no fake clock',
    async () => {
      const { text, states } = await settled([
        PLUGIN,
        CORE,
        READS,
        "it.live('live', () => reads);",
      ]);
      expect(text).toContain('assertOk(await run(reads, {}));');
      expect(text).not.toContain('fakeClock');
      expect(states).toStrictEqual([['live', 'fulfilled']]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VTC-06] a form that stays gets one report and keeps the plugin import',
    async () => {
      const { first, text } = await migrate([
        PLUGIN,
        CORE,
        READS,
        'declare const live: unknown;',
        "it.effect('a', () => reads);",
        "it.layer(live)('suite', () => {});",
      ]);
      expect(first.residual.map((site) => site.messageID)).toStrictEqual(['fallbackPluginTest']);
      expect(text).toContain("from '@effect/vitest';");
      expect(text).toContain("it.layer(live)('suite', () => {});");
      expect(text).toContain('assertOk(await run(reads, {}, { clock }));');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VTC-07] a second run changes nothing',
    async () => {
      const { text, second } = await migrate([PLUGIN, CORE, READS, "it.effect('a', () => reads);"]);
      expect(text).toContain('assertOk(await run(reads, {}, { clock }));');
      expect(second).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VTC-08] [regression] a test file of another runner does not change',
    async () => {
      const { source, text } = await migrate([
        "import { it } from 'vitest';",
        "it('a', async () => {});",
      ]);
      expect(text).toBe(source);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[VTC-09] a program in a module constant keeps its TestClock call',
    async () => {
      const { text } = await migrate([
        PLUGIN,
        EFFECT,
        CLOCK,
        'const program = Effect.gen(function* () { yield* TestClock.adjust(1000); });',
        "it.effect('moves', () => program);",
      ]);
      expect(text).toContain('assertOk(await run(program, {}, { clock }));');
      expect(text).toContain('TestClock.adjust(1000)');
      expect(text).not.toContain('clock.advance');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
