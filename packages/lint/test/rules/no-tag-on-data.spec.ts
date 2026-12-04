import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { messagesOf } from '../../src/catalogue.ts';
import { noTagOnDataRule } from '../../src/rules/no-tag-on-data.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a union discriminated by `kind` is valid',
    code: lines(
      "type Shape = { readonly kind: 'Circle'; readonly r: number } | { readonly kind: 'Square'; readonly s: number };",
      'export function area(shape: Shape): number {',
      "  return shape.kind === 'Circle' ? shape.r * shape.r * 3 : shape.s * shape.s;",
      '}',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @D-29
  {
    name: '[no-tag-on-data] typed: a union of `NamedError` failure classes and a union of `Error` subclasses with a tag are valid',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export type Missing = NotFound | Gone;',
      'class Offline extends Error {',
      "  readonly _tag = 'Offline' as const;",
      '}',
      'class Slow extends Error {',
      "  readonly _tag = 'Slow' as const;",
      '}',
      'export type Network = Offline | Slow;',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a single tagged object, an interface and an interface extending `Error` are valid',
    code: lines(
      "export type Circle = { readonly _tag: 'Circle'; readonly r: number };",
      'export interface Square {',
      "  readonly _tag: 'Square';",
      '  readonly s: number;',
      '}',
      'export interface Broken extends Error {',
      "  readonly _tag: 'Broken';",
      '}',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a mixed union with one failure class is not reported',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export type Lookup = NotFound | { readonly _tag: 'Pending'; readonly since: number };",
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a union where a member has no tag or a non-literal tag is not judged',
    code: lines(
      "export type Partial = { readonly _tag: 'A'; readonly a: number } | { readonly b: number };",
      "export type Loose = { readonly _tag: string; readonly a: number } | { readonly _tag: 'B'; readonly b: number };",
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] typed: a union of plain data objects discriminated by a `name` literal is valid',
    code: lines(
      "export type Plugin = { readonly name: 'alpha'; readonly version: number } | { readonly name: 'beta'; readonly build: string };",
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] typed: a union of H7 failure classes discriminated by `name` is valid',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Denied extends NamedError('Denied')<{ who: string }> {}",
      'export type Failure = NotFound | Denied;',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] exceptional, typed: a union of data objects with a `name` literal and a non-literal `_tag` is valid',
    code: lines(
      "export type Entry = { readonly _tag: string; readonly name: 'a' } | { readonly _tag: string; readonly name: 'b' };",
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @S-core-21 @D-29
  {
    name: '[no-tag-on-data] typed: a union of two data objects discriminated by `_tag` is reported on the alias name',
    code: lines(
      "type Shape = { readonly _tag: 'Circle'; readonly r: number } | { readonly _tag: 'Square'; readonly s: number };",
      'export function area(shape: Shape): number {',
      "  return shape._tag === 'Circle' ? shape.r * shape.r * 3 : shape.s * shape.s;",
      '}',
    ),
    errors: [reportAt('tagOnData', 1, 6)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: members declared as interfaces elsewhere are resolved, only the union alias is reported',
    code: lines(
      'interface Row {',
      "  readonly _tag: 'Row';",
      '  readonly cells: number;',
      '}',
      "type Column = { readonly _tag: 'Column'; readonly rows: number };",
      'export type Layout = Row | Column;',
    ),
    errors: [reportAt('tagOnData', 6, 13)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a generic alias that is a tagged data union is reported',
    code: lines(
      "type Maybe<T> = { readonly _tag: 'Some'; readonly value: T } | { readonly _tag: 'None' };",
      'export function show(m: Maybe<number>): string {',
      "  return m._tag === 'Some' ? String(m.value) : 'none';",
      '}',
    ),
    errors: [reportAt('tagOnData', 1, 6)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] same diagnostics in every host with type information',
    code: lines(
      "export type Event = { readonly _tag: 'Opened'; readonly at: number } | { readonly _tag: 'Closed'; readonly at: number };",
    ),
    errors: [reportAt('tagOnData', 1, 13)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] typed: a data union that carries both a `name` literal and a legacy `_tag` literal is still reported',
    code: lines(
      "export type Node = { readonly _tag: 'Leaf'; readonly name: 'leaf' } | { readonly _tag: 'Branch'; readonly name: 'branch' };",
    ),
    errors: [reportAt('tagOnData', 1, 13)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] exceptional, typed: a `_tag` key written as a computed key is judged by its resolved type',
    code: lines(
      "const key = '_tag';",
      "export type Token = { readonly [key]: 'Word'; readonly text: string } | { readonly [key]: 'Space' };",
    ),
    errors: [reportAt('tagOnData', 2, 13)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] exceptional, typed: members built by intersection with a shared base are judged by the resulting shape',
    code: lines(
      'type Base = { readonly at: number };',
      "export type Message = (Base & { readonly _tag: 'Ping' }) | (Base & { readonly _tag: 'Pong' });",
    ),
    errors: [reportAt('tagOnData', 2, 13)],
    output: null,
  },
];

// Typed table: ESLint only, against the typed fixture project (type information through projectService).
runRuleCases(
  'no-tag-on-data',
  noTagOnDataRule,
  { valid, invalid },
  { hosts: ['eslint'], typed: true },
);

// Untyped table, both hosts: no program, so the rule reports nothing and does not crash (S-lint-04).
const untypedValid: ValidCase[] = [
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @S-lint-04
  {
    name: '[no-tag-on-data] exceptional, without a program the rule reports nothing in both hosts and does not crash',
    code: lines(
      "type Figure = { readonly _tag: 'Circle'; readonly r: number } | { readonly _tag: 'Square'; readonly s: number };",
      'export function area(figure: Figure): number {',
      "  return figure._tag === 'Circle' ? figure.r * figure.r * 3 : figure.s * figure.s;",
      '}',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] same diagnostics in every host with type information: untyped hosts report nothing',
    code: lines(
      "export type Event = { readonly _tag: 'Opened'; readonly at: number } | { readonly _tag: 'Closed'; readonly at: number };",
    ),
  },
];

runRuleCases(
  'no-tag-on-data (untyped)',
  noTagOnDataRule,
  { valid: untypedValid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-tag-on-data options', () => {
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  it('[no-tag-on-data] the rule takes no options: the empty list is accepted', () => {
    expect(acceptsOptions('no-tag-on-data', noTagOnDataRule, [])).toBe(true);
  });
  it('[no-tag-on-data] the rule takes no options: any option object is rejected', () => {
    expect(acceptsOptions('no-tag-on-data', noTagOnDataRule, [{ keys: ['_tag'] }])).toBe(false);
    expect(acceptsOptions('no-tag-on-data', noTagOnDataRule, [{}])).toBe(false);
  });

  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  it('[no-tag-on-data] the message names `kind` for data and `name` for failures', () => {
    const text = messagesOf('no-tag-on-data')['tagOnData'];
    expect(text).toContain('`_tag` union is used for plain data');
    expect(text).toContain('`name`, not `_tag`');
    expect(text).toContain('use a `kind` field for data unions');
  });
});
