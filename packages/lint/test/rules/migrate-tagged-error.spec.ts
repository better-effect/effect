import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-tagged-error] already migrated',
    code: "class X extends NamedError('X') {}",
  },
  {
    name: '[migrate-tagged-error] a class that extends something unrelated named NamedError',
    code: lines(
      'const Base = { NamedError: (t: string) => class {} };',
      "class X extends Base.NamedError('X') {}",
    ),
  },
  {
    name: '[migrate-tagged-error] a read on a value of unknown provenance is left alone',
    code: lines(
      'interface Plain { _tag: string }',
      'class Box {',
      "  readonly _tag = 'Box';",
      "  same() { return this._tag === 'Box'; }",
      '}',
      "export const a = (x: unknown) => x._tag === 'A';",
      "export const b = (x: Plain) => x._tag === 'A';",
      "export const c = (x: Box) => x._tag === 'Box';",
    ),
  },
  {
    name: '[migrate-tagged-error] a read that is not a comparison or a switch is left alone (exceptional)',
    code: lines(
      "class Gone extends NamedError('Gone') {",
      "  static kind() { return this._tag === 'Gone'; }",
      '}',
      'export const a = (e: Gone) => e._tag;',
    ),
  },
  {
    name: '[migrate-tagged-error] a guard that does not narrow, a nested function and a non-failure annotation are not proofs (exceptional)',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      'export function f(e: unknown, g: unknown, h: Other) {',
      "  if (e instanceof Other) return e._tag === 'Gone';",
      "  if (g instanceof Gone) return [1].map(() => g._tag === 'Gone');",
      "  return h._tag === 'Gone';",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] JSON.stringify of a value of unknown provenance is not noted',
    code: 'export const a = (x: unknown) => JSON.stringify(x);',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-tagged-error] the fields type argument is kept',
    code: "class NotFound extends Data.TaggedError('NotFound')<{ readonly id: string }> {}",
    errors: [report('autoTaggedError')],
    output: "class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}",
  },
  {
    name: '[migrate-tagged-error] no type argument',
    code: "class Unseeded extends Data.TaggedError('Unseeded') {}",
    errors: [report('autoTaggedError')],
    output: "class Unseeded extends NamedError('Unseeded') {}",
  },
  {
    name: '[migrate-tagged-error] class body members are untouched',
    code: "class E extends Data.TaggedError('E')<{ n: number }> { get twice() { return this.n * 2 } }",
    errors: [report('autoTaggedError')],
    output: "class E extends NamedError('E')<{ n: number }> { get twice() { return this.n * 2 } }",
  },
  {
    name: '[migrate-tagged-error] a tag that differs from the class name is kept',
    code: "class A extends Data.TaggedError('B') {}",
    errors: [report('autoTaggedError')],
    output: "class A extends NamedError('B') {}",
  },
  {
    name: '[migrate-tagged-error] a namespace import of effect/Data',
    code: lines("import * as Data from 'effect/Data';", "class X extends Data.TaggedError('X') {}"),
    errors: [report('autoTaggedError')],
    output: lines("import * as Data from 'effect/Data';", "class X extends NamedError('X') {}"),
  },
  {
    name: '[migrate-tagged-error] an aliased Data namespace is recognised',
    code: "import { Data as D } from 'effect';\nclass X extends D.TaggedError('X')<{ cause: unknown }> {}",
    errors: [report('autoTaggedError')],
    output:
      "import { Data as D } from 'effect';\nclass X extends NamedError('X')<{ cause: unknown }> {}",
  },
  {
    name: '[migrate-tagged-error] a computed tag expression is copied verbatim',
    code: 'class X extends Data.TaggedError(TAG) {}',
    errors: [report('autoTaggedError')],
    output: 'class X extends NamedError(TAG) {}',
  },
  {
    name: '[migrate-tagged-error] legacy and current AST names for type arguments give the same fix',
    code: "class X extends Data.TaggedError('X')<{ n: number }> {}",
    errors: [report('autoTaggedError')],
    output: "class X extends NamedError('X')<{ n: number }> {}",
  },
  {
    name: '[migrate-tagged-error] a class expression assigned to a const',
    code: "export const Gone = class extends Data.TaggedError('Gone') {};",
    errors: [report('autoTaggedError')],
    output: "export const Gone = class extends NamedError('Gone') {};",
  },
  {
    name: '[migrate-tagged-error] an exported default class',
    code: "export default class extends Data.TaggedError('Z') {}",
    errors: [report('autoTaggedError')],
    output: "export default class extends NamedError('Z') {}",
  },
  {
    name: '[migrate-tagged-error] Data.Error gains the class name as tag',
    code: 'class Oops extends Data.Error<{ m: string }> {}',
    errors: [report('autoDataError')],
    output: "class Oops extends NamedError('Oops')<{ m: string }> {}",
  },
  {
    name: '[migrate-tagged-error] Data.Error without a type argument',
    code: 'class Plain extends Data.Error {}',
    errors: [report('autoDataError')],
    output: "class Plain extends NamedError('Plain') {}",
  },
  {
    name: '[migrate-tagged-error] Data.Error on a class expression assigned to a const uses the const name',
    code: lines(
      'const E = class extends Data.Error {};',
      'export const Gone = class extends Data.Error<{ id: string }> {};',
    ),
    errors: [report('autoDataError'), report('autoDataError')],
    output: lines(
      "const E = class extends NamedError('E') {};",
      "export const Gone = class extends NamedError('Gone')<{ id: string }> {};",
    ),
  },
  {
    name: '[migrate-tagged-error] Data.TaggedClass becomes a plain class with kind and fields',
    code: "class Circle extends Data.TaggedClass('Circle')<{ r: number; label?: string }> {}",
    errors: [report('autoTaggedClass')],
    output: lines(
      'class Circle {',
      "  readonly kind = 'Circle';",
      '  readonly r: number;',
      '  readonly label?: string;',
      '  constructor(fields: { r: number; label?: string }) {',
      '    this.r = fields.r;',
      '    this.label = fields.label;',
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] Data.TaggedClass without fields and with body members',
    code: lines(
      "class Bare extends Data.TaggedClass('Bare') {}",
      "class Box extends Data.TaggedClass('Box')<{ n: number }> { get twice() { return this.n * 2; } }",
    ),
    errors: [report('autoTaggedClass'), report('autoTaggedClass')],
    output: lines(
      'class Bare {',
      "  readonly kind = 'Bare';",
      '}',
      'class Box {',
      "  readonly kind = 'Box';",
      '  readonly n: number;',
      '  constructor(fields: { n: number }) {',
      '    this.n = fields.n;',
      '  }',
      '  get twice() { return this.n * 2; }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] Data.Class becomes a plain class and notes the lost structural equality',
    code: 'class Point extends Data.Class<{ x: number }> {}',
    errors: [report('autoDataClass'), report('noteEquality')],
    output: lines(
      'class Point {',
      '  readonly x: number;',
      '  constructor(fields: { x: number }) {',
      '    this.x = fields.x;',
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] an exported class keeps its export keyword',
    code: "export class Tick extends Data.TaggedClass('Tick')<{ at: number }> {}",
    errors: [report('autoTaggedClass')],
    output: lines(
      'export class Tick {',
      "  readonly kind = 'Tick';",
      '  readonly at: number;',
      '  constructor(fields: { at: number }) {',
      '    this.at = fields.at;',
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] Data.Error on a truly anonymous class expression',
    code: 'register(class extends Data.Error {});',
    errors: [report('fallbackAnonymous')],
    output: null,
  },
  {
    name: '[migrate-tagged-error] data class fields that are not an object type literal',
    code: lines(
      "class A extends Data.TaggedClass('A')<Fields> {}",
      'class B extends Data.Class<One & Two> {}',
    ),
    errors: [report('fallbackDataFields'), report('fallbackDataFields')],
    output: null,
  },
  {
    name: '[migrate-tagged-error] Schema.TaggedError is reported with a guide link',
    code: "class P extends Schema.TaggedError<P>()('P', {}) {}",
    errors: [report('fallbackSchemaError')],
    output: null,
  },
  {
    name: '[migrate-tagged-error] a comparison on a parameter typed with a same-file failure class',
    code: lines(
      "class NotFound extends Data.TaggedError('NotFound')<{ id: string }> {}",
      'function isMissing(e: NotFound): boolean {',
      "  return e._tag === 'NotFound';",
      '}',
    ),
    errors: [report('autoTaggedError'), report('autoErrorTagRead')],
    output: lines(
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'function isMissing(e: NotFound): boolean {',
      "  return e.name === 'NotFound';",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] a switch on the tag of an instanceof-narrowed value, in the branch only',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      'export function code(e: unknown): number {',
      '  if (e instanceof Gone) {',
      '    switch (e._tag) {',
      "      case 'Gone':",
      '        return 1;',
      '    }',
      '  }',
      "  return e._tag === 'Gone' ? 2 : 0;",
      '}',
    ),
    errors: [report('autoErrorTagRead')],
    output: lines(
      "class Gone extends NamedError('Gone') {}",
      'export function code(e: unknown): number {',
      '  if (e instanceof Gone) {',
      '    switch (e.name) {',
      "      case 'Gone':",
      '        return 1;',
      '    }',
      '  }',
      "  return e._tag === 'Gone' ? 2 : 0;",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] an instanceof guard joined with && and a conditional expression',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: unknown) => e instanceof Gone && e._tag === 'Gone';",
      "export const b = (e: unknown) => (e instanceof Gone ? e._tag !== 'Gone' : false);",
    ),
    errors: [report('autoErrorTagRead'), report('autoErrorTagRead')],
    output: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: unknown) => e instanceof Gone && e.name === 'Gone';",
      "export const b = (e: unknown) => (e instanceof Gone ? e.name !== 'Gone' : false);",
    ),
  },
  {
    name: '[migrate-tagged-error] `this` in an instance member of a failure class',
    code: lines(
      'class Gone extends Data.Error {',
      '  get isGone() {',
      "    return this._tag === 'Gone';",
      '  }',
      '}',
    ),
    errors: [report('autoDataError'), report('autoErrorTagRead')],
    output: lines(
      "class Gone extends NamedError('Gone') {",
      '  get isGone() {',
      "    return this.name === 'Gone';",
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] the optional and bracket forms keep their shape',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: Gone) => e?._tag === 'Gone';",
      "export const b = (e: Gone) => e['_tag'] === 'Gone';",
    ),
    errors: [report('autoErrorTagRead'), report('autoErrorTagRead')],
    output: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: Gone) => e?.name === 'Gone';",
      "export const b = (e: Gone) => e.name === 'Gone';",
    ),
  },
  {
    name: '[migrate-tagged-error] a handler of core recover and a failed outcome',
    code: lines(
      "import { recover } from '@better-effect/core';",
      'export const safe = recover(load, {',
      "  NotFound: (e) => (e._tag === 'NotFound' ? 'missing' : 'other'),",
      '});',
      'export function code(r: Outcome<string, Fail>): boolean {',
      "  return r.kind === 'failure' && r.error._tag === 'Gone';",
      '}',
    ),
    errors: [report('autoErrorTagRead'), report('autoErrorTagRead')],
    output: lines(
      "import { recover } from '@better-effect/core';",
      'export const safe = recover(load, {',
      "  NotFound: (e) => (e.name === 'NotFound' ? 'missing' : 'other'),",
      '});',
      'export function code(r: Outcome<string, Fail>): boolean {',
      "  return r.kind === 'failure' && r.error.name === 'Gone';",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] a data class keeps its read: data uses kind, failures use name',
    code: lines(
      "class Circle extends Data.TaggedClass('Circle')<{ r: number }> {}",
      'function isCircle(c: Circle): boolean {',
      "  return c._tag === 'Circle';",
      '}',
    ),
    errors: [report('autoTaggedClass')],
    output: lines(
      'class Circle {',
      "  readonly kind = 'Circle';",
      '  readonly r: number;',
      '  constructor(fields: { r: number }) {',
      '    this.r = fields.r;',
      '  }',
      '}',
      'function isCircle(c: Circle): boolean {',
      "  return c._tag === 'Circle';",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] JSON.stringify of a proven failure is a note only',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      'export function wire(r: Outcome<string, Fail>, e: unknown): string[] {',
      "  const a = r.kind === 'failure' ? JSON.stringify(r.error) : '';",
      "  const b = e instanceof Gone ? JSON.stringify(e) : '';",
      '  return [a, b];',
      '}',
    ),
    errors: [report('noteErrorWire'), report('noteErrorWire')],
    output: null,
  },
];

runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
