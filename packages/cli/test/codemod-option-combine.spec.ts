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
  '    function getOrNull<A>(self: Option<A>): A | null;',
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
    '[COM-05] unsafe overloads and the left side of a nullish chain stay',
    async () => {
      const kept = [
        'Option.zipWith<string, number, string>(a, b, swapped)',
        'Option.zipWith<string, number, string>(a, b, longer)',
        'Option.zipWith<string, number, string>(a, b, spread)',
        'Option.firstSomeOf([a]) ?? side()',
        'Option.product(a, b) ?? side()',
        'Option.firstSomeOf([a]) ?? u',
        'Option.product(a, b) ?? null',
        'Option.all([a, b]) ?? null',
        'Option.firstSomeOf([a]) ?? null',
        'Option.zipWith(a, b, join) ?? null',
        'Option.getOrNull(Option.product(a, b))',
      ];
      const shared = [
        'Option.zipWith<string | number, string | number, string>(a, b, same)',
        'Option.zipWith<string | number, string | number, string>(b, a, same)',
        'Option.zipWith<string | number, string | number, string>(a, b, part)',
        'Option.zipWith<string | number, string | number, string>(b, a, part)',
        'Option.zipWith<string | number, string | number, string>(a, b, bound)',
      ];
      const { first } = await migrate(
        lines(
          "import { Option } from 'effect';",
          `declare const a: ${S};`,
          `declare const b: ${N};`,
          `declare const u: ${U};`,
          'declare function swapped(x: number, y: string): string;',
          'declare function swapped(x: string): string;',
          'declare function longer(x: string, y: number, z: boolean): string;',
          'declare function longer(x: string): string;',
          'declare function spread(...xs: [number, number]): string;',
          'declare function spread(x: string): string;',
          'declare function side(): string;',
          'declare function join(x: string, y: number): string;',
          'declare function same<T>(left: T, right: T): string;',
          'declare function part<X, Y extends X>(x: X, y: Y): string;',
          'declare function bound<X extends Y, Y>(x: X, y: Y): string;',
          ...shared.map(
            (call, index) => `export const s${String(index)}: Option.Option<unknown> = ${call};`,
          ),
          ...kept.map((call, index) => `export const r${String(index)} = ${call};`),
          '',
        ),
      );
      expect([...kept, ...shared].filter((call) => !first.includes(call))).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[COM-3435-1] [regression] a generic combiner whose result can change stays',
    async () => {
      const calls = [
        'Option.zipWith<string | number, number, Cell<string | number>>(a, b, cell)',
        'Option.zipWith<string | number, string | number, Cell<string | number>>(a, c, both)',
        'Option.zipWith(w, b, cell)',
      ];
      const { first } = await migrate(
        lines(
          "import { Option } from 'effect';",
          'interface Cell<T> { v: T; put: (x: T) => void }',
          'declare function cell<X, Y>(x: X, y: Y): Cell<X>;',
          'declare function both<T>(x: T, y: T): Cell<T>;',
          `declare const a: ${S};`,
          `declare const b: ${N};`,
          `declare const c: ${S};`,
          'const w: Option.Option<string | number> = a;',
          ...calls.map(
            (call, index) =>
              `export const r${String(index)}: Option.Option<Cell<string | number>> = ${call};`,
          ),
          '',
        ),
      );
      expect(calls.filter((call) => !first.includes(call))).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[COM-06] a combiner that accepts both values is called and the text type-checks',
    async () => {
      const { first, diagnostics } = await migrate(
        lines(
          "import { Option } from 'effect';",
          'declare function pair<X, Y>(x: X, y: Y): X;',
          `export const extra = (a: ${S}, b: ${N}, f: (x: string, y: number, z?: boolean) => string) => Option.zipWith(a, b, f);`,
          `export const rest = (a: ${S}, b: ${N}, f: (...xs: [string, number]) => string) => Option.zipWith(a, b, f);`,
          `export const generic = (a: ${S}, b: ${N}): ${S} => Option.zipWith(a, b, pair);`,
          'declare function same<T>(left: T, right: T): string;',
          `export const both = (a: ${S}, c: ${S}): ${S} => Option.zipWith(a, c, same);`,
          `export const extracted = (a: ${S}) => Option.getOrNull(a);`,
          '',
        ),
      );
      expect(first).not.toContain('Option.');
      expect(first).toMatch(/export const extra = .*\? f\(a, b\) : undefined;/);
      expect(first).toMatch(/export const rest = .*\? f\(a, b\) : undefined;/);
      expect(first).toContain('? pair(a, b) : undefined');
      expect(first).toContain('? same(a, c) : undefined');
      expect(first).toContain('=> a ?? null;');
      expect(diagnostics).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[COM-01] each call has its direct form and the text type-checks',
    async () => {
      const { first, diagnostics } = await migrate(SOURCE);
      expect(first).not.toContain('Option.');
      expect(first).toMatch(/export const list = .*\? \[a, b, c\] as const : undefined;/);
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

  it(
    '[COM-04] an unsafe combination stays and a safe one is rewritten',
    async () => {
      const { first } = await migrate(
        lines(
          "import { Option } from 'effect';",
          'const upper = (x: string): string => x;',
          `export const short = (a: ${S}, b: ${N}) => Option.zipWith(a, b, upper);`,
          'export const held = (x: Option.Option<Promise<string>>) => Promise.resolve(Option.firstSomeOf([x]));',
          `export const wide = (a: ${S}, b: ${N}, f: (x: string, y?: number) => string) => Option.zipWith(a, b, f);`,
          '',
        ),
      );
      expect(first).toContain('Option.zipWith(a, b, upper)');
      expect(first).toContain('Promise.resolve(Option.firstSomeOf([x]))');
      expect(first).toContain('? f(a, b) : undefined');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
