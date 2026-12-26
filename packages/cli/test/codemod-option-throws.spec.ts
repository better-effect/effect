import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { diagnosticsOf } from './support/named-error-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

afterAll(cleanupProjects);

const EFFECT_SHIM = [
  "declare module 'effect' {",
  '  export interface Some<out A> {',
  '    readonly value: A;',
  '  }',
  '  export interface None<out A> {',
  '    readonly _A: (_: never) => A;',
  '  }',
  '  export namespace Option {',
  '    type Option<A> = None<A> | Some<A>;',
  '    function getOrThrow<A>(self: Option<A>): A;',
  '  }',
  '}',
  '',
].join('\n');

const sourceOf = (...rows: string[]): string => [...rows, ''].join('\n');

const SOURCE = sourceOf(
  "import { Option } from 'effect';",
  'declare const a: Option.Option<string>;',
  'export function first(): string {',
  '  const v = Option.getOrThrow(a);',
  '  return v;',
  '}',
  'export function second(): string {',
  '  return Option.getOrThrow(a);',
  '}',
);

const MIGRATED = sourceOf(
  'declare const a: string | undefined;',
  'export function first(): string {',
  "  if (a === undefined) throw new Error('a is missing');",
  '  const v = a;',
  '  return v;',
  '}',
  'export function second(): string {',
  "  if (a === undefined) throw new Error('a is missing');",
  '  return a;',
  '}',
);

const IN_ARRAY = sourceOf(
  "import { Option } from 'effect';",
  'declare const a: Option.Option<string>;',
  'export const all = [Option.getOrThrow(a)];',
);

const IN_ARRAY_AFTER = sourceOf(
  "import { Option } from 'effect';",
  'declare const a: string | undefined;',
  'export const all = [Option.getOrThrow(a)];',
);

async function projectOf(source: string): Promise<{
  readonly dir: string;
  readonly migrate: () => Promise<string>;
}> {
  const dir = await makeProject({ 'src/effect.d.ts': EFFECT_SHIM, 'src/user.ts': source });
  const options = { cwd: dir, files: ['src/user.ts'], plugin: await loadRealPlugin() };
  const migrate = async (): Promise<string> => {
    expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
    return readFileText(dir, 'src/user.ts');
  };
  return { dir, migrate };
}

describe('codemod over a module that uses the throwing Option members', () => {
  it(
    '[OP-45] a declaration and a return get a guard and the result type-checks',
    async () => {
      const { dir, migrate } = await projectOf(SOURCE);
      expect(await migrate()).toBe(MIGRATED);
      expect(diagnosticsOf(dir, 'src/user.ts')).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OP-3434-52] OP-45 a second run keeps the migrated file as it is',
    async () => {
      const { migrate } = await projectOf(SOURCE);
      await migrate();
      expect(await migrate()).toBe(MIGRATED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OP-3434-53] [regression] OP-45 a call inside an array stays as it is',
    async () => {
      const { migrate } = await projectOf(IN_ARRAY);
      expect(await migrate()).toBe(IN_ARRAY_AFTER);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
