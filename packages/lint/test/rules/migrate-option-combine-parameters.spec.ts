import { runRuleCases } from '../harness.ts';
import { A, B, C, same, sampleCase, tagged, U } from '../support/combine-cases.ts';
import type { Declaration, Sample } from '../support/combine-cases.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';

const WITH_EFFECT = "import { Effect, Option } from 'effect';";
const TUPLE = '[string, number]';
const FIRST = 'Option.firstSomeOf([a, c])';
const PRODUCT = 'Option.product(a, b)';
const plain = (text: string, value: string): Declaration => [
  text.replace('#', `Option.Option<${value}>`),
  text.replace('#', `${value} | undefined`),
];
const K = same('declare const k: boolean;');
const CACHED = plain('let cached: # | undefined;', 'string');
const CELL = same(
  'interface Cell<T> { v: T }\ndeclare function put<T>(cell: Cell<T>, value: T): void;',
);
const PAIRS = plain('declare const pairs: Cell<#>;', TUPLE);
const ALIKE = same('declare function alike<T>(x: T, y: T): void;');

const sample = (
  id: string,
  report: string,
  name: string,
  given: readonly Declaration[],
  body: string,
): Sample => ({ name: `[${id}] ${name}`, header: WITH_EFFECT, given, body, reports: [report] });
const reported = (name: string, given: readonly Declaration[], body: string): Sample =>
  sample('OP-57', 'fallbackRepresentation', `${name} has no decided form`, given, body);
const flattened = (name: string, given: readonly Declaration[], body: string): Sample =>
  sample('OP-53', 'fallbackRepresentation', `${name} has no decided form`, given, body);
const kept = (name: string, body: string): Sample =>
  sample('OP-52', 'fallbackShape', `${name} has no safe rewrite`, [A, C, CACHED, K], body);
const rewritten = (
  id: string,
  name: string,
  given: readonly Declaration[],
  body: string,
  result: string,
): Sample => ({ ...sample(id, 'autoCombine', `${name} is rewritten`, given, body), result });

const assignments: readonly Sample[] = [
  kept('the operator ??=', `export const r = () => (cached ??= ${FIRST});`),
  kept('the operator ||=', `export const r = () => (cached ||= ${FIRST});`),
  kept('the operator &&=', `export const r = () => (cached &&= ${FIRST});`),
  kept('a branch after ??=', `export const r = () => (cached ??= k ? ${FIRST} : a);`),
  kept('a cast after ??=', `export const r = () => (cached ??= ${FIRST} as typeof cached);`),
  rewritten(
    'OP-52',
    'a direct assignment',
    [A, C, CACHED],
    `export const r = () => (cached = ${FIRST});`,
    'export const r = () => (cached = a ?? c);',
  ),
];

const flat: readonly Sample[] = [
  flattened('a callback of flatMap', [A, B], `export const r = ['x'].flatMap(() => ${PRODUCT});`),
  {
    ...flattened(
      'a callback of flatMap with a declared list',
      [A, B],
      `export const r: Option.Option<${TUPLE}>[] = ['x'].flatMap(() => ${PRODUCT});`,
    ),
    result: `export const r: (${TUPLE} | undefined)[] = ['x'].flatMap(() => ${PRODUCT});`,
    reports: ['autoType', 'fallbackRepresentation'],
  },
  flattened(
    'a first list in flatMap',
    [plain('declare const x: #;', 'string[]'), plain('declare const y: #;', 'string[]')],
    "export const r = ['x'].flatMap(() => Option.firstSomeOf([x, y]));",
  ),
  rewritten(
    'OP-53',
    'an argument of Promise.resolve',
    [A, C],
    `export const r = Promise.resolve(${FIRST});`,
    'export const r = Promise.resolve(a ?? c);',
  ),
];

const shared: readonly Sample[] = [
  reported(
    'product beside a tuple cell',
    [A, B, CELL, PAIRS],
    `export const r = () => put(pairs, ${PRODUCT});`,
  ),
  reported(
    'all beside a tuple cell',
    [A, B, CELL, PAIRS],
    'export const r = () => put(pairs, Option.all([a, b]));',
  ),
  reported(
    'a list and its cell in one argument',
    [A, B, CELL, PAIRS, same('declare function set<T>(x: { cell: Cell<T>; value: T }): void;')],
    `export const r = () => set({ cell: pairs, value: ${PRODUCT} });`,
  ),
  reported(
    'an inner value of one shared argument',
    [A, C, U, same('declare function fill<T>(x: { cell: T; value: T }): void;')],
    `export const r = () => fill({ cell: Effect.succeed(u), value: Effect.succeed(${FIRST}) });`,
  ),
  reported(
    'a list beside a list',
    [A, B, ALIKE],
    `export const r = () => alike(${PRODUCT}, null);`,
  ),
];

const joined: readonly Sample[] = [
  reported(
    'a list with no declared type',
    [A, C, U],
    `export const r = () => { const xs = []; xs.push(${FIRST}); xs.push(u); return xs; };`,
  ),
  reported(
    'a function that returns a joining function',
    [A, C, U, same('declare function orElse<B>(f: () => B): <A>(self: A) => A | B;')],
    `export const r = orElse(() => ${FIRST})(u);`,
  ),
  reported(
    'a result object that joins two parameters',
    [A, C, U, same('declare function both<X, Y>(x: X, y: Y): { v: X | Y };')],
    `export const r = both(${FIRST}, u);`,
  ),
  reported(
    'a generic interface that joins two parameters',
    [
      A,
      C,
      U,
      same(
        'interface Both<X, Y> { v: X | Y }\ndeclare function both<X, Y>(x: X, y: Y): Both<X, Y>;',
      ),
    ],
    `export const r = both(${FIRST}, u);`,
  ),
  reported(
    'a migrated operand beside a joined parameter',
    [
      same('declare const p: string | undefined;'),
      same(`declare const t: ${tagged('string | undefined')};`),
      same('declare function both<X, Y>(x: X, y: Y): { v: X | Y };'),
    ],
    'export const r = both(Option.firstSomeOf([p]), t);',
  ),
];

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  { valid: [], invalid: [...assignments, ...flat, ...shared, ...joined].map(sampleCase) },
  { hosts: ['eslint'], typed: true },
);
