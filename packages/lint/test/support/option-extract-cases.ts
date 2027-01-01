import type { InvalidCase } from '../harness.ts';
import { report } from './cases.ts';
import {
  lines,
  withHeader,
  unionOf,
  typeCase,
  siteCase,
  shapeCase,
  noFixCase,
  PLAIN,
  NULLABLE,
  UNION,
  FIND_PLAIN,
  FIND_UNION,
} from './option-case-builders.ts';

export const extractPlainCases: InvalidCase[] = [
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

export const extractTaggedCases: InvalidCase[] = [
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

export const parentExtractCases: InvalidCase[] = [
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

export const extractShapeCases: InvalidCase[] = [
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

export const extractCommentCases: InvalidCase[] = [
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
