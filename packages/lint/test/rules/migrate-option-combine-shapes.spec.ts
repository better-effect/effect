import { runRuleCases } from '../harness.ts';
import type { ValidCase } from '../harness.ts';
import {
  A,
  B,
  C,
  lines,
  NONE,
  P,
  Q,
  S,
  same,
  sampleCase,
  some,
  tagged,
  U,
} from '../support/combine-cases.ts';
import type { Declaration, Sample } from '../support/combine-cases.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';

const PAIR = 'p !== undefined && q !== undefined ? [p, q] as const : undefined';
const AB = 'a !== undefined && b !== undefined ? [a, b] as const : undefined';
const PLAIN = [P, Q, S];

const unsafe = (name: string, body: string, given: readonly Declaration[] = PLAIN): Sample => ({
  name,
  given,
  body,
  reports: ['fallbackShape'],
});

const places: readonly Sample[] = [
  unsafe(
    '[OP-48] an optional call has no safe rewrite',
    'export const r = Option.product?.(p, q);',
  ),
  unsafe(
    '[OP-48] an optional member has no safe rewrite',
    'export const r = Option?.product(p, q);',
  ),
  unsafe('[OP-48] a call that begins a statement has no safe rewrite', 'Option.product(p, q);'),
  unsafe(
    '[OP-48] a local name undefined has no safe rewrite',
    'export function f(undefined: string) { return Option.product(p, q); }',
  ),
];

const readOf = (name: string, expression: string): Sample =>
  unsafe(`[OP-52] ${name} reads the result as an Option`, `export const r = ${expression};`, [
    ...PLAIN,
    same(
      'declare const f: any;\ndeclare const k: boolean;\ndeclare function join(x: string, y: number): string;',
    ),
  ]);
const inGenerator = (name: string, operand: string): Sample =>
  unsafe(
    `[OP-52] yield* over ${name} reads the result as an Option`,
    `export function* g(k: boolean) { return yield* ${operand}; }`,
  );

const reads: readonly Sample[] = [
  readOf('a pipe method on product', 'Option.product(p, q).pipe(f)'),
  readOf('a pipe method on all', 'Option.all([p, q]).pipe(f)'),
  readOf('a pipe method on zipWith', 'Option.zipWith(p, q, join).pipe(f)'),
  readOf('a pipe method on firstSomeOf', 'Option.firstSomeOf([p, s]).pipe(f)'),
  readOf('an optional pipe method', 'Option.product(p, q)?.pipe(f)'),
  readOf('the property _tag', 'Option.product(p, q)._tag'),
  readOf('the property value', 'Option.firstSomeOf([p, s]).value'),
  readOf('a member of a cast', '(Option.product(p, q) as any).pipe(f)'),
  readOf('a member of a non-null assertion', 'Option.product(p, q)!.pipe(f)'),
  readOf('a member of a conditional', '(k ? Option.product(p, q) : f).pipe(f)'),
  readOf('a member of a nullish chain', '(f ?? Option.product(p, q)).pipe(f)'),
  readOf('a member of the text that getOrNull leaves', '(Option.product(p, q) ?? null)?.length'),
  readOf('a member of a sequence', '(f, Option.product(p, q)).pipe(f)'),
  readOf('a spread', '[...Option.product(p, q)]'),
  readOf('a null fallback after all', 'Option.all([p, q]) ?? null'),
  readOf('a null fallback after zipWith', 'Option.zipWith(p, q, join) ?? null'),
  readOf('a null fallback after firstSomeOf', 'Option.firstSomeOf([p, s]) ?? null'),
  readOf('the operator in', "'value' in Option.product(p, q)"),
  readOf('a nullish chain after firstSomeOf', 'Option.firstSomeOf([p, s]) ?? f()'),
  readOf('a nullish chain after product', 'Option.product(p, q) ?? f()'),
  readOf('a nullish chain after a cast', '(Option.product(p, q) as any) ?? f()'),
  readOf('a nullish chain after a conditional', '(k ? Option.product(p, q) : f) ?? f()'),
  readOf('a nullish chain that ends in undefined', 'Option.product(p, q) ?? undefined'),
  unsafe(
    '[OP-52] a nullish chain before a tagged value reads the result as an Option',
    'export const r = Option.firstSomeOf([a]) ?? u;',
    [A, U],
  ),
  unsafe(
    '[OP-52] a destructured result reads an Option',
    'export const { value } = Option.product(p, q);',
  ),
  unsafe(
    '[OP-52] a destructured parameter default reads an Option',
    'export function f({ value } = Option.product(p, q)) { return value; }',
  ),
  unsafe(
    '[OP-52] a nested destructured default reads an Option',
    'export const { x: { value } = Option.product(p, q) } = y;',
    [...PLAIN, same('declare const y: any;')],
  ),
  unsafe(
    '[OP-52] a for-of loop reads an Option',
    'for (const x of Option.product(p, q)) String(x);',
  ),
  unsafe(
    '[OP-52] a for-in loop reads an Option',
    'for (const x in Option.product(p, q)) String(x);',
  ),
  inGenerator('the call', 'Option.product(p, q)'),
  inGenerator('a cast', '(Option.product(p, q) as never)'),
  inGenerator('a conditional', '(k ? Option.product(p, q) : [])'),
  readOf('another member of Option', 'Option.map(Option.product(p, q), f)'),
  {
    ...readOf('a pipe function with an assertion', 'pipe!(Option.product(p, q), f)'),
    header: "import { Option, pipe } from 'effect';",
  },
  {
    ...readOf('a cast pipe function', '(pipe as any)(Option.product(p, q), f)'),
    header: "import { Option, pipe } from 'effect';",
  },
  readOf('a member of Option with an assertion', 'Option.map!(Option.product(p, q), f)'),
  {
    ...readOf('the function pipe', 'pipe(Option.product(p, q), f)'),
    header: "import { Option, pipe } from 'effect';",
  },
  unsafe(
    '[OP-52] a named parameter default has no safe rewrite',
    'export const r = (o = Option.product(p, q)) => o;',
  ),
];

const rewritten = (name: string, body: string, result: string, given = PLAIN): Sample => ({
  name: `[OP-49] ${name} is rewritten`,
  given,
  body,
  result,
});
const imported = (name: string, header: string, call: string): Sample => ({
  ...rewritten(name, `export const r = ${call};`, `export const r = ${PAIR};`),
  header,
});

const forms: readonly Sample[] = [
  imported(
    'a namespace import',
    "import * as Option from 'effect/Option';",
    'Option.product(p, q)',
  ),
  imported('a renamed import', "import { Option as O } from 'effect';", 'O.product(p, q)'),
  imported('a root namespace import', "import * as E from 'effect';", 'E.Option.product(p, q)'),
  imported('a member import', "import { product } from 'effect/Option';", 'product(p, q)'),
  rewritten(
    'a parenthesised operand',
    'export const r = Option.product((p), q);',
    `export const r = ${PAIR};`,
  ),
  rewritten(
    'a call with type arguments',
    'export const r = Option.product<string, number>(p, q);',
    `export const r = ${PAIR};`,
  ),
  {
    ...rewritten(
      'each of two calls in one statement',
      'export const r = [Option.product(a, b), Option.firstSomeOf([a, c])];',
      `export const r = [${AB}, a ?? c];`,
      [A, B, C],
    ),
    reports: ['autoCombine', 'autoCombine'],
  },
  {
    name: '[OP-49] a direct combination inside getOrNull keeps both calls',
    given: [A, B],
    body: 'export const r = Option.getOrNull(Option.product(a, b));',
    reports: ['fallbackShape', 'fallbackShape'],
  },
  unsafe(
    '[OP-49] the call that getOrNull leaves has no proof of origin',
    'export const r = Option.product(p, q) ?? null;',
  ),
  {
    name: '[OP-49] [regression] a call inside getOrElse stays when the outer call is rewritten',
    given: [A, B, S],
    body: 'export const r = Option.getOrElse(Option.product(a, b), () => s);',
    result: 'export const r = Option.product(a, b) ?? s;',
    reports: ['autoGetOrElse', 'fallbackShape'],
  },
  unsafe(
    '[OP-49] the call that getOrElse leaves has no safe rewrite',
    'export const r = Option.product(p, q) ?? s;',
  ),
  {
    name: '[OP-49] options of a type parameter are read through their kind',
    body: 'export function f<T>(x: Option.Option<T>, y: Option.Option<T>) { return Option.product(x, y); }',
    result: `export function f<T>(x: ${tagged('T')}, y: ${tagged('T')}) { return x.kind === 'some' && y.kind === 'some' ? [x.value, y.value] as const : undefined; }`,
    reports: ['autoType', 'autoType', 'autoCombine'],
  },
];

const typed = (text: string, parameter: string): Declaration => [
  text.replace('#', `Option.Option<${parameter}>`),
  text.replace('#', tagged(parameter)),
];
const plainText = (text: string, value: string): Declaration => [
  text.replace('#', `Option.Option<${value}>`),
  text.replace('#', `${value} | undefined`),
];
const G = typed('declare function g<T>(o: #): T;', 'T');
const FIRST = 'Option.firstSomeOf([a])';
const uncertain = (name: string, declaration: Declaration, body: string): Sample => ({
  name: `[OP-53] ${name} has another form than its instance`,
  given: [A, declaration],
  body,
  reports: ['fallbackRepresentation'],
});
const certain = (
  name: string,
  body: string,
  result: string,
  given: readonly Declaration[] = [A, B],
): Sample => ({ name: `[OP-53] ${name} is rewritten`, given, body, result });

const generic: readonly Sample[] = [
  uncertain('a generic Option parameter', G, `export const r = g(${FIRST});`),
  {
    ...uncertain(
      'a branch of a generic argument',
      G,
      `export const r = g(1 > 0 ? ${FIRST} : ${FIRST});`,
    ),
    reports: ['fallbackRepresentation', 'fallbackRepresentation'],
  },
  uncertain(
    'a property of a generic parameter',
    typed('declare function g<T>(x: { o: # }): T;', 'T'),
    `export const r = g({ o: ${FIRST} });`,
  ),
  uncertain(
    'an element of a generic list',
    [
      'declare function g<T>(...x: Option.Option<T>[]): T;',
      `declare function g<T>(...x: (${tagged('T')})[]): T;`,
    ],
    `export const r = g(${FIRST});`,
  ),
  uncertain(
    'the result of a generic callback',
    typed('declare function g<T>(x: () => #): T;', 'T'),
    `export const r = g(() => ${FIRST});`,
  ),
  uncertain(
    'a property of a generic interface',
    typed('interface Box<T> { o: # }', 'T'),
    `export const r: Box<string> = { o: ${FIRST} };`,
  ),
  uncertain(
    'an assigned property of a generic interface',
    typed('interface Box<T> { o: # }\ndeclare const box: Box<string>;', 'T'),
    `export const r = () => { box.o = ${FIRST}; };`,
  ),
  uncertain(
    'a generic alias',
    typed('type Maybe<T> = #;', 'T'),
    `export const r: Maybe<string> = ${FIRST};`,
  ),
  uncertain(
    'a parameter bounded by an Option',
    typed('declare function g<T extends #>(o: T): T;', 'unknown'),
    `export const r = g(${FIRST});`,
  ),
  certain(
    'a migrated generic parameter',
    'export const r = g(Option.firstSomeOf([p]));',
    `export const r = g(p !== undefined ? ${some('p')} : ${NONE});`,
    [P, same(G[1])],
  ),
  certain(
    'a generic parameter bounded by string',
    `export const r = g(${FIRST});`,
    'export const r = g(a);',
    [A, plainText('declare function g<T extends string>(o: #): T;', 'T')],
  ),
  certain('a concrete parameter', `export const r = g(${FIRST});`, 'export const r = g(a);', [
    A,
    plainText('declare function g(o: #): void;', 'string'),
  ]),
  certain(
    'an argument of a bare type parameter',
    'export const r = g(Option.product(a, b));',
    `export const r = g(${AB});`,
    [A, B, same('declare function g<T>(x: T): T;')],
  ),
  certain(
    'the result of a callback of map',
    "export const r = ['x'].map(() => Option.product(a, b));",
    `export const r = ['x'].map(() => ${AB});`,
  ),
  {
    ...certain(
      'the result of an Effect generator',
      'export const r = Effect.gen(function* () { return Option.product(a, b); });',
      `export const r = Effect.gen(function* () { return ${AB}; });`,
    ),
    header: "import { Effect, Option } from 'effect';",
  },
  {
    ...certain(
      'an argument of Effect.succeed',
      'export const r = Effect.succeed(Option.firstSomeOf([a, u]));',
      `export const r = Effect.succeed(a !== undefined ? ${some('a')} : u.kind === 'some' ? ${some('u.value')} : ${NONE});`,
      [A, U],
    ),
    header: "import { Effect, Option } from 'effect';",
  },
  ...["import { Option, pipe } from 'effect';", "import { Option, type pipe } from 'effect';"].map(
    (header) => ({
      ...certain(
        `a local pipe under ${header}`,
        'export function h(pipe: (o: Option.Option<[string, number]>) => void) { return pipe(Option.product(a, b)); }',
        'export function h(pipe: (o: [string, number] | undefined) => void) { return pipe(a !== undefined && b !== undefined ? [a, b] : undefined); }',
      ),
      header,
      reports: ['autoType', 'autoCombine'],
    }),
  ),
];

const HEADER = "import { Option } from 'effect';";
const silent = (name: string, ...rows: readonly string[]): ValidCase => ({
  name: `[OP-49] [regression] ${name} gives no report`,
  code: lines(...rows),
});

const valid: readonly ValidCase[] = [
  silent('the words in a string', HEADER, "export const r = 'Option.product(p, q)';"),
  silent('the words in a comment', HEADER, '// Option.product(p, q)', 'export const r = 1;'),
  silent('a typeof type', HEADER, 'export type R = typeof Option.product;'),
  silent(
    'a parameter named Option',
    HEADER,
    'export const r = (Option: any) => Option.product(1, 2);',
  ),
  silent(
    'a nested var named Option',
    HEADER,
    'export function f(x: any) { if (x) { var Option = x; } return Option.product(1, 2); }',
  ),
  silent(
    'an Option of another module',
    "import { Option } from './option.ts';",
    'export const r = Option.product(1, 2);',
  ),
];

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  { valid, invalid: [...places, ...reads, ...forms, ...generic].map(sampleCase) },
  { hosts: ['eslint'], typed: true },
);
