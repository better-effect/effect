import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { diagnosticsOf } from './support/named-error-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'src/option.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const EFFECT_TYPES = lines(
  "declare module 'effect' {",
  '  export interface Some<out A> { readonly value: A }',
  '  export interface None<out A> { readonly none: (_: never) => A }',
  '  export namespace Option {',
  '    type Option<A> = None<A> | Some<A>;',
  '    function some<A>(value: A): Option<A>;',
  '    function getOrElse<A, B>(self: Option<A>, onNone: () => B): A | B;',
  '    function isSome<A>(self: Option<A>): boolean;',
  '  }',
  '}',
);

const SOURCE = lines(
  "import { Option } from 'effect';",
  'class Base {}',
  'declare const tag: Option.Option<(parts: TemplateStringsArray) => string>;',
  'declare const base: Option.Option<typeof Base>;',
  'export const text = Option.getOrElse(tag, () => String.raw)`t`;',
  'export class Child extends Option.getOrElse(base, () => Base) {}',
  'export type Name<T> = T extends Option.Option<infer X extends string> ? X : never;',
  'export type Last<T> = T extends Option.Option<number | infer X extends string> ? X : never;',
  'type Same = <T>(value: T) => T;',
  'declare const same: Same;',
  'declare const made: Option.Option<Same>;',
  'declare const mark: Option.Option<ClassDecorator>;',
  'declare const keep: ClassDecorator;',
  'export const one = Option.getOrElse(made, () => same)<string>;',
  '@Option.getOrElse(mark, () => keep)',
  'export class Marked {}',
  'export const absent = !Option.isSome?.(tag);',
  "export const kept: Option.Option<string | undefined> = Option.some?.('x');",
  '',
);

async function migrate(dir: string): Promise<string> {
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return readFileText(dir, FILE);
}

describe('full codemod keeps the meaning of an Option operand', () => {
  it(
    '[OG-25] each rewritten operand and constrained infer keeps its grouping and type-checks',
    async () => {
      const dir = await makeProject({ [FILE]: SOURCE, 'src/effect.d.ts': EFFECT_TYPES });
      const first = await migrate(dir);
      expect(first).toContain('export const text = (tag ?? String.raw)`t`;');
      expect(first).toContain('export class Child extends (base ?? Base) {}');
      expect(first).toContain(
        'export type Name<T> = T extends (infer X extends string) | undefined ? X : never;',
      );
      expect(first).toContain(
        'export type Last<T> = T extends (number | infer X extends string) | undefined ? X : never;',
      );
      expect(first).toContain('export const one = (made ?? same)<string>;');
      expect(first).toContain('@(mark ?? keep)');
      expect(first).toContain('export const absent = !(tag !== undefined);');
      expect(first).toContain(
        "export const kept: { kind: 'some'; value: string | undefined } | { kind: 'none' } = { kind: 'some' as const, value: 'x' };",
      );
      expect(diagnosticsOf(dir, FILE)).toStrictEqual([]);
      expect(await migrate(dir)).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
