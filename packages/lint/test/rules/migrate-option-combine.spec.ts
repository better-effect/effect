import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import {
  A,
  B,
  C,
  lines,
  N,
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

const AB = 'a !== undefined && b !== undefined';
const AC = 'a !== undefined && c !== undefined';
const PQ = 'p !== undefined && q !== undefined';
const JOIN = same('declare function join(x: string, y: number): string;');
const PICK = same('declare function pick(x: string, y: number): string | undefined;');
const PAIR = same('declare function pair<X, Y>(x: X, y: Y): X;');
const TUPLE = '[string, number]';

const rewritten: readonly Sample[] = [
  {
    name: '[OP-38] product of two plain options becomes one conditional tuple',
    given: [A, B],
    body: 'export const r = Option.product(a, b);',
    result: `export const r = ${AB} ? [a, b] as const : undefined;`,
  },
  {
    name: '[OP-38] all of three plain options tests each one in order',
    given: [A, B, C],
    body: 'export const r = Option.all([a, b, c]);',
    result: `export const r = ${AB} && c !== undefined ? [a, b, c] as const : undefined;`,
  },
  {
    name: '[OP-38] zipWith with a named combiner calls it with both values',
    given: [A, B, JOIN],
    body: 'export const r = Option.zipWith(a, b, join);',
    result: `export const r = ${AB} ? join(a, b) : undefined;`,
  },
  {
    name: '[OP-38] firstSomeOf of plain options becomes a nullish chain',
    given: [A, C],
    body: 'export const r = Option.firstSomeOf([a, c]);',
    result: 'export const r = a ?? c;',
  },
  {
    name: '[OP-39] a tagged operand of product is read through its kind',
    given: [A, U],
    body: 'export const r = Option.product(a, u);',
    result:
      "export const r = a !== undefined && u.kind === 'some' ? [a, u.value] as const : undefined;",
  },
  {
    name: '[OP-39] a tagged operand makes the result of firstSomeOf tagged',
    given: [A, U],
    body: 'export const r = Option.firstSomeOf([a, u]);',
    result: `export const r = a !== undefined ? ${some('a')} : u.kind === 'some' ? ${some('u.value')} : ${NONE};`,
  },
  {
    name: '[OP-40] a combiner that may return undefined gives a tagged result',
    given: [A, B, PICK],
    body: 'export const r = Option.zipWith(a, b, pick);',
    result: `export const r = ${AB} ? ${some('pick(a, b)')} : ${NONE};`,
  },
  {
    name: '[OP-40] a declared tagged result makes product tagged',
    given: [A, B],
    body: 'export const r: Option.Option<unknown> = Option.product(a, b);',
    result: `export const r: ${tagged('unknown')} = ${AB} ? ${some('[a, b] as const')} : ${NONE};`,
    reports: ['autoType', 'autoCombine'],
  },
  {
    name: '[OP-41] a present null of an option is the first present value',
    given: [N, A],
    body: 'export const r = Option.firstSomeOf([n, a]);',
    result: 'export const r = n !== undefined ? n : a !== undefined ? a : undefined;',
  },
  {
    name: '[OP-41] a present null of a migrated value is the first present value',
    given: [same('declare const m: string | null | undefined;'), A],
    body: 'export const r = Option.firstSomeOf([m, a]);',
    result: 'export const r = m !== undefined ? m : a !== undefined ? a : undefined;',
  },
  {
    name: '[OP-42] a declared tuple gets a mutable list from product',
    given: [A, B],
    body: `export const r: Option.Option<${TUPLE}> = Option.product(a, b);`,
    result: `export const r: ${TUPLE} | undefined = ${AB} ? [a, b] : undefined;`,
    reports: ['autoType', 'autoCombine'],
  },
  {
    name: '[OP-42] a declared array gets a mutable list from all',
    given: [A, C],
    body: 'export const r: Option.Option<string[]> = Option.all([a, c]);',
    result: `export const r: string[] | undefined = ${AC} ? [a, c] : undefined;`,
    reports: ['autoType', 'autoCombine'],
  },
  {
    name: '[OP-42] an array inside a declared union gets a mutable list',
    given: [A, C],
    body: 'export const r: Option.Option<string[] | null> = Option.all([a, c]);',
    result: `export const r: string[] | null | undefined = ${AC} ? [a, c] : undefined;`,
    reports: ['autoType', 'autoCombine'],
  },
  {
    name: '[OP-42] an array inside a declared tagged option gets a mutable list',
    given: [A, C],
    body: 'export const r: Option.Option<string[] | undefined> = Option.all([a, c]);',
    result: `export const r: ${tagged('string[] | undefined')} = ${AC} ? ${some('[a, c]')} : ${NONE};`,
    reports: ['autoType', 'autoCombine'],
  },
  {
    name: '[OP-42] a tuple inside a migrated tagged union gets a mutable list',
    given: [P, Q],
    body: `export const r: ${tagged(TUPLE)} = Option.product(p, q);`,
    result: `export const r: ${tagged(TUPLE)} = ${PQ} ? ${some('[p, q]')} : ${NONE};`,
  },
  {
    name: '[OP-44] a declared tagged result decides for a generic combiner',
    given: [A, B, PAIR],
    body: 'export const r: Option.Option<unknown> = Option.zipWith(a, b, pair);',
    result: `export const r: ${tagged('unknown')} = ${AB} ? ${some('pair(a, b)')} : ${NONE};`,
    reports: ['autoType', 'autoCombine'],
  },
  {
    name: '[OP-46] a cast around a nullish chain keeps its parentheses',
    given: [A, C],
    body: 'export const r = Option.firstSomeOf([a, c]) as unknown;',
    result: 'export const r = (a ?? c) as unknown;',
  },
  {
    name: '[OP-46] a truthiness test of a combination stops every fix of the file',
    given: [A, C],
    body: 'export const r = Option.firstSomeOf([a, c]) || 1;',
    reports: ['fallbackTruthiness', 'autoCombine'],
    isWhole: true,
  },
];

const PLAIN = [P, Q, S];
const XS = same('declare const xs: (string | undefined)[];');
const FIND = same('declare function find(): string | undefined;');
const shapeOf = (name: string, call: string, given = PLAIN): Sample => ({
  name: `[OP-43] ${name} has no safe rewrite`,
  given,
  body: `export const r = ${call};`,
  reports: ['fallbackShape'],
});

const shapes: readonly Sample[] = [
  shapeOf('all of a struct', 'Option.all({ p, q })'),
  shapeOf('all of a named list', 'Option.all(xs)', [XS]),
  shapeOf('all of an empty list', 'Option.all([])', []),
  shapeOf('a list with a hole', 'Option.all([p, , q])'),
  shapeOf('a list with a spread', 'Option.firstSomeOf([...xs])', [XS]),
  shapeOf('a call as an operand', 'Option.product(find(), q)', [FIND, Q]),
  shapeOf('a non-null assertion on an operand', 'Option.product(p!, q)'),
  shapeOf('a cast on an operand', 'Option.product(p as string | undefined, q)'),
  shapeOf('product with one argument', 'Option.product(p)'),
  shapeOf('an inline combiner', 'Option.zipWith(p, q, (x, y) => [x, y])'),
  shapeOf('a member as the combiner', 'Option.zipWith(q, q, Math.max)'),
  shapeOf('an operand that is assigned again', 'Option.product(t, q)', [
    Q,
    same('let t: string | undefined;\nt = String(q);'),
  ]),
];

const X = (type: string): Declaration => same(`declare const x: ${type};`);
const TWO = same(
  'declare function two(x: string, y: number): string;\ndeclare function two(x: number, y: string): number;',
);
const undecidedOf = (name: string, call: string, given: Sample['given']): Sample => ({
  name: `[OP-44] ${name} has no decided form`,
  ...(given === undefined ? {} : { given }),
  body: `export const r = ${call};`,
  reports: ['fallbackRepresentation'],
});

const undecided: readonly Sample[] = [
  undecidedOf('an unknown operand', 'Option.product(x, p)', [X('unknown'), P]),
  undecidedOf('an any operand', 'Option.product(x, p)', [X('any'), P]),
  undecidedOf('an operand without undefined', 'Option.product(x, p)', [X('string | null'), P]),
  undecidedOf('a generic combiner', 'Option.zipWith(p, q, pair)', [P, Q, PAIR]),
  undecidedOf('an overloaded combiner', 'Option.zipWith(p, q, two)', [P, Q, TWO]),
];

const commented = (name: string, body: string): Sample => ({
  name: `[OP-47] ${name} stays`,
  given: PLAIN,
  body,
  reports: ['fallbackShape'],
});

const comments: readonly Sample[] = [
  commented(
    'a block comment between the operands',
    'export const r = Option.product(p, /* k */ q);',
  ),
  commented(
    'a line comment after an operand',
    'export const r = Option.product(\n  p, // k\n  q);',
  ),
  commented('a comment in the callee', 'export const r = Option./* k */product(p, q);'),
];

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  { valid: [], invalid: [...rewritten, ...shapes, ...undecided, ...comments].map(sampleCase) },
  { hosts: ['eslint'], typed: true },
);

const untyped = (member: string, call: string): InvalidCase => ({
  name: `[OP-45] ${member} asks for type information`,
  code: lines(
    "import { Option } from 'effect';",
    'declare const a: unknown;',
    `export const r = ${call};`,
  ),
  errors: [report('needsTypes')],
  output: null,
});

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  {
    valid: [],
    invalid: [
      untyped('all', 'Option.all([a, a])'),
      untyped('product', 'Option.product(a, a)'),
      untyped('zipWith', 'Option.zipWith(a, a, String)'),
      untyped('firstSomeOf', 'Option.firstSomeOf([a, a])'),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
