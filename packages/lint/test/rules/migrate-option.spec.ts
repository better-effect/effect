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

const typedInvalid: InvalidCase[] = [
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
  { valid: [], invalid: typedInvalid },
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

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid: [], invalid: importCases },
  { hosts: ['eslint', 'oxlint'] },
);
