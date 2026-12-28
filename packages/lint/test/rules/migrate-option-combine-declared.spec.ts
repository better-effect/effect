import { runRuleCases } from '../harness.ts';
import { A, B, C, lines, NONE, same, sampleCase, some, tagged } from '../support/combine-cases.ts';
import type { Declaration, Sample } from '../support/combine-cases.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';

const WITH_EFFECT = "import { Effect, Option } from 'effect';";
const TUPLE = '[string, number]';
const TEST = 'a !== undefined && b !== undefined';
const OB = 'export const r = Option.product(o, b);';
const OB_PLAIN =
  'export const r = o !== undefined && b !== undefined ? [o, b] as const : undefined;';

const generic = (text: string): Declaration => [
  text.replace('#', 'Option.Option<T>'),
  text.replace('#', tagged('T')),
];
const plain = (text: string, value: string): Declaration => [
  text.replace('#', `Option.Option<${value}>`),
  text.replace('#', `${value} | undefined`),
];

const FIND = generic('declare function find<T>(x: T): #;');
const BOX = generic('interface Box<T> { o: # }');
const BOXED = same('declare const box: Box<string>;');
const MAYBE = generic('type Maybe<T> = #;');
const LABEL = same('type Label = Maybe<string>;');

const unknownForm = (name: string, given: readonly Declaration[], body: string): Sample => ({
  name: `[OP-54] ${name} has another form than its declaration`,
  given,
  body,
  reports: ['fallbackRepresentation'],
});
const knownForm = (name: string, given: readonly Declaration[], first: string): Sample => ({
  name: `[OP-54] ${name} is rewritten`,
  given,
  body: lines(first, OB),
  result: lines(first, OB_PLAIN),
});

const operands: readonly Sample[] = [
  unknownForm('the result of a generic call', [FIND, B], lines("const o = find('x');", OB)),
  unknownForm(
    'a second name of a generic result',
    [FIND, B],
    lines("const first = find('x');", 'const o = first;', OB),
  ),
  unknownForm(
    'a generic alias',
    [generic('type Maybe<T> = #;'), same('declare const o: Maybe<string>;'), B],
    OB,
  ),
  unknownForm('a destructured property', [BOX, BOXED, B], lines('const { o } = box;', OB)),
  unknownForm('a property read', [BOX, BOXED, B], lines('const o = box.o;', OB)),
  unknownForm(
    'a destructured parameter',
    [BOX, B],
    'export function f({ o }: Box<string>) { return Option.product(o, b); }',
  ),
  unknownForm('an indexed type', [BOX, same("declare const o: Box<string>['o'];"), B], OB),
  unknownForm(
    'the awaited result of a generic call',
    [generic('declare function load<T>(x: T): Promise<#>;'), B],
    "export async function f() { const o = await load('x'); return Option.product(o, b); }",
  ),
  unknownForm(
    'the yielded result of a generic call',
    [generic('declare function load<T>(x: T): Effect.Effect<#>;'), B],
    "export function* f() { const o = yield* load('x'); return Option.product(o, b); }",
  ),
  unknownForm(
    'a callback parameter',
    [A, B],
    'export const r = [a].map((o) => Option.product(o, b));',
  ),
  {
    ...unknownForm(
      'the result of a function with no return type',
      [B],
      lines('const find = <T,>(x: T) => Option.some(x);', "const o = find('x');", OB),
    ),
    result: lines(`const find = <T,>(x: T) => (${some('x')});`, "const o = find('x');", OB),
    reports: ['autoConstruct', 'fallbackRepresentation'],
  },
  knownForm(
    'a generic result bounded by string',
    [plain('declare function find<T extends string>(x: T): #;', 'T'), B],
    "const o = find('x');",
  ),
  knownForm(
    'a concrete result',
    [plain('declare function find(): #;', 'string'), B],
    'const o = find();',
  ),
  knownForm(
    'a concrete destructured property',
    [plain('interface Box { o: # }', 'string'), same('declare const box: Box;'), B],
    'const { o } = box;',
  ),
  {
    name: '[OP-54] an awaited concrete result is rewritten',
    given: [plain('declare function load(): Promise<#>;', 'string'), B],
    body: 'export async function f() { const o = await load(); return Option.product(o, b); }',
    result:
      'export async function f() { const o = await load(); return o !== undefined && b !== undefined ? [o, b] as const : undefined; }',
  },
  {
    name: '[OP-54] a yielded concrete result is rewritten',
    given: [plain('declare function load(): Effect.Effect<#>;', 'string'), B],
    body: 'export function* f() { const o = yield* load(); return Option.product(o, b); }',
    result:
      'export function* f() { const o = yield* load(); return o !== undefined && b !== undefined ? [o, b] as const : undefined; }',
  },
  {
    name: '[OP-54] a migrated generic result is read through its kind',
    given: [same(FIND[1]), B],
    body: lines("const o = find('x');", OB),
    result: lines(
      "const o = find('x');",
      "export const r = o.kind === 'some' && b !== undefined ? [o.value, b] as const : undefined;",
    ),
  },
  {
    name: '[OP-54] a tagged operand with no present undefined keeps firstSomeOf plain',
    given: [same(FIND[1]), A],
    body: lines("const o = find('x');", 'export const r = Option.firstSomeOf([o, a]);'),
    result: lines(
      "const o = find('x');",
      "export const r = o.kind === 'some' ? o.value : a !== undefined ? a : undefined;",
    ),
  },
  {
    name: '[OP-54] the result of another combination is rewritten',
    given: [A, B, C],
    body: lines('const o = Option.firstSomeOf([a, c]);', OB),
    result: lines('const o = a ?? c;', OB_PLAIN),
    reports: ['autoCombine', 'autoCombine'],
  },
  unknownForm(
    'an alias of a generic alias',
    [MAYBE, LABEL, same('declare const o: Label;'), B],
    OB,
  ),
  unknownForm(
    'the result of a function that calls a generic function',
    [FIND, B],
    lines("const load = () => find('x');", 'const o = load();', OB),
  ),
  {
    name: '[OP-54] an alias of a concrete alias is rewritten',
    given: [
      plain('type Text = #;', 'string'),
      same('type Label = Text;'),
      same('declare const o: Label;'),
      B,
    ],
    body: OB,
    result: OB_PLAIN,
  },
].map((sample) => ({ header: WITH_EFFECT, ...sample }));

const PRODUCT = 'Option.product(a, b)';
const LIST = `${TEST} ? [a, b] : undefined`;
const CONST_LIST = `${TEST} ? [a, b] as const : undefined`;
const outer = (
  name: string,
  before: string,
  after: string,
  given: readonly Declaration[] = [A, B],
): Sample => ({
  name: `[OP-55] ${name}`,
  header: WITH_EFFECT,
  given,
  body: before,
  result: after,
  reports: ['autoType', 'autoCombine'],
});
const unreadable = (
  name: string,
  before: string,
  after: string,
  given: readonly Declaration[] = [A, B],
): Sample => ({
  ...outer(`${name} has no decided form`, before, after, given),
  reports: ['autoType', 'fallbackRepresentation'],
});

const FIRST = 'Option.firstSomeOf([a, c])';
const FIRST_TAGGED = `a !== undefined ? ${some('a')} : c !== undefined ? ${some('c')} : ${NONE}`;
const OPTIONAL = 'string | undefined';

const places: readonly Sample[] = [
  outer(
    'a tuple declared around Effect.succeed gets a mutable list',
    `export const r: Effect.Effect<Option.Option<${TUPLE}>> = Effect.succeed(${PRODUCT});`,
    `export const r: Effect.Effect<${TUPLE} | undefined> = Effect.succeed(${LIST});`,
  ),
  outer(
    'a tuple declared around Promise.resolve gets a mutable list',
    `export const r: Promise<Option.Option<${TUPLE}>> = Promise.resolve(${PRODUCT});`,
    `export const r: Promise<${TUPLE} | undefined> = Promise.resolve(${LIST});`,
  ),
  outer(
    'a tuple in a declared function result gets a mutable list',
    `export function f(): Effect.Effect<Option.Option<${TUPLE}>> { return Effect.succeed(${PRODUCT}); }`,
    `export function f(): Effect.Effect<${TUPLE} | undefined> { return Effect.succeed(${LIST}); }`,
  ),
  outer(
    'a tagged type declared around Effect.succeed gives a tagged result',
    `export const r: Effect.Effect<Option.Option<${OPTIONAL}>> = Effect.succeed(${FIRST});`,
    `export const r: Effect.Effect<${tagged(OPTIONAL)}> = Effect.succeed(${FIRST_TAGGED});`,
    [A, C],
  ),
  outer(
    'a tagged type declared around Effect.gen gives a tagged result',
    `export const r: Effect.Effect<Option.Option<unknown>> = Effect.gen(function* () { return ${PRODUCT}; });`,
    `export const r: Effect.Effect<${tagged('unknown')}> = Effect.gen(function* () { return ${TEST} ? ${some('[a, b] as const')} : ${NONE}; });`,
  ),
  outer(
    'a tuple in a declared result of Effect.gen gets a mutable list',
    `export const f = (): Effect.Effect<Option.Option<${TUPLE}>> => Effect.gen(function* () { return ${PRODUCT}; });`,
    `export const f = (): Effect.Effect<${TUPLE} | undefined> => Effect.gen(function* () { return ${LIST}; });`,
  ),
  outer(
    'a tuple in a declared object gets a mutable list',
    `export const r: Effect.Effect<{ o: Option.Option<${TUPLE}> }> = Effect.succeed({ o: ${PRODUCT} });`,
    `export const r: Effect.Effect<{ o: ${TUPLE} | undefined }> = Effect.succeed({ o: ${LIST} });`,
  ),
  outer(
    'a tuple in a declared list of map gets a mutable list',
    `export const r: Option.Option<${TUPLE}>[] = ['x'].map(() => ${PRODUCT});`,
    `export const r: (${TUPLE} | undefined)[] = ['x'].map(() => ${LIST});`,
  ),
  outer(
    'a tuple declared around an identity function gets a mutable list',
    `export const r: Option.Option<${TUPLE}> = id(${PRODUCT});`,
    `export const r: ${TUPLE} | undefined = id(${LIST});`,
    [A, B, same('declare function id<T>(x: T): T;')],
  ),
  outer(
    'a tuple declared after a yield gets a mutable list',
    `export function* f() { const r: Option.Option<${TUPLE}> = yield* Effect.succeed(${PRODUCT}); return r; }`,
    `export function* f() { const r: ${TUPLE} | undefined = yield* Effect.succeed(${LIST}); return r; }`,
  ),
  {
    ...outer(
      'a yielded result with no declared type keeps its own form',
      `export function* f() { const r = yield* Effect.succeed(${PRODUCT}); return r; }`,
      `export function* f() { const r = yield* Effect.succeed(${CONST_LIST}); return r; }`,
    ),
    reports: ['autoCombine'],
  },
  unreadable(
    'a wrapper that returns an object',
    `export const r: { o: Option.Option<${TUPLE}> } = wrap(${PRODUCT});`,
    `export const r: { o: ${TUPLE} | undefined } = wrap(${PRODUCT});`,
    [A, B, same('declare function wrap<T>(x: T): { o: T };')],
  ),
  unreadable(
    'a tagged property of a declared object',
    `export const r: Effect.Effect<{ o: Option.Option<unknown> }> = Effect.succeed({ o: ${PRODUCT} });`,
    `export const r: Effect.Effect<{ o: ${tagged('unknown')} }> = Effect.succeed({ o: ${PRODUCT} });`,
  ),
  {
    name: '[OP-55] a value for the type parameter of a receiver has no decided form',
    given: [
      A,
      C,
      [
        `declare const xs: Option.Option<${OPTIONAL}>[];`,
        `declare const xs: (${tagged(OPTIONAL)})[];`,
      ],
    ],
    body: `export const n = () => xs.push(${FIRST});`,
    reports: ['fallbackRepresentation'],
  },
  {
    name: '[OP-55] a variable with a generic first value has no decided form',
    given: [FIND, A],
    body: "export const r = () => { let t = find('x'); t = Option.firstSomeOf([a]); return t; };",
    reports: ['fallbackRepresentation'],
  },
  ...['Label', 'Maybe<string> | null'].map((target) => ({
    name: `[OP-53] a place of the type ${target} has another form than its instance`,
    given: [MAYBE, LABEL, A, C],
    body: `export const r: ${target} = ${FIRST};`,
    reports: ['fallbackRepresentation'],
  })),
  {
    name: '[OP-53] an optional parameter of a generic alias has another form than its instance',
    given: [MAYBE, same('declare function g(o?: Maybe<string>): void;'), A, C],
    body: `export const r = () => g(${FIRST});`,
    reports: ['fallbackRepresentation'],
  },
  ...['var x = x;', 'var x = y, y = x;'].map((cycle) => ({
    name: `[OP-62] the cycle ${cycle} has no decided form`,
    given: [A, C],
    body: `export const r = () => { ${cycle} x = ${FIRST}; return x; };`,
    reports: ['fallbackRepresentation'],
  })),
];

const JOIN = same('declare function join(x: string, y: number): string;');
const explicit: readonly Sample[] = [
  {
    name: '[OP-56] type arguments with undefined make firstSomeOf and its reader tagged',
    given: [A, C],
    body: lines(
      `const r = Option.firstSomeOf<${OPTIONAL}>([a, c]);`,
      'export const s = Option.isSome(r);',
    ),
    result: lines(`const r = ${FIRST_TAGGED};`, "export const s = r.kind === 'some';"),
    reports: ['autoCombine', 'autoTest'],
  },
  {
    name: '[OP-56] type arguments with undefined make zipWith tagged',
    given: [A, B, JOIN],
    body: `export const r = Option.zipWith<string, number, ${OPTIONAL}>(a, b, join);`,
    result: `export const r = ${TEST} ? ${some('join(a, b)')} : ${NONE};`,
  },
  {
    name: '[OP-56] type arguments without undefined keep the plain form',
    given: [A, C],
    body: 'export const r = Option.firstSomeOf<string>([a, c]);',
    result: 'export const r = a ?? c;',
  },
];

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  { valid: [], invalid: [...operands, ...places, ...explicit].map(sampleCase) },
  { hosts: ['eslint'], typed: true },
);
