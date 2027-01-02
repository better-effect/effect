import type { InvalidCase } from '../harness.ts';
import { report } from './cases.ts';
import {
  lines,
  withHeader,
  unionOf,
  typeCase,
  shapeCase,
  noFixCase,
} from './option-case-builders.ts';
import type { Declaration } from './option-case-builders.ts';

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

export const bridgePlainCases: InvalidCase[] = [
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

export const bridgeTaggedCases: InvalidCase[] = [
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

export const bridgeShapeCases: InvalidCase[] = [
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

export const bridgeCommentCases: InvalidCase[] = [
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

const UNION_RESULT = unionOf('string | undefined');
const TAGGED_NULLISH = `s == null ? ${TAGGED_NONE} : ${taggedSome('s')}`;
const TAKES_UNION: Declaration = [
  `declare function g(o: ${UNION_ANNOTATION}): void;`,
  `declare function g(o: ${UNION_RESULT}): void;`,
];

export const bridgePositionCases: InvalidCase[] = [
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

export const bridgeDeferredCases: InvalidCase[] = [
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
