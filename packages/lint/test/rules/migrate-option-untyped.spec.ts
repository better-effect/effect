import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';
import {
  NAMESPACE_HEADER,
  withHeader,
  lines,
  noFixCase,
  typeCase,
  PLAIN,
} from '../support/option-case-builders.ts';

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
