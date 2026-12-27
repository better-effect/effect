import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';

const HEADER = "import { Option } from 'effect';\n";
const NAMESPACE_HEADER = "import * as O from 'effect/Option';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const unionOf = (value: string): string => `{ kind: 'some'; value: ${value} } | { kind: 'none' }`;

type Declaration = readonly [before: string, after: string];

const PLAIN: Declaration = [
  'declare const a: Option.Option<string>;',
  'declare const a: string | undefined;',
];
const NULLABLE: Declaration = [
  'declare const n: Option.Option<string | null>;',
  'declare const n: string | null | undefined;',
];
const UNION: Declaration = [
  'declare const u: Option.Option<string | undefined>;',
  `declare const u: ${unionOf('string | undefined')};`,
];
const FIND_PLAIN: Declaration = [
  'declare function find(): Option.Option<string>;',
  'declare function find(): string | undefined;',
];
const FIND_NULLABLE: Declaration = [
  'declare function find(): Option.Option<string | null>;',
  'declare function find(): string | null | undefined;',
];
const FIND_UNION: Declaration = [
  'declare function find(): Option.Option<string | undefined>;',
  `declare function find(): ${unionOf('string | undefined')};`,
];

const typeCase = (
  name: string,
  code: string,
  output: string,
  messageId = 'autoType',
): InvalidCase => ({
  name,
  code: withHeader(code),
  errors: [report(messageId)],
  output: withHeader(output),
});

const siteCase = (
  name: string,
  declaration: Declaration,
  body: string,
  result: string,
  messageId: string,
): InvalidCase => ({
  name,
  code: withHeader(lines(declaration[0], body)),
  errors: [report('autoType'), report(messageId)],
  output: withHeader(lines(declaration[1], result)),
});

const shapeCase = (name: string, declaration: Declaration, body: string): InvalidCase => ({
  name,
  code: withHeader(lines(declaration[0], body)),
  errors: [report('autoType'), report('fallbackShape')],
  output: withHeader(lines(declaration[1], body)),
  followUp: true,
});

const noFixCase = (
  name: string,
  code: string,
  expectedMessages: readonly string[],
): InvalidCase => ({
  name,
  code: withHeader(code),
  errors: expectedMessages.map((message) => report(message)),
  output: null,
});

const typeCases: InvalidCase[] = [
  typeCase(
    '[OP-01] a string option becomes string | undefined',
    'declare const a: Option.Option<string>;',
    'declare const a: string | undefined;',
  ),
  typeCase(
    '[OP-01] a nullable string option keeps null and gains undefined',
    'declare const n: Option.Option<string | null>;',
    'declare const n: string | null | undefined;',
  ),
  typeCase(
    '[OP-02] a type argument that holds undefined gives the some/none union',
    'declare const a: Option.Option<string | undefined>;',
    `declare const a: ${unionOf('string | undefined')};`,
  ),
  typeCase(
    '[OP-02] an unknown type argument gives the union',
    'declare const a: Option.Option<unknown>;',
    `declare const a: ${unionOf('unknown')};`,
  ),
  typeCase(
    '[OP-02] an any type argument gives the union',
    'declare const a: Option.Option<any>;',
    `declare const a: ${unionOf('any')};`,
  ),
  typeCase(
    '[OP-02] an unconstrained type parameter gives the union',
    'declare function f<T>(a: Option.Option<T>): void;',
    `declare function f<T>(a: ${unionOf('T')}): void;`,
  ),
  typeCase(
    '[OP-02] a type parameter that may be undefined gives the union',
    'declare function f<T extends string | undefined>(a: Option.Option<T>): void;',
    `declare function f<T extends string | undefined>(a: ${unionOf('T')}): void;`,
  ),
  typeCase(
    '[OP-03] a type parameter bounded by string becomes T | undefined',
    'declare function f<T extends string>(a: Option.Option<T>): void;',
    'declare function f<T extends string>(a: T | undefined): void;',
  ),
  typeCase(
    '[OP-03] a type parameter intersected with an object type becomes T & {} | undefined',
    'declare function f<T>(a: Option.Option<T & {}>): void;',
    'declare function f<T>(a: T & {} | undefined): void;',
  ),
  typeCase(
    '[OP-04] an array of options keeps the parentheses around the union',
    'declare const xs: Option.Option<string>[];',
    'declare const xs: (string | undefined)[];',
  ),
  typeCase(
    '[OP-04] an option of a function type is wrapped in parentheses',
    'declare const g: Option.Option<() => void>;',
    'declare const g: (() => void) | undefined;',
  ),
  {
    name: '[OP-05] the outer of two nested options becomes the union first',
    code: withHeader('declare const a: Option.Option<Option.Option<string>>;'),
    errors: [report('autoType')],
    output: withHeader(`declare const a: ${unionOf('Option.Option<string>')};`),
    followUp: true,
  },
  typeCase(
    '[OP-05] the inner option of the union becomes string | undefined on the next pass',
    `declare const a: ${unionOf('Option.Option<string>')};`,
    `declare const a: ${unionOf('string | undefined')};`,
  ),
];

const constructCases: InvalidCase[] = [
  {
    name: '[OP-06] some with a plain expected type becomes the value',
    code: withHeader('const x: Option.Option<number> = Option.some(1);'),
    errors: [report('autoType'), report('autoConstruct')],
    output: withHeader('const x: number | undefined = 1;'),
  },
  {
    name: '[OP-06] none with a plain expected type becomes undefined',
    code: withHeader('const y: Option.Option<number> = Option.none();'),
    errors: [report('autoType'), report('autoConstruct')],
    output: withHeader('const y: number | undefined = undefined;'),
  },
  {
    name: '[OP-07] some with a union expected type becomes a tagged object',
    code: withHeader(
      lines(
        'declare const v: string | undefined;',
        'const x: Option.Option<string | undefined> = Option.some(v);',
      ),
    ),
    errors: [report('autoType'), report('autoConstruct')],
    output: withHeader(
      lines(
        'declare const v: string | undefined;',
        `const x: ${unionOf('string | undefined')} = { kind: 'some' as const, value: v };`,
      ),
    ),
  },
  {
    name: '[OP-07] none with a union expected type becomes the none object',
    code: withHeader('const y: Option.Option<string | undefined> = Option.none();'),
    errors: [report('autoType'), report('autoConstruct')],
    output: withHeader(`const y: ${unionOf('string | undefined')} = { kind: 'none' as const };`),
  },
  {
    name: '[OP-07] none as an arrow body is written in parentheses',
    code: withHeader('export const make = (): Option.Option<string | undefined> => Option.none();'),
    errors: [report('autoType'), report('autoConstruct')],
    output: withHeader(
      `export const make = (): ${unionOf('string | undefined')} => ({ kind: 'none' as const });`,
    ),
  },
  noFixCase(
    '[OP-08] none with no expected type has no representation to pick',
    'const z = Option.none();',
    ['fallbackRepresentation'],
  ),
];

const testCases: InvalidCase[] = [
  siteCase(
    '[OP-09] isSome on a plain option compares with undefined',
    PLAIN,
    'export const r = Option.isSome(a);',
    'export const r = a !== undefined;',
    'autoTest',
  ),
  siteCase(
    '[OP-09] a negated isNone keeps its negation around the comparison',
    PLAIN,
    'export const r = !Option.isNone(a);',
    'export const r = !(a === undefined);',
    'autoTest',
  ),
  siteCase(
    '[OP-09] isSome on a union option reads its kind',
    UNION,
    'export const r = Option.isSome(u);',
    "export const r = u.kind === 'some';",
    'autoTest',
  ),
  siteCase(
    '[OP-09] isNone on a union option reads its kind',
    UNION,
    'export const r = Option.isNone(u);',
    "export const r = u.kind === 'none';",
    'autoTest',
  ),
  siteCase(
    '[OP-09] a call as the operand stays one call',
    FIND_PLAIN,
    'export const r = Option.isSome(find());',
    'export const r = find() !== undefined;',
    'autoTest',
  ),
];

const LOAD = 'declare function load(): string;';

const matchCases: InvalidCase[] = [
  siteCase(
    '[OP-10] match on a plain option becomes a ternary on undefined',
    PLAIN,
    lines(
      LOAD,
      'export const r = Option.match(a, { onNone: () => load(), onSome: (v) => v.toUpperCase() });',
    ),
    lines(LOAD, 'export const r = a === undefined ? load() : a.toUpperCase();'),
    'autoMatch',
  ),
  siteCase(
    '[OP-10] the order of the two handlers does not matter',
    PLAIN,
    lines(
      LOAD,
      'export const r = Option.match(a, { onSome: (v) => v.toUpperCase(), onNone: () => load() });',
    ),
    lines(LOAD, 'export const r = a === undefined ? load() : a.toUpperCase();'),
    'autoMatch',
  ),
  siteCase(
    '[OP-10] an onSome handler with no parameter is allowed',
    PLAIN,
    lines(
      LOAD,
      "export const r = Option.match(a, { onNone: () => load(), onSome: () => 'here' });",
    ),
    lines(LOAD, "export const r = a === undefined ? load() : 'here';"),
    'autoMatch',
  ),
  siteCase(
    '[OP-10] identifier handlers are called in the branches',
    PLAIN,
    lines(
      'declare function none(): string;',
      'declare function show(value: string): string;',
      'export const r = Option.match(a, { onNone: none, onSome: show });',
    ),
    lines(
      'declare function none(): string;',
      'declare function show(value: string): string;',
      'export const r = a === undefined ? none() : show(a);',
    ),
    'autoMatch',
  ),
  siteCase(
    '[OP-11] match on a union option reads value for each use of the parameter',
    UNION,
    lines(
      'declare function load(): unknown;',
      'export const r = Option.match(u, { onNone: () => load(), onSome: (v) => [v, { v }] });',
    ),
    lines(
      'declare function load(): unknown;',
      "export const r = u.kind === 'none' ? load() : [u.value, { v: u.value }];",
    ),
    'autoMatch',
  ),
];

const shapeCases: InvalidCase[] = [
  shapeCase(
    '[OP-12] a match whose subject is a call has no rewrite',
    FIND_PLAIN,
    'export const r = Option.match(find(), { onNone: () => 0, onSome: (v) => v.length });',
  ),
  shapeCase(
    '[OP-12] a match handler with a block body has no rewrite',
    PLAIN,
    'export const r = Option.match(a, { onNone: () => { return 0; }, onSome: (v) => v.length });',
  ),
  shapeCase(
    '[OP-12] a getOrElse thunk with a block body has no rewrite',
    PLAIN,
    "export const r = Option.getOrElse(a, () => { return 'x'; });",
  ),
  shapeCase(
    '[OP-12] an async handler has no rewrite',
    PLAIN,
    'export const r = Option.match(a, { onNone: async () => 0, onSome: async (v) => v.length });',
  ),
  shapeCase(
    '[OP-12] a destructured onSome parameter has no rewrite',
    PLAIN,
    'export const r = Option.match(a, { onNone: () => 0, onSome: ({ length }) => length });',
  ),
  shapeCase(
    '[OP-12] a defaulted onSome parameter has no rewrite',
    PLAIN,
    "export const r = Option.match(a, { onNone: () => 0, onSome: (v = 'x') => v.length });",
  ),
  shapeCase(
    '[OP-12] a binding inside onSome that has the name of the subject has no rewrite',
    PLAIN,
    'export const r = Option.match(a, { onNone: () => [0], onSome: (v) => [1].map((a) => a + v.length) });',
  ),
  shapeCase(
    '[OP-12] a comment inside the call outside the handlers has no rewrite',
    PLAIN,
    'export const r = Option.match(a, /* note */ { onNone: () => 0, onSome: (v) => v.length });',
  ),
  {
    name: '[OP-12] a subject that is assigned again has no rewrite',
    code: withHeader(
      lines(
        'declare function make(): Option.Option<string>;',
        'let a = make();',
        'a = make();',
        'export const r = Option.match(a, { onNone: () => 0, onSome: (v) => v.length });',
      ),
    ),
    errors: [report('autoType'), report('fallbackShape')],
    output: withHeader(
      lines(
        'declare function make(): string | undefined;',
        'let a = make();',
        'a = make();',
        'export const r = Option.match(a, { onNone: () => 0, onSome: (v) => v.length });',
      ),
    ),
    followUp: true,
  },
  noFixCase(
    '[OP-12] a bare Option type with no type argument has no rewrite',
    'declare const b: Option.Option;',
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-12] the data-last form of match has no rewrite',
    'export const r = Option.match({ onNone: () => 0, onSome: (v: string) => v.length });',
    ['fallbackShape'],
  ),
];

const argumentCases: InvalidCase[] = [
  {
    name: '[OP-12] some with no argument has no rewrite',
    code: withHeader('export const x: Option.Option<number> = Option.some();'),
    errors: [report('autoType'), report('fallbackShape')],
    output: withHeader('export const x: number | undefined = Option.some();'),
    followUp: true,
  },
  {
    name: '[OP-12] some with two arguments has no rewrite',
    code: withHeader('export const x: Option.Option<number> = Option.some(1, 2);'),
    errors: [report('autoType'), report('fallbackShape')],
    output: withHeader('export const x: number | undefined = Option.some(1, 2);'),
    followUp: true,
  },
  {
    name: '[OP-12] some with a spread argument has no rewrite',
    code: withHeader(
      lines(
        'declare const xs: number[];',
        'export const x: Option.Option<number> = Option.some(...xs);',
      ),
    ),
    errors: [report('autoType'), report('fallbackShape')],
    output: withHeader(
      lines(
        'declare const xs: number[];',
        'export const x: number | undefined = Option.some(...xs);',
      ),
    ),
    followUp: true,
  },
];

const FALLBACK_DECLARATIONS = lines(
  'declare const x: string;',
  'declare const y: string;',
  'declare const z: string;',
  'declare function fallback(): string;',
);

const getOrElseCases: InvalidCase[] = [
  siteCase(
    '[OP-13] getOrElse with a thunk on a plain option becomes a nullish coalescing',
    PLAIN,
    lines(LOAD, 'export const r = Option.getOrElse(a, () => load());'),
    lines(LOAD, 'export const r = a ?? load();'),
    'autoGetOrElse',
  ),
  siteCase(
    '[OP-13] getOrElse with a function name calls the function',
    PLAIN,
    lines(
      'declare function fallback(): string;',
      'export const r = Option.getOrElse(a, fallback);',
    ),
    lines('declare function fallback(): string;', 'export const r = a ?? fallback();'),
    'autoGetOrElse',
  ),
  siteCase(
    '[OP-13] nullish coalescing next to a logical operator is parenthesised',
    PLAIN,
    lines(FALLBACK_DECLARATIONS, 'export const r = x || Option.getOrElse(a, () => y || z);'),
    lines(FALLBACK_DECLARATIONS, 'export const r = x || (a ?? (y || z));'),
    'autoGetOrElse',
  ),
  siteCase(
    '[OP-14] getOrElse on a nullable option keeps null as a present value',
    NULLABLE,
    "export const r = Option.getOrElse(n, () => 'd');",
    "export const r = n === undefined ? 'd' : n;",
    'autoGetOrElse',
  ),
  siteCase(
    '[OP-14] getOrElse on a union option reads kind and value',
    UNION,
    "export const r = Option.getOrElse(u, () => 'd');",
    "export const r = u.kind === 'some' ? u.value : 'd';",
    'autoGetOrElse',
  ),
  shapeCase(
    '[OP-14] getOrElse on a nullable option whose subject is a call has no rewrite',
    FIND_NULLABLE,
    "export const r = Option.getOrElse(find(), () => 'd');",
  ),
  shapeCase(
    '[OP-14] getOrElse on a union option whose subject is a call has no rewrite',
    FIND_UNION,
    "export const r = Option.getOrElse(find(), () => 'd');",
  ),
];

const memberCases: InvalidCase[] = [
  noFixCase(
    '[OP-15] a covered member used as a value has no rewrite',
    lines('declare const xs: unknown[];', 'export const r = xs.filter(Option.isSome);'),
    ['fallbackShape'],
  ),
  {
    name: '[OP-15] a member with no row adds no report of this rule',
    code: withHeader(
      lines(
        PLAIN[0],
        'declare function f(value: string): number;',
        'export const r = Option.map(a, f);',
      ),
    ),
    errors: [report('autoType')],
    output: withHeader(
      lines(
        PLAIN[1],
        'declare function f(value: string): number;',
        'export const r = Option.map(a, f);',
      ),
    ),
  },
];

const RUN = 'declare function run(): number;';

const truthinessCase = (
  name: string,
  body: string,
  extra: readonly string[] = [],
): InvalidCase => ({
  name,
  code: withHeader(lines(PLAIN[0], ...extra, RUN, body)),
  errors: [
    ...extra.map(() => report('autoType')),
    report('autoType'),
    report('fallbackTruthiness'),
  ],
  output: null,
});

const truthinessCases: InvalidCase[] = [
  truthinessCase(
    '[OP-16] an if on an option value changes meaning and blocks every fix',
    'if (a) run();',
  ),
  truthinessCase(
    '[OP-16] a conditional on an option value changes meaning and blocks every fix',
    'export const r = a ? 1 : 2;',
  ),
  truthinessCase(
    '[OP-16] a negation of an option value changes meaning and blocks every fix',
    'export const r = !a;',
  ),
  truthinessCase(
    '[OP-16] a logical and on an option value changes meaning and blocks every fix',
    'export const r = a && run();',
  ),
  truthinessCase(
    '[OP-16] a comparison of two option values changes meaning and blocks every fix',
    'export const r = a === b;',
    ['declare const b: Option.Option<string>;'],
  ),
  {
    name: '[OP-16] an if on isSome is not a truthiness test and is rewritten',
    code: withHeader(lines(PLAIN[0], RUN, 'if (Option.isSome(a)) run();')),
    errors: [report('autoType'), report('autoTest')],
    output: withHeader(lines(PLAIN[1], RUN, 'if (a !== undefined) run();')),
  },
];

const parentCases: InvalidCase[] = [
  siteCase(
    '[OP-22] an awaited getOrElse keeps the await on the whole replacement',
    PLAIN,
    "export const r = async () => await Option.getOrElse(a, () => 'x');",
    "export const r = async () => await (a ?? 'x');",
    'autoGetOrElse',
  ),
  siteCase(
    '[OP-22] an awaited match keeps the await on the whole ternary',
    PLAIN,
    lines(
      LOAD,
      'export const r = async () => await Option.match(a, { onNone: () => load(), onSome: (v) => v.toUpperCase() });',
    ),
    lines(LOAD, 'export const r = async () => await (a === undefined ? load() : a.toUpperCase());'),
    'autoMatch',
  ),
  siteCase(
    '[OP-22] an isSome that is cast to boolean keeps the cast on the comparison',
    PLAIN,
    'export const r = Option.isSome(a) as boolean;',
    'export const r = (a !== undefined) as boolean;',
    'autoTest',
  ),
  siteCase(
    '[OP-22] a getOrElse that is cast to string keeps the cast on the coalescing',
    PLAIN,
    "export const r = Option.getOrElse(a, () => 'x') as string;",
    "export const r = (a ?? 'x') as string;",
    'autoGetOrElse',
  ),
  siteCase(
    '[OP-22] an isNone with a satisfies clause keeps the clause on the comparison',
    PLAIN,
    'export const r = Option.isNone(a) satisfies boolean;',
    'export const r = (a === undefined) satisfies boolean;',
    'autoTest',
  ),
  siteCase(
    '[OP-22] a getOrElse with a non-null assertion keeps the assertion on the coalescing',
    PLAIN,
    "export const r = Option.getOrElse(a, () => 'x')!;",
    "export const r = (a ?? 'x')!;",
    'autoGetOrElse',
  ),
  siteCase(
    '[OP-22] an isSome behind an angle-bracket assertion keeps the assertion on the comparison',
    PLAIN,
    'export const r = <boolean>Option.isSome(a);',
    'export const r = <boolean>(a !== undefined);',
    'autoTest',
  ),
  siteCase(
    '[OP-22] [regression] a getOrElse as a call argument needs no parentheses',
    PLAIN,
    lines('declare function use(v: string): void;', "use(Option.getOrElse(a, () => 'x'));"),
    lines('declare function use(v: string): void;', "use(a ?? 'x');"),
    'autoGetOrElse',
  ),
];

const typeMeaningCases: InvalidCase[] = [
  typeCase(
    '[OP-23] a conditional type argument is wrapped before undefined joins it',
    "declare function f<A>(a: Option.Option<A extends string ? 'x' : 'y'>): void;",
    "declare function f<A>(a: (A extends string ? 'x' : 'y') | undefined): void;",
  ),
  typeCase(
    '[OP-23] a conditional type with an unconstrained branch gives the union',
    'declare function f<A, X>(a: Option.Option<A extends string ? X : never>): void;',
    `declare function f<A, X>(a: ${unionOf('A extends string ? X : never')}): void;`,
  ),
  typeCase(
    '[OP-23] an indexed access on an option keeps the union in parentheses',
    "declare const k: Option.Option<string>['x'];",
    "declare const k: (string | undefined)['x'];",
  ),
  typeCase(
    '[OP-23] a keyof operator on an option keeps the union in parentheses',
    'declare const k: keyof Option.Option<{ a: 1 }>;',
    'declare const k: keyof ({ a: 1 } | undefined);',
  ),
  typeCase(
    '[OP-23] an optional tuple element keeps the union in parentheses',
    'declare const t: [Option.Option<string>?];',
    'declare const t: [(string | undefined)?];',
  ),
  typeCase(
    '[OP-23] [regression] an infer type argument gives the union as it is',
    'type Inner<T> = T extends Option.Option<infer X> ? X : never;',
    `type Inner<T> = T extends ${unionOf('infer X')} ? X : never;`,
  ),
];

const sequenceCases: InvalidCase[] = [
  siteCase(
    '[OP-24] a match whose onSome body is a sequence expression keeps it in parentheses',
    PLAIN,
    "export const r = Option.match(a, { onNone: () => 'n', onSome: (v) => (v, 1) });",
    "export const r = a === undefined ? 'n' : (a, 1);",
    'autoMatch',
  ),
  siteCase(
    '[OP-24] a match whose onNone body is a sequence expression keeps it in parentheses',
    PLAIN,
    'export const r = Option.match(a, { onNone: () => (1, 2), onSome: (v) => v });',
    'export const r = a === undefined ? (1, 2) : a;',
    'autoMatch',
  ),
  siteCase(
    '[OP-24] a union match whose onSome body is a sequence expression keeps it in parentheses',
    UNION,
    "export const r = Option.match(u, { onNone: () => 'n', onSome: (v) => (v, 1) });",
    "export const r = u.kind === 'none' ? 'n' : (u.value, 1);",
    'autoMatch',
  ),
  siteCase(
    '[OP-24] [regression] a logical body of a match branch needs no parentheses',
    PLAIN,
    "export const r = Option.match(a, { onNone: () => 'n', onSome: (v) => v || 'z' });",
    "export const r = a === undefined ? 'n' : a || 'z';",
    'autoMatch',
  ),
  siteCase(
    '[OP-24] [regression] a getOrElse thunk that is a sequence expression keeps its parentheses',
    PLAIN,
    lines(
      'declare const y: string;',
      'declare const z: string;',
      'export const r = Option.getOrElse(a, () => (y, z));',
    ),
    lines('declare const y: string;', 'declare const z: string;', 'export const r = a ?? (y, z);'),
    'autoGetOrElse',
  ),
];

const NULLISH = 'declare const s: string | null | undefined;';
const UNDEFINABLE = 'declare const s: string | undefined;';
const NULLABLE_VALUE = 'declare const s: string | null;';
const TAGGED_NONE = "{ kind: 'none' as const }";
const taggedSome = (value: string): string => `{ kind: 'some' as const, value: ${value} }`;
const UNION_ANNOTATION = 'Option.Option<string | undefined>';

const annotatedCase = (
  name: string,
  declaration: string,
  before: string,
  after: string,
  messageId: string,
): InvalidCase => ({
  name,
  code: withHeader(lines(declaration, before)),
  errors: [report('autoType'), report(messageId)],
  output: withHeader(lines(declaration, after)),
});

const bridgePlainCases: InvalidCase[] = [
  annotatedCase(
    '[OP-26] fromNullishOr with a plain expected type becomes the value or undefined',
    NULLISH,
    'export const a: Option.Option<string> = Option.fromNullishOr(s);',
    'export const a: string | undefined = s ?? undefined;',
    'autoBridge',
  ),
  annotatedCase(
    '[OP-26] fromUndefinedOr with a plain expected type becomes the value',
    UNDEFINABLE,
    'export const a: Option.Option<string> = Option.fromUndefinedOr(s);',
    'export const a: string | undefined = s;',
    'autoBridge',
  ),
  annotatedCase(
    '[OP-26] fromNullOr with a plain expected type becomes the value or undefined',
    NULLABLE_VALUE,
    'export const a: Option.Option<string> = Option.fromNullOr(s);',
    'export const a: string | undefined = s ?? undefined;',
    'autoBridge',
  ),
  typeCase(
    '[OP-26] fromNullishOr with no annotation is decided by the type of the call',
    lines(NULLISH, 'export const a = Option.fromNullishOr(s);'),
    lines(NULLISH, 'export const a = s ?? undefined;'),
    'autoBridge',
  ),
];

const bridgeTaggedCases: InvalidCase[] = [
  annotatedCase(
    '[OP-27] fromNullishOr with a union expected type builds the tagged object with a null test',
    NULLISH,
    `export const a: ${UNION_ANNOTATION} = Option.fromNullishOr(s);`,
    `export const a: ${unionOf('string | undefined')} = s == null ? ${TAGGED_NONE} : ${taggedSome('s')};`,
    'autoBridge',
  ),
  annotatedCase(
    '[OP-27] fromUndefinedOr with a union expected type tests against undefined',
    UNDEFINABLE,
    `export const a: ${UNION_ANNOTATION} = Option.fromUndefinedOr(s);`,
    `export const a: ${unionOf('string | undefined')} = s === undefined ? ${TAGGED_NONE} : ${taggedSome('s')};`,
    'autoBridge',
  ),
  annotatedCase(
    '[OP-27] fromNullOr with a union expected type tests against null',
    NULLABLE_VALUE,
    `export const a: ${UNION_ANNOTATION} = Option.fromNullOr(s);`,
    `export const a: ${unionOf('string | undefined')} = s === null ? ${TAGGED_NONE} : ${taggedSome('s')};`,
    'autoBridge',
  ),
  {
    name: '[OP-27] a tagged bridge whose subject is a call would read the call twice and has no rewrite',
    code: withHeader(
      lines(
        'declare function f(): string | null | undefined;',
        `export const a: ${UNION_ANNOTATION} = Option.fromNullishOr(f());`,
      ),
    ),
    errors: [report('autoType'), report('fallbackShape')],
    output: withHeader(
      lines(
        'declare function f(): string | null | undefined;',
        `export const a: ${unionOf('string | undefined')} = Option.fromNullishOr(f());`,
      ),
    ),
    followUp: true,
  },
];

const extractPlainCases: InvalidCase[] = [
  siteCase(
    '[OP-28] getOrUndefined on a plain option becomes the value',
    PLAIN,
    'export const r = Option.getOrUndefined(a);',
    'export const r = a;',
    'autoExtract',
  ),
  siteCase(
    '[OP-28] getOrNull on a plain option coalesces to null',
    PLAIN,
    'export const r = Option.getOrNull(a);',
    'export const r = a ?? null;',
    'autoExtract',
  ),
  siteCase(
    '[OP-28] getOrNull on a nullable option keeps null as the value and coalesces undefined',
    NULLABLE,
    'export const r = Option.getOrNull(n);',
    'export const r = n ?? null;',
    'autoExtract',
  ),
  siteCase(
    '[OP-28] getOrNull whose subject is a call reads the call once',
    FIND_PLAIN,
    'export const r = Option.getOrNull(find());',
    'export const r = find() ?? null;',
    'autoExtract',
  ),
  siteCase(
    '[OP-28] getOrUndefined whose subject is a call becomes the call',
    FIND_PLAIN,
    'export const r = Option.getOrUndefined(find());',
    'export const r = find();',
    'autoExtract',
  ),
];

const extractTaggedCases: InvalidCase[] = [
  siteCase(
    '[OP-29] getOrUndefined on a union option reads value after a kind test',
    UNION,
    'export const r = Option.getOrUndefined(u);',
    "export const r = u.kind === 'some' ? u.value : undefined;",
    'autoExtract',
  ),
  siteCase(
    '[OP-29] getOrNull on a union option reads value after a kind test',
    UNION,
    'export const r = Option.getOrNull(u);',
    "export const r = u.kind === 'some' ? u.value : null;",
    'autoExtract',
  ),
  shapeCase(
    '[OP-29] getOrNull on a union option whose subject is a call has no rewrite',
    FIND_UNION,
    'export const r = Option.getOrNull(find());',
  ),
  shapeCase(
    '[OP-29] getOrUndefined on a union option whose subject is a call has no rewrite',
    FIND_UNION,
    'export const r = Option.getOrUndefined(find());',
  ),
  {
    name: '[OP-29] a union subject that is assigned again has no rewrite',
    code: withHeader(
      lines(
        'declare function make(): Option.Option<string | undefined>;',
        'let u = make();',
        'u = make();',
        'export const r = Option.getOrNull(u);',
      ),
    ),
    errors: [report('autoType'), report('fallbackShape')],
    output: withHeader(
      lines(
        `declare function make(): ${unionOf('string | undefined')};`,
        'let u = make();',
        'u = make();',
        'export const r = Option.getOrNull(u);',
      ),
    ),
    followUp: true,
  },
];

const parentExtractCases: InvalidCase[] = [
  siteCase(
    '[OP-30] getOrNull next to a logical or is parenthesised',
    PLAIN,
    lines('declare const x: string | null;', 'export const r = x || Option.getOrNull(a);'),
    lines('declare const x: string | null;', 'export const r = x || (a ?? null);'),
    'autoExtract',
  ),
  siteCase(
    '[OP-30] getOrNull before an optional chain is parenthesised',
    PLAIN,
    'export const r = Option.getOrNull(a)?.length;',
    'export const r = (a ?? null)?.length;',
    'autoExtract',
  ),
  {
    name: '[OP-30] getOrNull of a conditional operand parenthesises the operand',
    code: withHeader(
      lines(
        PLAIN[0],
        'declare const b: Option.Option<string>;',
        'declare const k: boolean;',
        'export const r = Option.getOrNull(k ? a : b);',
      ),
    ),
    errors: [report('autoType'), report('autoType'), report('autoExtract')],
    output: withHeader(
      lines(
        PLAIN[1],
        'declare const b: string | undefined;',
        'declare const k: boolean;',
        'export const r = (k ? a : b) ?? null;',
      ),
    ),
  },
];

const bridgeShapeCases: InvalidCase[] = [
  noFixCase(
    '[OP-31] fromNullishOr with no argument has no rewrite',
    'export const r = Option.fromNullishOr();',
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-31] fromNullishOr with two arguments has no rewrite',
    lines(NULLISH, 'export const r = Option.fromNullishOr(s, s);'),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-31] fromNullishOr with a spread argument has no rewrite',
    lines('declare const xs: string[];', 'export const r = Option.fromNullishOr(...xs);'),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-31] a bridge used as a value has no rewrite',
    lines('declare const xs: string[];', 'export const r = xs.map(Option.fromNullOr);'),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-31] fromNullishOr of a null value is an option of never and needs a hand edit',
    lines('declare const nv: null;', 'export const r = Option.fromNullishOr(nv);'),
    ['fallbackRepresentation'],
  ),
];

const extractShapeCases: InvalidCase[] = [
  noFixCase(
    '[OP-31] getOrNull with no argument has no rewrite',
    'export const r = Option.getOrNull();',
    ['fallbackShape'],
  ),
  shapeCase(
    '[OP-31] getOrNull with two arguments has no rewrite',
    PLAIN,
    'export const r = Option.getOrNull(a, a);',
  ),
  noFixCase(
    '[OP-31] getOrUndefined with a spread argument has no rewrite',
    lines('declare const xs: unknown[];', 'export const r = Option.getOrUndefined(...xs);'),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-31] an extractor used as a value has no rewrite',
    lines('declare const xs: unknown[];', 'export const r = xs.map(Option.getOrNull);'),
    ['fallbackShape'],
  ),
];

const bridgeCommentCases: InvalidCase[] = [
  noFixCase(
    '[OP-35] a block comment before the operand of a bridge stays and the call has no rewrite',
    lines(NULLISH, 'export const r = Option.fromNullishOr(/* keep */ s);'),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-35] a block comment after the operand of a bridge stays and the call has no rewrite',
    lines(NULLISH, 'export const r = Option.fromNullishOr(s /* keep */);'),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-35] a line comment before the operand of a bridge stays and the call has no rewrite',
    lines(NULLISH, 'export const r = Option.fromNullishOr(// keep', 's);'),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-35] a comment in a tagged bridge stays and the call has no rewrite',
    lines(NULLISH, 'export const r = Option.fromNullOr(/* keep */ s);'),
    ['fallbackShape'],
  ),
];

const extractCommentCases: InvalidCase[] = [
  shapeCase(
    '[OP-35] a comment after the operand of getOrNull stays and the call has no rewrite',
    PLAIN,
    'export const r = Option.getOrNull(a /* keep */);',
  ),
  shapeCase(
    '[OP-35] a comment before the operand of getOrUndefined stays and the call has no rewrite',
    PLAIN,
    'export const r = Option.getOrUndefined(/* keep */ a);',
  ),
  shapeCase(
    '[OP-35] a comment in a tagged getOrNull stays and the call has no rewrite',
    UNION,
    'export const r = Option.getOrNull(/* keep */ u);',
  ),
  shapeCase(
    '[OP-35] a comment inside the callee of getOrNull stays and the call has no rewrite',
    PLAIN,
    'export const r = Option./* keep */getOrNull(a);',
  ),
  siteCase(
    '[OP-35] a comment inside the operand of getOrNull is kept in the rewrite',
    FIND_PLAIN,
    'export const r = Option.getOrNull(find(/* keep */));',
    'export const r = find(/* keep */) ?? null;',
    'autoExtract',
  ),
  typeCase(
    '[OP-35] a comment inside the operand of a bridge is kept in the rewrite',
    lines(
      'declare function f(): string | null;',
      'export const r = Option.fromNullishOr(f(/* keep */));',
    ),
    lines('declare function f(): string | null;', 'export const r = f(/* keep */) ?? undefined;'),
    'autoBridge',
  ),
];

const UNION_RESULT = unionOf('string | undefined');
const TAGGED_NULLISH = `s == null ? ${TAGGED_NONE} : ${taggedSome('s')}`;
const TAKES_UNION: Declaration = [
  `declare function g(o: ${UNION_ANNOTATION}): void;`,
  `declare function g(o: ${UNION_RESULT}): void;`,
];

const bridgePositionCases: InvalidCase[] = [
  annotatedCase(
    '[OP-36] a bridge in a return statement follows the declared return type',
    NULLISH,
    `export function f(): ${UNION_ANNOTATION} { return Option.fromNullishOr(s); }`,
    `export function f(): ${UNION_RESULT} { return ${TAGGED_NULLISH}; }`,
    'autoBridge',
  ),
  annotatedCase(
    '[OP-36] a bridge in the return statement of an async function follows the awaited type',
    NULLISH,
    `export async function f(): Promise<${UNION_ANNOTATION}> { return Option.fromNullishOr(s); }`,
    `export async function f(): Promise<${UNION_RESULT}> { return ${TAGGED_NULLISH}; }`,
    'autoBridge',
  ),
  annotatedCase(
    '[OP-36] a bridge as an argument follows the parameter type',
    NULLISH,
    lines(TAKES_UNION[0], 'g(Option.fromNullishOr(s));'),
    lines(TAKES_UNION[1], `g(${TAGGED_NULLISH});`),
    'autoBridge',
  ),
  annotatedCase(
    '[OP-36] a bridge as an optional argument follows the parameter type',
    NULLISH,
    lines(`declare function g(o?: ${UNION_ANNOTATION}): void;`, 'g(Option.fromNullishOr(s));'),
    lines(`declare function g(o?: ${UNION_RESULT}): void;`, `g(${TAGGED_NULLISH});`),
    'autoBridge',
  ),
  annotatedCase(
    '[OP-36] a bridge as a property follows the property type',
    NULLISH,
    `export const h: { p: ${UNION_ANNOTATION} } = { p: Option.fromNullishOr(s) };`,
    `export const h: { p: ${UNION_RESULT} } = { p: ${TAGGED_NULLISH} };`,
    'autoBridge',
  ),
  typeCase(
    '[OP-36] a bridge as an argument of a migrated function follows its tagged parameter',
    lines(NULLISH, TAKES_UNION[1], 'g(Option.fromNullishOr(s));'),
    lines(NULLISH, TAKES_UNION[1], `g(${TAGGED_NULLISH});`),
    'autoBridge',
  ),
  shapeCase(
    '[OP-36] a bridge of a call in a tagged argument would read the call twice and has no rewrite',
    TAKES_UNION,
    lines('declare function find(): string | null;', 'g(Option.fromNullishOr(find()));'),
  ),
  annotatedCase(
    '[OP-36] [regression] a bridge in a return statement with a plain return type stays plain',
    NULLISH,
    'export function f(): Option.Option<string> { return Option.fromNullishOr(s); }',
    'export function f(): string | undefined { return s ?? undefined; }',
    'autoBridge',
  ),
];

const bridgeDeferredCases: InvalidCase[] = [
  typeCase(
    '[OP-37] fromNullOr of an unconstrained type parameter builds the tagged object',
    'export function f<T>(x: T) { return Option.fromNullOr(x); }',
    `export function f<T>(x: T) { return x === null ? ${TAGGED_NONE} : ${taggedSome('x')}; }`,
    'autoBridge',
  ),
  typeCase(
    '[OP-37] fromNullOr of a type parameter that may be undefined builds the tagged object',
    'export function f<T extends string | null | undefined>(x: T) { return Option.fromNullOr(x); }',
    `export function f<T extends string | null | undefined>(x: T) { return x === null ? ${TAGGED_NONE} : ${taggedSome('x')}; }`,
    'autoBridge',
  ),
  typeCase(
    '[OP-37] fromUndefinedOr of an unconstrained type parameter builds the tagged object',
    'export function f<T>(x: T) { return Option.fromUndefinedOr(x); }',
    `export function f<T>(x: T) { return x === undefined ? ${TAGGED_NONE} : ${taggedSome('x')}; }`,
    'autoBridge',
  ),
  {
    name: '[OP-37] isSome on a bridge of an unconstrained type parameter reads the kind',
    code: withHeader(
      'export function f<T>(x: T) { const o = Option.fromNullOr(x); return Option.isSome(o); }',
    ),
    errors: [report('autoBridge'), report('autoTest')],
    output: withHeader(
      `export function f<T>(x: T) { const o = x === null ? ${TAGGED_NONE} : ${taggedSome('x')}; return o.kind === 'some'; }`,
    ),
  },
  typeCase(
    '[OP-37] [regression] fromNullOr of a type parameter that excludes undefined stays plain',
    'export function f<T extends string | null>(x: T) { return Option.fromNullOr(x); }',
    'export function f<T extends string | null>(x: T) { return x ?? undefined; }',
    'autoBridge',
  ),
  typeCase(
    '[OP-37] [regression] fromNullishOr of an unconstrained type parameter stays plain',
    'export function f<T>(x: T) { return Option.fromNullishOr(x); }',
    'export function f<T>(x: T) { return x ?? undefined; }',
    'autoBridge',
  ),
  typeCase(
    '[OP-37] [regression] fromUndefinedOr of a bounded type parameter stays the value',
    'export function f<T extends string | undefined>(x: T) { return Option.fromUndefinedOr(x); }',
    'export function f<T extends string | undefined>(x: T) { return x; }',
    'autoBridge',
  ),
];

const GUARD_A = "if (a === undefined) throw new Error('a is missing');";
const GUARD_N = "if (n === undefined) throw new Error('n is missing');";
const GUARD_U = "if (u.kind !== 'some') throw new Error('u is missing');";
const THROW_M = "() => new Error('m')";
const ON_NONE = 'declare function onNone(): Error;';
const LOCAL_ERROR = 'class Error {}';
const DECLARED_V = 'const v = Option.getOrThrow(a);';

const throwCase = (
  name: string,
  declaration: Declaration,
  body: string,
  result: string,
): InvalidCase => siteCase(name, declaration, body, result, 'autoGetOrThrow');

const throwValueCases: InvalidCase[] = [
  throwCase(
    '[OP-38] a plain option in a const gets a guard and the value',
    PLAIN,
    DECLARED_V,
    lines(GUARD_A, 'const v = a;'),
  ),
  throwCase(
    '[OP-3434-1] OP-38 a nullable option keeps null as a present value',
    NULLABLE,
    'const v = Option.getOrThrow(n);',
    lines(GUARD_N, 'const v = n;'),
  ),
  throwCase(
    '[OP-3434-2] OP-38 a union option is tested by its kind and gives its value',
    UNION,
    'const v = Option.getOrThrow(u);',
    lines(GUARD_U, 'const v = u.value;'),
  ),
  throwCase(
    '[OP-3434-3] OP-38 getOrThrowWith throws the body of its thunk',
    PLAIN,
    `const v = Option.getOrThrowWith(a, ${THROW_M});`,
    lines("if (a === undefined) throw new Error('m');", 'const v = a;'),
  ),
  throwCase(
    '[OP-3434-4] OP-38 getOrThrowWith on a union option throws the body of its thunk',
    UNION,
    `const v = Option.getOrThrowWith(u, ${THROW_M});`,
    lines("if (u.kind !== 'some') throw new Error('m');", 'const v = u.value;'),
  ),
  throwCase(
    '[OP-3434-5] OP-38 getOrThrowWith calls a function that is passed by name',
    PLAIN,
    lines(ON_NONE, 'const v = Option.getOrThrowWith(a, onNone);'),
    lines(ON_NONE, 'if (a === undefined) throw onNone();', 'const v = a;'),
  ),
  throwCase(
    '[OP-3434-6] OP-38 a let declaration gets the guard before it',
    PLAIN,
    'let v = Option.getOrThrow(a);',
    lines(GUARD_A, 'let v = a;'),
  ),
];

const throwStatementCases: InvalidCase[] = [
  throwCase(
    '[OP-39] a call that is a statement of its own becomes the guard alone',
    PLAIN,
    'Option.getOrThrow(a);',
    GUARD_A,
  ),
  throwCase(
    '[OP-3434-7] OP-39 a return on an indented line keeps the indent for both lines',
    PLAIN,
    lines('export function f() {', '  return Option.getOrThrow(a);', '}'),
    lines('export function f() {', `  ${GUARD_A}`, '  return a;', '}'),
  ),
  throwCase(
    '[OP-3434-8] OP-39 a return after other code on its line gets the guard one space before',
    UNION,
    'export function f() { return Option.getOrThrow(u); }',
    `export function f() { ${GUARD_U} return u.value; }`,
  ),
  {
    name: '[OP-3434-9] OP-39 a type parameter gives the tagged guard',
    code: withHeader('function f<T>(o: Option.Option<T>) { return Option.getOrThrow(o); }'),
    errors: [report('autoType'), report('autoGetOrThrow')],
    output: withHeader(
      `function f<T>(o: ${unionOf('T')}) { if (o.kind !== 'some') throw new Error('o is missing'); return o.value; }`,
    ),
  },
  throwCase(
    '[OP-3434-10] OP-39 a statement in a switch case gets the guard there',
    PLAIN,
    'switch (1) { case 1: Option.getOrThrow(a); }',
    `switch (1) { case 1: ${GUARD_A} }`,
  ),
  throwCase(
    '[OP-3434-11] OP-39 a statement in a static block gets the guard there',
    PLAIN,
    'export class C { static { Option.getOrThrow(a); } }',
    `export class C { static { ${GUARD_A} } }`,
  ),
  throwCase(
    '[OP-3434-12] OP-39 a statement in a namespace body gets the guard there',
    PLAIN,
    'namespace N { Option.getOrThrow(a); }',
    `namespace N { ${GUARD_A} }`,
  ),
];

const badShapeCase = (name: string, body: string): InvalidCase => shapeCase(name, PLAIN, body);

const throwShapeCases: InvalidCase[] = [
  badShapeCase(
    '[OP-40] a call inside an array has no rewrite',
    'export const r = [Option.getOrThrow(a)];',
  ),
  badShapeCase(
    '[OP-3434-13] OP-40 an exported declaration has no rewrite',
    'export const r = Option.getOrThrow(a);',
  ),
  badShapeCase(
    '[OP-3434-14] OP-40 a second declarator has no rewrite',
    'const k = 1, v = Option.getOrThrow(a);',
  ),
  badShapeCase(
    '[OP-3434-15] OP-40 a var declaration has no rewrite',
    'var v = Option.getOrThrow(a);',
  ),
  badShapeCase(
    '[OP-3434-16] OP-40 the body of an if with no block has no rewrite',
    'if (1 > 0) Option.getOrThrow(a);',
  ),
  badShapeCase(
    '[OP-3434-17] OP-40 an arrow body has no rewrite',
    'export const f = () => Option.getOrThrow(a);',
  ),
  badShapeCase(
    '[OP-3434-18] OP-40 the initialiser of a for loop has no rewrite',
    'for (const v = Option.getOrThrow(a); ; ) break;',
  ),
  badShapeCase(
    '[OP-3434-19] OP-40 a labelled statement has no rewrite',
    'label: Option.getOrThrow(a);',
  ),
  badShapeCase(
    '[OP-3434-20] OP-40 a type assertion around the call has no rewrite',
    'Option.getOrThrow(a) as string;',
  ),
  badShapeCase('[OP-3434-21] OP-40 an optional call has no rewrite', 'Option.getOrThrow?.(a);'),
  shapeCase(
    '[OP-3434-22] OP-40 a subject that is a call has no rewrite',
    FIND_PLAIN,
    'const v = Option.getOrThrow(find());',
  ),
  badShapeCase(
    '[OP-3434-23] OP-40 getOrThrow with two arguments has no rewrite',
    'Option.getOrThrow(a, a);',
  ),
  badShapeCase(
    '[OP-3434-24] OP-40 getOrThrowWith with one argument has no rewrite',
    'Option.getOrThrowWith(a);',
  ),
  noFixCase(
    '[OP-3434-25] OP-40 getOrThrow with no argument has no rewrite',
    'Option.getOrThrow();',
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-3434-26] OP-40 getOrThrow with a spread argument has no rewrite',
    lines('declare const xs: unknown[];', 'Option.getOrThrow(...xs);'),
    ['fallbackShape'],
  ),
  badShapeCase(
    '[OP-3434-27] OP-40 a thunk with a block body has no rewrite',
    "Option.getOrThrowWith(a, () => { return new Error('m'); });",
  ),
  badShapeCase(
    '[OP-3434-28] OP-40 a handler with a parameter has no rewrite',
    "Option.getOrThrowWith(a, (x) => new Error('m'));",
  ),
  badShapeCase(
    '[OP-3434-29] OP-40 a handler that is a call has no rewrite',
    lines('declare function make(): () => Error;', 'Option.getOrThrowWith(a, make());'),
  ),
  noFixCase(
    '[OP-3434-30] OP-40 a throwing member used as a value has no rewrite',
    lines('declare const xs: unknown[];', 'export const r = xs.map(Option.getOrThrow);'),
    ['fallbackShape'],
  ),
  {
    name: '[OP-3434-31] OP-40 a subject that is assigned again has no rewrite',
    code: withHeader(
      lines(
        'declare function make(): Option.Option<string>;',
        'let a = make();',
        'a = make();',
        'Option.getOrThrow(a);',
      ),
    ),
    errors: [report('autoType'), report('fallbackShape')],
    output: withHeader(
      lines(
        'declare function make(): string | undefined;',
        'let a = make();',
        'a = make();',
        'Option.getOrThrow(a);',
      ),
    ),
    followUp: true,
  },
  badShapeCase(
    '[OP-3434-32] OP-40 getOrThrow under a local Error would throw the wrong class and has no rewrite',
    lines(LOCAL_ERROR, DECLARED_V),
  ),
  {
    name: '[OP-3434-33] OP-40 a call in the thunk of a rewritten call is reported and stays',
    code: withHeader(lines(PLAIN[0], 'Option.getOrThrowWith(a, () => Option.getOrThrow(a));')),
    errors: [report('autoType'), report('autoGetOrThrow'), report('fallbackShape')],
    output: withHeader(lines(PLAIN[1], 'if (a === undefined) throw Option.getOrThrow(a);')),
    followUp: true,
  },
  noFixCase(
    '[OP-3434-34] OP-40 a value of type any says nothing about its form',
    lines('declare const a: any;', DECLARED_V),
    ['fallbackRepresentation'],
  ),
  noFixCase(
    '[OP-3434-35] OP-40 an option of never says nothing about its form',
    lines('const o = Option.none();', 'const v = Option.getOrThrow(o);'),
    ['fallbackRepresentation', 'fallbackRepresentation'],
  ),
];

const throwCommentCases: InvalidCase[] = [
  badShapeCase(
    '[OP-41] a comment inside a statement call stays and the call has no rewrite',
    'Option.getOrThrow(/* keep */ a);',
  ),
  badShapeCase(
    '[OP-3434-36] OP-41 a comment after a statement call stays and the call has no rewrite',
    'Option.getOrThrow(a) /* keep */;',
  ),
  badShapeCase(
    '[OP-3434-37] OP-41 a comment inside a declared call stays and the call has no rewrite',
    'const v = Option.getOrThrow(a /* keep */);',
  ),
  badShapeCase(
    '[OP-3434-38] OP-41 a comment before the body of a thunk stays and the call has no rewrite',
    'const v = Option.getOrThrowWith(a, () => /* keep */ new Error());',
  ),
  throwCase(
    '[OP-3434-39] OP-41 a comment before the value of a declaration is kept',
    PLAIN,
    'const v /* keep */ = Option.getOrThrow(a);',
    lines(GUARD_A, 'const v /* keep */ = a;'),
  ),
  throwCase(
    '[OP-3434-40] OP-41 a comment before the value of a return is kept',
    PLAIN,
    'export function f() { return /* keep */ Option.getOrThrow(a); }',
    `export function f() { ${GUARD_A} return /* keep */ a; }`,
  ),
  throwCase(
    '[OP-3434-41] OP-41 a comment inside the body of a thunk is copied with it',
    PLAIN,
    "const v = Option.getOrThrowWith(a, () => new Error(/* keep */ 'm'));",
    lines("if (a === undefined) throw new Error(/* keep */ 'm');", 'const v = a;'),
  ),
];

const throwSyntaxCases: InvalidCase[] = [
  throwCase(
    '[OP-3434-42] OP-38 a destructuring pattern is kept before the value',
    PLAIN,
    'const { length }: string = Option.getOrThrow(a);',
    lines(GUARD_A, 'const { length }: string = a;'),
  ),
  throwCase(
    '[OP-3434-43] OP-38 parentheses around the call are kept around the value',
    PLAIN,
    'const v = (Option.getOrThrow(a));',
    lines(GUARD_A, 'const v = (a);'),
  ),
  throwCase(
    '[OP-3434-44] OP-38 a declaration with no semicolon keeps its form',
    PLAIN,
    lines('const v = Option.getOrThrow(a)', 'export { v }'),
    lines(GUARD_A, 'const v = a', 'export { v }'),
  ),
  {
    name: '[OP-3434-45] OP-38 a subject that is converted already is read as it is',
    code: withHeader(lines(PLAIN[1], DECLARED_V)),
    errors: [report('autoGetOrThrow')],
    output: withHeader(lines(PLAIN[1], GUARD_A, 'const v = a;')),
  },
  {
    name: '[OP-3434-46] OP-38 a renamed Option import is rewritten',
    code: lines(
      "import { Option as Opt } from 'effect';",
      'declare const a: Opt.Option<string>;',
      'const v = Opt.getOrThrow(a);',
    ),
    errors: [report('autoType'), report('autoGetOrThrow')],
    output: lines("import { Option as Opt } from 'effect';", PLAIN[1], GUARD_A, 'const v = a;'),
  },
  {
    name: '[OP-3434-47] OP-38 two declarations in a row get one guard each',
    code: withHeader(lines(PLAIN[0], DECLARED_V, 'const w = Option.getOrThrow(a);')),
    errors: [report('autoType'), report('autoGetOrThrow'), report('autoGetOrThrow')],
    output: withHeader(lines(PLAIN[1], GUARD_A, 'const v = a;', GUARD_A, 'const w = a;')),
  },
  throwCase(
    '[OP-3434-48] OP-38 getOrThrowWith under a local Error copies the thunk',
    PLAIN,
    lines(LOCAL_ERROR, 'const v = Option.getOrThrowWith(a, () => new Error());'),
    lines(LOCAL_ERROR, 'if (a === undefined) throw new Error();', 'const v = a;'),
  ),
];

const VOID_GUARD = "if (a === void 0) throw new Error('a is missing');";
const HIDING_HEAD = "export function read(undefined = '')";
const MAYBE = 'Option.Option<string | undefined>';
const MAYBE_UNION = unionOf('string | undefined');
const ABSENT_A = `const a: ${MAYBE} = Option.none<string | undefined>();`;
const HELD_NONE = ['autoType', 'autoConstruct', 'fallbackShape'];

const throwHiddenUndefinedCases: InvalidCase[] = [
  throwCase(
    '[OP-60] a parameter named undefined does not change what a statement guard tests',
    PLAIN,
    `${HIDING_HEAD} { Option.getOrThrow(a); }`,
    `${HIDING_HEAD} { ${VOID_GUARD} }`,
  ),
  throwCase(
    '[OP-3434-54] OP-60 a const under a parameter named undefined is guarded with void 0',
    PLAIN,
    `${HIDING_HEAD} { const v = Option.getOrThrow(a); return v; }`,
    `${HIDING_HEAD} { ${VOID_GUARD} const v = a; return v; }`,
  ),
  throwCase(
    '[OP-3434-55] OP-60 a let under a parameter named undefined is guarded with void 0',
    PLAIN,
    `${HIDING_HEAD} { let v = Option.getOrThrow(a); return v; }`,
    `${HIDING_HEAD} { ${VOID_GUARD} let v = a; return v; }`,
  ),
  throwCase(
    '[OP-3434-56] OP-60 a return under a parameter named undefined is guarded with void 0',
    PLAIN,
    `${HIDING_HEAD} { return Option.getOrThrow(a); }`,
    `${HIDING_HEAD} { ${VOID_GUARD} return a; }`,
  ),
  throwCase(
    '[OP-3434-57] OP-60 getOrThrowWith with a thunk under a parameter named undefined',
    PLAIN,
    `${HIDING_HEAD} { return Option.getOrThrowWith(a, ${THROW_M}); }`,
    `${HIDING_HEAD} { if (a === void 0) throw new Error('m'); return a; }`,
  ),
  throwCase(
    '[OP-3434-58] OP-60 getOrThrowWith with a named handler under a parameter named undefined',
    PLAIN,
    lines(ON_NONE, `${HIDING_HEAD} { return Option.getOrThrowWith(a, onNone); }`),
    lines(ON_NONE, `${HIDING_HEAD} { if (a === void 0) throw onNone(); return a; }`),
  ),
  throwCase(
    '[OP-3434-59] OP-60 a constant named undefined in an outer block hides the global name',
    PLAIN,
    "{ const undefined = ''; { const v = Option.getOrThrow(a); } }",
    `{ const undefined = ''; { ${VOID_GUARD} const v = a; } }`,
  ),
  throwCase(
    '[OP-3434-60] OP-60 the declared name itself is undefined',
    PLAIN,
    '{ const undefined = Option.getOrThrow(a); }',
    `{ ${VOID_GUARD} const undefined = a; }`,
  ),
  throwCase(
    '[OP-3434-61] [regression] OP-60 the tagged guard does not read the name undefined',
    UNION,
    `${HIDING_HEAD} { return Option.getOrThrow(u); }`,
    `${HIDING_HEAD} { ${GUARD_U} return u.value; }`,
  ),
  throwCase(
    '[OP-3434-62] [regression] OP-60 a local undefined of another scope keeps the plain guard',
    PLAIN,
    lines(`${HIDING_HEAD} { return undefined; }`, DECLARED_V),
    lines(`${HIDING_HEAD} { return undefined; }`, GUARD_A, 'const v = a;'),
  ),
];

const GENERIC_THUNK = '<T>() => new Set<T>()';
const TYPED_THUNK = '(): ((s: string) => string) => (s) => s.trim()';

const throwTypedThunkCases: InvalidCase[] = [
  throwCase(
    '[OP-61] a generic thunk is kept whole and called in the guard',
    PLAIN,
    `const v = Option.getOrThrowWith(a, ${GENERIC_THUNK});`,
    lines(`if (a === undefined) throw (${GENERIC_THUNK})();`, 'const v = a;'),
  ),
  throwCase(
    '[OP-3434-63] OP-61 a thunk with a return type is kept whole on a union option',
    UNION,
    `export function f() { return Option.getOrThrowWith(u, ${TYPED_THUNK}); }`,
    `export function f() { if (u.kind !== 'some') throw (${TYPED_THUNK})(); return u.value; }`,
  ),
  throwCase(
    '[OP-3434-64] OP-61 a statement call with a typed thunk becomes the guard alone',
    PLAIN,
    `Option.getOrThrowWith(a, ${TYPED_THUNK});`,
    `if (a === undefined) throw (${TYPED_THUNK})();`,
  ),
  throwCase(
    '[OP-3434-65] OP-61 a comment inside a typed thunk is copied with it',
    PLAIN,
    'Option.getOrThrowWith(a, (): Error => /* keep */ new Error());',
    'if (a === undefined) throw ((): Error => /* keep */ new Error())();',
  ),
  badShapeCase(
    '[OP-3434-66] [regression] OP-61 a typed thunk with a block body has no rewrite',
    'Option.getOrThrowWith(a, (): Error => { return new Error(); });',
  ),
];

const throwAbsentCases: InvalidCase[] = [
  noFixCase(
    '[OP-62] a tagged option that starts as none keeps its type, constructor and call',
    lines(ABSENT_A, DECLARED_V),
    HELD_NONE,
  ),
  noFixCase(
    '[OP-3434-67] OP-62 getOrThrowWith with a thunk on an option that starts as none',
    lines(ABSENT_A, `const v = Option.getOrThrowWith(a, ${THROW_M});`),
    HELD_NONE,
  ),
  noFixCase(
    '[OP-3434-68] OP-62 getOrThrowWith with a named handler on an option that starts as none',
    lines(ON_NONE, ABSENT_A, 'const v = Option.getOrThrowWith(a, onNone);'),
    HELD_NONE,
  ),
  noFixCase(
    '[OP-3434-69] OP-62 a plain option that starts as none is held too',
    lines('const a: Option.Option<string> = Option.none();', DECLARED_V),
    HELD_NONE,
  ),
  noFixCase(
    '[OP-3434-70] OP-62 a none with no annotation on its variable is held',
    lines('const a = Option.none<string | undefined>();', DECLARED_V),
    ['autoConstruct', 'fallbackShape'],
  ),
  noFixCase(
    '[OP-3434-71] OP-62 a variable that takes the value of a none variable is held',
    lines(
      `const b: ${MAYBE} = Option.none<string | undefined>();`,
      `const a: ${MAYBE} = b;`,
      DECLARED_V,
    ),
    ['autoType', 'autoConstruct', 'autoType', 'fallbackShape'],
  ),
  noFixCase(
    '[OP-3434-72] OP-62 a call in a branch where isNone holds keeps the whole file',
    lines(UNION[0], 'if (Option.isNone(u)) { Option.getOrThrow(u); }'),
    ['autoType', 'autoTest', 'fallbackShape'],
  ),
  noFixCase(
    '[OP-3434-73] OP-62 a none that is converted already keeps the call',
    lines(`const a: ${MAYBE_UNION} = { kind: 'none' as const };`, DECLARED_V),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-3434-74] OP-62 a satisfies around the none does not hide it',
    lines(`const a = Option.none<string | undefined>() satisfies ${MAYBE};`, DECLARED_V),
    ['autoConstruct', 'autoType', 'fallbackShape'],
  ),
  noFixCase(
    '[OP-3434-75] OP-62 another option of the same file keeps its form with the held call',
    lines(ABSENT_A, DECLARED_V, NULLABLE[0], 'const w = Option.getOrThrow(n);'),
    [...HELD_NONE, 'autoType', 'autoGetOrThrow'],
  ),
  {
    name: '[OP-3434-76] [regression] OP-62 an option that starts as some is rewritten',
    code: withHeader(lines(`const a: ${MAYBE} = Option.some('x');`, DECLARED_V)),
    errors: [report('autoType'), report('autoConstruct'), report('autoGetOrThrow')],
    output: withHeader(
      lines(
        `const a: ${MAYBE_UNION} = { kind: 'some' as const, value: 'x' };`,
        "if (a.kind !== 'some') throw new Error('a is missing');",
        'const v = a.value;',
      ),
    ),
  },
  {
    name: '[OP-3434-77] [regression] OP-62 a parameter with a none default is rewritten',
    code: withHeader(
      `export function f(a: ${MAYBE} = Option.none()) { return Option.getOrThrow(a); }`,
    ),
    errors: [report('autoType'), report('autoConstruct'), report('autoGetOrThrow')],
    output: withHeader(
      `export function f(a: ${MAYBE_UNION} = { kind: 'none' as const }) { if (a.kind !== 'some') throw new Error('a is missing'); return a.value; }`,
    ),
  },
  {
    name: '[OP-3434-78] [regression] OP-62 a copy of a variable that is assigned again is rewritten',
    code: withHeader(
      lines(
        'let b: Option.Option<string> = Option.none();',
        "if (1 > 0) b = Option.some('x');",
        'const a = b;',
        DECLARED_V,
      ),
    ),
    errors: [
      report('autoType'),
      report('autoConstruct'),
      report('autoConstruct'),
      report('autoGetOrThrow'),
    ],
    output: withHeader(
      lines(
        'let b: string | undefined = undefined;',
        "if (1 > 0) b = 'x';",
        'const a = b;',
        GUARD_A,
        'const v = a;',
      ),
    ),
  },
];

const typedValid: ValidCase[] = [
  {
    name: '[OP-31] [regression] a local Option object with the new member names is left alone',
    code: lines(
      'const Option = { getOrNull: (value: string | undefined): string | null => value ?? null };',
      'export const x = Option.getOrNull(undefined);',
    ),
  },
  {
    name: '[OP-44] [regression] a local Option object with the throwing names is left alone',
    code: lines(
      'const Option = { getOrThrow: (value: string): string => value };',
      "const v = Option.getOrThrow('x');",
    ),
  },
  {
    name: '[OP-3434-49] [regression] OP-44 getOrThrow of the Result module is not a member of this rule',
    code: lines(
      "import { Result } from 'effect';",
      'declare const r: unknown;',
      'const v = Result.getOrThrow(r);',
    ),
  },
];

const typedInvalid: InvalidCase[] = [
  ...bridgePlainCases,
  ...bridgeTaggedCases,
  ...bridgePositionCases,
  ...bridgeDeferredCases,
  ...extractPlainCases,
  ...extractTaggedCases,
  ...parentExtractCases,
  ...bridgeShapeCases,
  ...extractShapeCases,
  ...bridgeCommentCases,
  ...extractCommentCases,
  ...throwValueCases,
  ...throwStatementCases,
  ...throwShapeCases,
  ...throwCommentCases,
  ...throwSyntaxCases,
  ...throwHiddenUndefinedCases,
  ...throwTypedThunkCases,
  ...throwAbsentCases,
  ...typeCases,
  ...constructCases,
  ...testCases,
  ...matchCases,
  ...shapeCases,
  ...argumentCases,
  ...getOrElseCases,
  ...memberCases,
  ...truthinessCases,
  ...parentCases,
  ...typeMeaningCases,
  ...sequenceCases,
];

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  { valid: typedValid, invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);

const KEYWORDS: readonly string[] = ['string', 'number', 'boolean', 'bigint', 'symbol', 'object'];

const keywordCases: InvalidCase[] = KEYWORDS.map((keyword) =>
  typeCase(
    `[OP-17] without types a ${keyword} type argument becomes ${keyword} | undefined`,
    `declare const a: Option.Option<${keyword}>;`,
    `declare const a: ${keyword} | undefined;`,
  ),
);

const needsTypesCases: InvalidCase[] = [
  noFixCase(
    '[OP-17] without types an array type argument needs types',
    'declare const a: Option.Option<string[]>;',
    ['needsTypes'],
  ),
  noFixCase(
    '[OP-17] without types a union type argument needs types',
    'declare const a: Option.Option<string | null>;',
    ['needsTypes'],
  ),
  noFixCase(
    '[OP-17] without types a named type argument needs types',
    'declare const a: Option.Option<Name>;',
    ['needsTypes'],
  ),
  noFixCase(
    '[OP-17] without types isSome needs types',
    lines('declare const a: unknown;', 'export const r = Option.isSome(a);'),
    ['needsTypes'],
  ),
  noFixCase('[OP-17] without types some needs types', 'export const r = Option.some(1);', [
    'needsTypes',
  ]),
  {
    name: '[OP-17] without types a namespace import type reference needs types',
    code: `${NAMESPACE_HEADER}declare const a: O.Option<string[]>;`,
    errors: [report('needsTypes')],
    output: null,
  },
  {
    name: '[OP-17] without types a namespace import member call needs types',
    code: `${NAMESPACE_HEADER}${lines('declare const a: unknown;', 'export const r = O.getOrElse(a, () => 0);')}`,
    errors: [report('needsTypes')],
    output: null,
  },
  noFixCase(
    '[OP-42] without types getOrThrow needs types',
    lines('declare const a: unknown;', 'const v = Option.getOrThrow(a);'),
    ['needsTypes'],
  ),
  noFixCase(
    '[OP-3434-50] OP-42 without types getOrThrowWith needs types',
    lines('declare const a: unknown;', 'const v = Option.getOrThrowWith(a, () => 0);'),
    ['needsTypes'],
  ),
  noFixCase(
    '[OP-3434-51] OP-40 without types a bad position is reported as a shape and not as needing types',
    lines('declare const a: unknown;', 'export const r = Option.getOrThrow(a);'),
    ['fallbackShape'],
  ),
  noFixCase(
    '[OP-32] without types getOrNull needs types',
    lines('declare const a: unknown;', 'export const r = Option.getOrNull(a);'),
    ['needsTypes'],
  ),
  noFixCase(
    '[OP-32] without types fromNullishOr needs types',
    lines('declare const a: unknown;', 'export const r = Option.fromNullishOr(a);'),
    ['needsTypes'],
  ),
  {
    name: '[OP-32] without types a namespace import getOrNull needs types',
    code: `${NAMESPACE_HEADER}${lines('declare const a: unknown;', 'export const r = O.getOrNull(a);')}`,
    errors: [report('needsTypes')],
    output: null,
  },
  {
    name: '[OP-32] without types a namespace import fromNullishOr needs types',
    code: `${NAMESPACE_HEADER}${lines('declare const a: unknown;', 'export const r = O.fromNullishOr(a);')}`,
    errors: [report('needsTypes')],
    output: null,
  },
];

const untypedTruthinessCases: InvalidCase[] = [
  {
    name: '[OP-25] without types an if on a declared option value blocks every fix',
    code: withHeader(lines(PLAIN[0], 'declare function run(): number;', 'if (a) run();')),
    errors: [report('autoType'), report('fallbackTruthiness')],
    output: null,
  },
  {
    name: '[OP-25] without types a negation of a parameter option value blocks every fix',
    code: withHeader('export function f(a: Option.Option<string>) { return !a; }'),
    errors: [report('autoType'), report('fallbackTruthiness')],
    output: null,
  },
  {
    name: '[OP-25] without types a conditional on a namespace option value blocks every fix',
    code: `${NAMESPACE_HEADER}${lines('declare const a: O.Option<string>;', 'export const r = a ? 1 : 2;')}`,
    errors: [report('autoType'), report('fallbackTruthiness')],
    output: null,
  },
  noFixCase(
    '[OP-25] without types an if on an option value with a named type argument needs types and blocks every fix',
    lines('declare const a: Option.Option<Name>;', 'if (a) {}'),
    ['needsTypes', 'fallbackTruthiness'],
  ),
  {
    name: '[OP-25] [regression] without types an if on isSome is no truthiness test',
    code: withHeader(lines(PLAIN[0], 'if (Option.isSome(a)) {}')),
    errors: [report('autoType'), report('needsTypes')],
    output: withHeader(lines(PLAIN[1], 'if (Option.isSome(a)) {}')),
    followUp: true,
  },
  {
    name: '[OP-25] [regression] without types an if on a plain string is no truthiness test',
    code: withHeader(lines(PLAIN[0], 'declare const s: string;', 'if (s) {}')),
    errors: [report('autoType')],
    output: withHeader(lines(PLAIN[1], 'declare const s: string;', 'if (s) {}')),
  },
];

const untypedValid: ValidCase[] = [
  {
    name: '[OP-17] a local Option object is left alone',
    code: lines(
      'const Option = { some: (value: number): number => value };',
      'export const x = Option.some(1);',
    ),
  },
  {
    name: '[OP-17] an Option from another package is left alone',
    code: lines("import { Option } from 'other-lib';", 'declare const a: Option.Option<string[]>;'),
  },
  {
    name: '[OP-17] a shadowed Option import is left alone',
    code: lines(
      "import { Option } from 'effect';",
      'export const f = (Option: { some(value: number): number }) => Option.some(1);',
    ),
  },
  {
    name: '[OP-17] the DOM Option constructor is left alone',
    code: "export const o = new Option('label', 'value');",
  },
];

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  {
    valid: untypedValid,
    invalid: [...keywordCases, ...needsTypesCases, ...untypedTruthinessCases],
  },
  { hosts: ['eslint', 'oxlint'] },
);

const importCases: InvalidCase[] = [
  {
    name: '[OP-18] an Option import that nothing reads is removed',
    code: lines("import { Option } from 'effect';", 'export const n = 1;'),
    errors: [report('autoRemoveSpecifier', { name: 'Option' })],
    output: 'export const n = 1;',
    followUp: true,
  },
  {
    name: '[OP-18] an Option import read only by a member with no row reports that member',
    code: lines("import { Option } from 'effect';", 'export const r = Option.map(a, f);'),
    errors: [report('fallbackMemberWithReplacement')],
    output: null,
  },
];

const COVERED_MEMBERS: readonly string[] = [
  'fromNullishOr',
  'fromUndefinedOr',
  'fromNullOr',
  'getOrUndefined',
  'getOrNull',
  'getOrThrow',
  'getOrThrowWith',
];

const coveredMemberCases: ValidCase[] = COVERED_MEMBERS.map((member) => ({
  name: `[OP-33] an Option import read by ${member} reports no member with no row`,
  code: lines("import { Option } from 'effect';", `export const r = Option.${member}(a);`),
}));

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid: coveredMemberCases, invalid: importCases },
  { hosts: ['eslint', 'oxlint'] },
);
