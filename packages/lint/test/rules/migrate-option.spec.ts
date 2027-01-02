import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';
import {
  withHeader,
  lines,
  unionOf,
  typeCase,
  siteCase,
  LOAD,
  PLAIN,
  UNION,
} from '../support/option-case-builders.ts';
import {
  bridgePlainCases,
  bridgeTaggedCases,
  bridgePositionCases,
  bridgeDeferredCases,
  bridgeShapeCases,
  bridgeCommentCases,
} from '../support/option-bridge-cases.ts';
import {
  extractPlainCases,
  extractTaggedCases,
  parentExtractCases,
  extractShapeCases,
  extractCommentCases,
} from '../support/option-extract-cases.ts';
import {
  constructCases,
  testCases,
  matchCases,
  shapeCases,
  argumentCases,
  getOrElseCases,
  memberCases,
} from '../support/option-site-cases.ts';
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

const typedValid: ValidCase[] = [
  {
    name: '[OP-31] [regression] a local Option object with the new member names is left alone',
    code: lines(
      'const Option = { getOrNull: (value: string | undefined): string | null => value ?? null };',
      'export const x = Option.getOrNull(undefined);',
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
