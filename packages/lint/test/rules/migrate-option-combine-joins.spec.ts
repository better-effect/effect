import { runRuleCases } from '../harness.ts';
import {
  A,
  B,
  C,
  lines,
  NONE,
  same,
  sampleCase,
  some,
  tagged,
  U,
} from '../support/combine-cases.ts';
import type { Declaration, Sample } from '../support/combine-cases.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';

const WITH_EFFECT = "import { Effect, Option } from 'effect';";
const OPTIONAL = 'string | undefined';
const TAG = tagged(OPTIONAL);
const OPTION = `Option.Option<${OPTIONAL}>`;
const TUPLE = '[string, number]';
const FIRST = 'Option.firstSomeOf([a, c])';
const PRODUCT = 'Option.product(a, b)';
const FIRST_TAGGED = `a !== undefined ? ${some('a')} : c !== undefined ? ${some('c')} : ${NONE}`;
const LIST = 'a !== undefined && b !== undefined ? [a, b] : undefined';
const K = same('declare const k: boolean;');
const ID = same('declare function id<T>(x: T): T;');
const ALIKE = same('declare function alike<T>(x: T, y: T): T;');
const CELL = same(
  'interface Cell<T> { v: T }\ndeclare function put<T>(cell: Cell<T>, value: T): void;',
);
const optional = (text: string): Declaration => [text.replace('#', OPTION), text.replace('#', TAG)];
const BOTH = 'Option.firstSomeOf([a, u])';
const PICK = same('declare function pick(x: string, y: number): string | undefined;');
const FIND: Declaration = [
  'declare function find<T>(x: T): Option.Option<T>;',
  `declare function find<T>(x: T): ${tagged('T')};`,
];
const UNLIKE: ReadonlyMap<string, string> = new Map([
  ['a tagged call beside a plain branch', `export const r = k ? ${BOTH} : a;`],
  ['a tagged call after a plain branch', `export const r = k ? a : ${BOTH};`],
  ['a tagged call beside a nested plain branch', `export const r = k ? ${BOTH} : k ? u : a;`],
  [
    'a tagged combiner beside a plain branch',
    'export const r = k ? Option.zipWith(a, b, pick) : a;',
  ],
  ['a call beside a generic result', "export const r = k ? Option.firstSomeOf([a]) : find('x');"],
  ['a tagged call before a plain element', `export const r = [${BOTH}, a];`],
  ['a tagged call after a plain element', `export const r = [a, ${BOTH}];`],
  [
    'a tagged return of a function beside a plain return',
    `export function f() { if (k) return a; return ${BOTH}; }`,
  ],
  [
    'a tagged return of an arrow beside a plain return',
    `export const f = () => { if (k) return a; return ${BOTH}; };`,
  ],
  [
    'a tagged return of an async function beside a plain return',
    `export async function f() { if (k) return a; return ${BOTH}; }`,
  ],
  [
    'a tagged return of an Effect generator beside a plain return',
    `export const r = Effect.gen(function* () { if (k) return a; return ${BOTH}; });`,
  ],
]);

const reported = (name: string, given: readonly Declaration[], body: string): Sample => ({
  name: `${name} has no decided form`,
  header: WITH_EFFECT,
  given,
  body,
  reports: ['fallbackRepresentation'],
});
const rewritten = (
  name: string,
  given: readonly Declaration[],
  body: string,
  result: string,
): Sample => ({ name: `${name} is rewritten`, header: WITH_EFFECT, given, body, result });
const explicit = (
  name: string,
  given: readonly Declaration[],
  body: string,
  result: string,
): Sample => ({
  ...rewritten(`[OP-57] ${name}`, given, body, result),
  reports: ['autoType', 'autoCombine'],
});

const parameters: readonly Sample[] = [
  explicit(
    'a call in an explicit tagged type argument',
    [A, C],
    `export const r = Effect.succeed<${OPTION}>(${FIRST});`,
    `export const r = Effect.succeed<${TAG}>(${FIRST_TAGGED});`,
  ),
  explicit(
    'a call in an explicit tuple type argument',
    [A, B, ID],
    `export const r = id<Option.Option<${TUPLE}>>(${PRODUCT});`,
    `export const r = id<${TUPLE} | undefined>(${LIST});`,
  ),
  explicit(
    'a property in an explicit tuple type argument',
    [A, B, ID],
    `export const r = id<{ o: Option.Option<${TUPLE}> }>({ o: ${PRODUCT} });`,
    `export const r = id<{ o: ${TUPLE} | undefined }>({ o: ${LIST} });`,
  ),
  explicit(
    'a list element in an explicit tagged type argument',
    [A, C],
    `export const r = new Set<${OPTION}>([${FIRST}]);`,
    `export const r = new Set<${TAG}>([${FIRST_TAGGED}]);`,
  ),
  reported(
    '[OP-57] an explicit generic alias',
    [A, C, ID, ['type Maybe<T> = Option.Option<T>;', `type Maybe<T> = ${tagged('T')};`]],
    `export const r = id<Maybe<string>>(${FIRST});`,
  ),
  reported(
    '[OP-57] a tagged second argument',
    [A, C, U, ALIKE],
    `export const r = alike(${FIRST}, u);`,
  ),
  reported(
    '[OP-57] a tagged argument before the value',
    [A, C, CELL, optional('declare const cell: Cell<#>;')],
    `export const r = () => put(cell, ${FIRST});`,
  ),
  rewritten(
    '[OP-57] a plain argument before the value',
    [
      A,
      C,
      CELL,
      [
        'declare const cell: Cell<Option.Option<string>>;',
        'declare const cell: Cell<string | undefined>;',
      ],
    ],
    `export const r = () => put(cell, ${FIRST});`,
    'export const r = () => put(cell, a ?? c);',
  ),
  reported(
    '[OP-57] a value that the function joins with its receiver',
    [A, C, optional('declare const job: Promise<#>;')],
    `export const r = () => job.catch(() => ${FIRST});`,
  ),
  reported(
    '[OP-57] an inner value of two joined arguments',
    [A, C, U, ALIKE],
    `export const r = alike(Effect.succeed(${FIRST}), Effect.succeed(u));`,
  ),
];

const joins: readonly Sample[] = [
  {
    ...reported(
      '[OP-58] a branch beside a tagged branch',
      [A, C, U, K],
      lines(`const r = k ? ${FIRST} : u;`, 'export const s = Option.isSome(r);'),
    ),
    result: lines(`const r = k ? ${FIRST} : u;`, "export const s = r.kind === 'some';"),
    reports: ['fallbackRepresentation', 'autoTest'],
  },
  reported(
    '[OP-58] a return beside a tagged return',
    [A, C, U],
    `export function pick(k: boolean) { if (k) return u; return ${FIRST}; }`,
  ),
  reported(
    '[OP-58] a return of an arrow beside a tagged return',
    [A, C, U],
    `export const pick = (k: boolean) => { if (k) return u; return ${FIRST}; };`,
  ),
  reported(
    '[OP-58] a return of an async function beside a tagged return',
    [A, C, U],
    `export async function pick(k: boolean) { if (k) return u; return ${FIRST}; }`,
  ),
  reported(
    '[OP-58] a return of an Effect generator beside a tagged return',
    [A, C, U, K],
    `export const r = Effect.gen(function* () { if (k) return u; return ${FIRST}; });`,
  ),
  rewritten(
    '[OP-58] the one return of an async function',
    [A, C],
    `export async function pick() { return ${FIRST}; }`,
    'export async function pick() { return a ?? c; }',
  ),
  reported(
    '[OP-58] a return beside an end with no value',
    [A, C],
    `export function pick(k: boolean) { if (k) return ${FIRST}; }`,
  ),
  reported(
    '[OP-58] an element beside a tagged element',
    [A, C, U],
    `export const r = [${FIRST}, u];`,
  ),
  reported(
    '[OP-58] a property beside another object',
    [A, C, U],
    `export const r = [{ o: ${FIRST} }, { o: u }];`,
  ),
  reported(
    '[OP-58] an effect beside another effect',
    [A, C, U, K],
    `export const r = k ? Effect.succeed(${FIRST}) : Effect.succeed(u);`,
  ),
  reported(
    '[OP-58] a promise with a method that can join',
    [A, C, U],
    `export const r = Promise.resolve(${FIRST}).catch(() => u);`,
  ),
  reported(
    '[OP-58] a combiner beside a tagged branch',
    [A, B, U, K, same('declare function join(x: string, y: number): string;')],
    'export const r = k ? Option.zipWith(a, b, join) : u;',
  ),
  reported(
    '[OP-58] a variable with no type and no first value',
    [A, C],
    `export const f = () => { let r; r = ${FIRST}; return r; };`,
  ),
  reported(
    '[OP-58] a method of a class that implements an interface',
    [A, C, optional('interface Reader { read(): # }')],
    `export class Impl implements Reader { read() { return ${FIRST}; } }`,
  ),
  rewritten(
    '[OP-58] a method of a class of its own',
    [A, C],
    `export class Impl { read() { return ${FIRST}; } }`,
    'export class Impl { read() { return a ?? c; } }',
  ),
  rewritten(
    '[OP-58] a branch beside a plain branch',
    [A, C, K],
    `export const r = k ? ${FIRST} : a;`,
    'export const r = k ? a ?? c : a;',
  ),
  rewritten(
    '[OP-58] a return beside a plain return',
    [A, C],
    `export function pick(k: boolean) { if (k) return a; return ${FIRST}; }`,
    'export function pick(k: boolean) { if (k) return a; return a ?? c; }',
  ),
  rewritten(
    '[OP-58] a tagged call beside a tagged branch',
    [A, U, K],
    'export const r = k ? Option.firstSomeOf([a, u]) : u;',
    `export const r = k ? a !== undefined ? ${some('a')} : u.kind === 'some' ? ${some('u.value')} : ${NONE} : u;`,
  ),
  ...[...UNLIKE].map(([name, body]) => reported(`[OP-58] ${name}`, [A, B, U, K, PICK, FIND], body)),
  rewritten(
    '[OP-58] a tagged call beside a tagged element',
    [A, U],
    `export const r = [${BOTH}, u];`,
    `export const r = [a !== undefined ? ${some('a')} : u.kind === 'some' ? ${some('u.value')} : ${NONE}, u];`,
  ),
  {
    ...reported(
      '[OP-58] a call beside Option.none',
      [A, K],
      'export const r = k ? Option.firstSomeOf([a]) : Option.none();',
    ),
    reports: ['fallbackRepresentation', 'fallbackRepresentation'],
  },
];

const mixedOf = (name: string, before: string, after: string): Sample =>
  reported(
    `[OP-59] ${name}`,
    [B, [`declare const o: ${before};`, `declare const o: ${after};`]],
    'export const r = Option.product(o, b);',
  );

const mixed: readonly Sample[] = [
  {
    ...reported(
      '[OP-59] an optional parameter',
      [B],
      `export function f(u?: ${OPTION}) { return Option.product(u, b); }`,
    ),
    result: `export function f(u?: ${TAG}) { return Option.product(u, b); }`,
    reports: ['autoType', 'fallbackRepresentation'],
  },
  mixedOf('a tagged option beside undefined', `${OPTION} | undefined`, `${TAG} | undefined`),
  mixedOf('a tagged option beside null', `${OPTION} | null`, `${TAG} | null`),
  mixedOf(
    'a plain option beside undefined',
    'Option.Option<string> | undefined',
    'string | undefined | undefined',
  ),
  mixedOf('a migrated option beside undefined', `${TAG} | undefined`, `${TAG} | undefined`),
];

const shape = (name: string, given: readonly Declaration[], body: string): Sample => ({
  ...reported(`[OP-52] ${name}`, given, body),
  name: `[OP-52] ${name} has no safe rewrite`,
  reports: ['fallbackShape'],
});

const absent: readonly Sample[] = [
  shape(
    'the default of a generic property',
    [A, ['interface Box<T> { o?: Option.Option<T> }', `interface Box<T> { o?: ${tagged('T')} }`]],
    'export function f({ o = Option.firstSomeOf([a]) }: Box<string>) { return o; }',
  ),
  shape(
    'the default of a concrete property',
    [
      A,
      ['interface Box { o?: Option.Option<string> }', 'interface Box { o?: string | undefined }'],
    ],
    'export function f({ o = Option.firstSomeOf([a]) }: Box) { return o; }',
  ),
  shape(
    'the right side of a nullish chain',
    [
      A,
      C,
      [
        'declare const cached: Option.Option<string> | undefined;',
        'declare const cached: string | undefined | undefined;',
      ],
    ],
    `export const r = cached ?? ${FIRST};`,
  ),
  {
    ...shape('a call inside isSome', [A, B], `export const r = Option.isSome(${PRODUCT});`),
    result: `export const r = ${PRODUCT} !== undefined;`,
    reports: ['autoTest', 'fallbackShape'],
  },
  {
    ...shape('the test that isSome leaves', [A, B], `export const r = ${PRODUCT} !== undefined;`),
    reports: ['fallbackTruthiness', 'autoCombine'],
    isWhole: true,
  },
];

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  { valid: [], invalid: [...parameters, ...joins, ...mixed, ...absent].map(sampleCase) },
  { hosts: ['eslint'], typed: true },
);
