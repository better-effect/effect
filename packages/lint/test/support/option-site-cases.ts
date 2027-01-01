import type { InvalidCase } from '../harness.ts';
import { report } from './cases.ts';
import {
  LOAD,
  lines,
  withHeader,
  unionOf,
  siteCase,
  shapeCase,
  noFixCase,
  PLAIN,
  NULLABLE,
  UNION,
  FIND_PLAIN,
  FIND_NULLABLE,
  FIND_UNION,
} from './option-case-builders.ts';

export const constructCases: InvalidCase[] = [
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

export const testCases: InvalidCase[] = [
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

export const matchCases: InvalidCase[] = [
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

export const shapeCases: InvalidCase[] = [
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

export const argumentCases: InvalidCase[] = [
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

export const FALLBACK_DECLARATIONS = lines(
  'declare const x: string;',
  'declare const y: string;',
  'declare const z: string;',
  'declare function fallback(): string;',
);

export const getOrElseCases: InvalidCase[] = [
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

export const memberCases: InvalidCase[] = [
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
