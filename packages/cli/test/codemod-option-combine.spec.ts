import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { diagnosticsOf } from './support/named-error-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'src/pairs.ts';
const lines = (...rows: readonly string[]): string => rows.join('\n');

const SHIM = lines(
  "declare module 'effect' {",
  '  export interface Some<out A> { readonly value: A; pipe<B>(f: (self: Option.Option<A>) => B): B }',
  '  export interface None<out A> { readonly _A: (_: never) => A; pipe<B>(f: (self: Option.Option<A>) => B): B }',
  '  export namespace Option {',
  '    type Option<A> = None<A> | Some<A>;',
  '    function all<const I extends readonly Option<unknown>[]>(input: I): Option<{ -readonly [K in keyof I]: I[K] extends Option<infer A> ? A : never }>;',
  '    function product<A, B>(self: Option<A>, that: Option<B>): Option<[A, B]>;',
  '    function zipWith<A, B, C>(self: Option<A>, that: Option<B>, f: (a: A, b: B) => C): Option<C>;',
  '    function firstSomeOf<A>(collection: Iterable<Option<A>>): Option<A>;',
  '  }',
  '}',
);

const S = 'Option.Option<string>';
const N = 'Option.Option<number>';
const U = 'Option.Option<string | undefined>';
const SOURCE = lines(
  "import { Option } from 'effect';",
  '',
  `export const pair = (a: ${S}, b: ${N}) => Option.product(a, b);`,
  `export const list = (a: ${S}, b: ${N}, c: ${S}) => Option.all([a, b, c]);`,
  `export const first = (a: ${S}, c: ${S}) => Option.firstSomeOf([a, c]);`,
  `export const typed = (a: ${S}, b: ${N}): Option.Option<[string, number]> => Option.product(a, b);`,
  `export const nullable = (a: ${S}, c: ${S}): Option.Option<string[] | null> => Option.all([a, c]);`,
  `export const joined = (a: ${S}, b: ${N}, join: (x: string, y: number) => string) => Option.zipWith(a, b, join);`,
  `export const mixed = (a: ${S}, u: ${U}): ${U} => Option.firstSomeOf([a, u]);`,
  'const unwrap = <T,>(o: Option.Option<T>, other: T): T => { void o; return other; };',
  `export const used = (a: ${S}) => unwrap(Option.firstSomeOf([a]), '');`,
  'declare function find<T>(x: T): Option.Option<T>;',
  `export const found = (b: ${N}) => { const o = find('x'); return Option.product(o, b); };`,
  `export const later = (a: ${S}, b: ${N}): Promise<Option.Option<[string, number]>> => Promise.resolve(Option.product(a, b));`,
  '',
);

interface Migrated {
  readonly first: string;
  readonly diagnostics: readonly string[];
  readonly second: string;
}

async function migrate(text: string): Promise<Migrated> {
  const dir = await makeProject({ [FILE]: text, 'src/effect.d.ts': SHIM });
  expect(diagnosticsOf(dir, FILE)).toStrictEqual([]);
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  const first = await readFileText(dir, FILE);
  const diagnostics = diagnosticsOf(dir, FILE);
  expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return { first, diagnostics, second: await readFileText(dir, FILE) };
}

describe('full codemod rewrites the combining Option members', () => {
  it(
    '[COM-01] each call has its direct form and the text type-checks',
    async () => {
      const { first, diagnostics } = await migrate(SOURCE);
      expect(first).not.toContain('Option.');
      expect(first).toContain('=> a ?? c;');
      expect(first).toContain('? join(a, b) : undefined;');
      expect(first).toContain("unwrap(a !== undefined ? { kind: 'some' as const, value: a }");
      expect(first).toContain("o.kind === 'some' && b !== undefined ? [o.value, b] as const");
      expect(diagnostics).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[COM-02] a second run changes nothing',
    async () => {
      const { first, second } = await migrate(SOURCE);
      expect(first).toContain('=> a ?? c;');
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[COM-03] [regression] a call with a pipe method stays as it is',
    async () => {
      const call = 'Option.product(a, b).pipe(f)';
      const { first } = await migrate(
        lines(
          "import { Option } from 'effect';",
          `export const piped = <R,>(a: ${S}, b: ${N}, f: (o: Option.Option<[string, number]>) => R) => ${call};`,
          '',
        ),
      );
      expect(first).toContain(call);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
