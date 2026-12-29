import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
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

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;

const EFFECT = lines(
  "declare module 'effect' {",
  '  export namespace Effect {',
  '    interface Effect<A, E = never, R = never> {',
  '      readonly value: A;',
  '      readonly error: E;',
  '      readonly services: R;',
  '      [Symbol.iterator](): Generator<Effect<A, E, R>, A>;',
  '    }',
  '    function gen<E, A>(body: () => Generator<Effect<unknown, E>, A>): Effect<A, E>;',
  '  }',
  '}',
);

const FOREIGN = lines(
  "import type { Effect } from 'effect';",
  'export interface Real { readonly real: true }',
  'export declare function op<Spec>(name: string): <A>(body: () => Promise<A>) => Effect.Effect<A, Real>;',
);

const LOOK_ALIKE = lines(
  "import { Effect } from 'effect';",
  "import { op } from './foreign.ts';",
  'export interface Unrelated { readonly unrelated: true }',
  'export interface Other { readonly id: number }',
  'export const outer = Effect.gen(function* () {',
  "  return yield* op<{ errors: Unrelated; deps: Other }>('x')(async () => 1);",
  '});',
);

const CHECK = lines(
  "import type { Effect } from 'effect';",
  "import type { Real } from './foreign.ts';",
  "import { outer } from './sample.ts';",
  'export const checked: Effect.Effect<number, Real> = outer;',
);

const NESTED = lines(
  "import { Effect } from 'effect';",
  "import { op } from '@better-effect/kit/core';",
  "export const first = op('first')(async () => 1);",
  'export const outer = Effect.gen(function* () {',
  '  const value = yield* Effect.gen(function* () { return 1; });',
  '  return value + 1;',
  '});',
);

const CONVERTED = lines(
  "import { op } from '@better-effect/kit/core';",
  "export const first = op('first')(async () => 1);",
  "export const outer = op('outer')(async ({ use }) => {",
  "  const value = await use(op('sample_L5')(async () => { return 1; }));",
  '  return value + 1;',
  '});',
);

async function migrate(dir: string): Promise<string> {
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/sample.ts'], plugin };
  const result = await valueOfOp(runCodemod(options, realPorts));
  expect(result.errors).toStrictEqual([]);
  return readFileText(dir, 'src/sample.ts');
}

describe('codemod over a directly yielded inline op', () => {
  it(
    '[T-5241-13] a generator over the op of another module keeps its text and its error type',
    async () => {
      const dir = await makeProject({
        'src/effect.d.ts': EFFECT,
        'src/foreign.ts': FOREIGN,
        'src/sample.ts': LOOK_ALIKE,
        'src/check.ts': CHECK,
        'package.json': '{"type":"module"}',
      });
      expect(await migrate(dir)).toBe(LOOK_ALIKE);
      const tsc = [tscPath, '--noEmit', '-p', 'tsconfig.json'];
      const checked = await realPorts.exec.run(process.execPath, tsc, dir);
      expect(checked.stdout + checked.stderr).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-5241-14] [regression] nested generators in a file with the op of the kit convert in one run',
    async () => {
      const dir = await makeProject({ 'src/sample.ts': NESTED });
      await linkWorkspace(dir, ['core', 'kit']);
      expect(await migrate(dir)).toBe(CONVERTED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-5241-59] the context method and the imported builder use distinct names',
    async () => {
      const header = "import { op as use } from '@better-effect/core';";
      const sample = lines(
        "import { Effect } from 'effect';",
        header,
        'export const outer = Effect.gen(function* () {',
        "  return yield* use('inner')(async () => 1);",
        '});',
      );
      const expected = lines(
        header,
        "export const outer = use('outer')(async ({ use: ctxUse }) => {",
        "  return await ctxUse(use('inner')(async () => 1));",
        '});',
      );
      const dir = await makeProject({
        'src/sample.ts': sample,
        'package.json': '{"type":"module"}',
      });
      await linkWorkspace(dir, ['core']);
      expect(await migrate(dir)).toBe(expected);
      const tsc = [tscPath, '--noEmit', '-p', 'tsconfig.json'];
      const checked = await realPorts.exec.run(process.execPath, tsc, dir);
      expect(checked.stdout + checked.stderr).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-5241-76] a type with the name of the builder keeps the conversion',
    async () => {
      const head = lines(
        "import { op } from '@better-effect/core';",
        'export function build() {',
        '  type op = string;',
        "  const label: op = 'inner';",
      ).trimEnd();
      const tail = lines('  return { label, outer };', '}').trimEnd();
      const sample = lines(
        "import { Effect } from 'effect';",
        head,
        '  const outer = Effect.gen(function* () {',
        "    return yield* op('inner')(async () => 1);",
        '  });',
        tail,
      );
      const expected = lines(
        head,
        "  const outer = op('outer')(async ({ use }) => {",
        "    return await use(op('inner')(async () => 1));",
        '  });',
        tail,
      );
      const dir = await makeProject({
        'src/sample.ts': sample,
        'package.json': '{"type":"module"}',
      });
      await linkWorkspace(dir, ['core']);
      expect(await migrate(dir)).toBe(expected);
      const tsc = [tscPath, '--noEmit', '-p', 'tsconfig.json'];
      const checked = await realPorts.exec.run(process.execPath, tsc, dir);
      expect(checked.stdout + checked.stderr).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
