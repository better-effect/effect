/*
# Feature: migrate-tagged-error reads the failure tag through a union alias (T-1596)

A failure is told apart by `name` (DL-58). The rule rewrites `e._tag` to `e.name` only when the file proves `e` is a failure; a parameter annotated with one failure class of the file counts. A parameter annotated with `type AppError = A | B | C`, where every member is a failure class declared in the same file, is just as certain, so it counts too: also an inline union `A | B`, and an alias whose members are such aliases or classes. The next rule in the chain, `no-nonexhaustive-tag-switch`, then adds `default: return e satisfies never;` to the `switch (e.name)`.

Scenario: a switch on `_tag` of a parameter typed with a union alias of failure classes
  Given `class A extends Data.TaggedError('A')<{ message: string }> {}`, the same for `B`, `export type AppError = A | B;` and `(error: AppError) => { switch (error._tag) { case 'A': ...; case 'B': ... } }`
  When the rule runs with --fix
  Then the classes get the `NamedError` heritage and the switch reads `switch (error.name)`; nothing else changes

Scenario: a comparison on a parameter typed with an inline union
  Given `(e: A | B) => e._tag === 'A'`
  Then it becomes `e.name === 'A'`

Scenario: an alias of aliases and a comparison in an `if`
  Given `type Wide = AppError | C;` and `(e: Wide) => { if (e._tag === 'C') return 1; return 0; }`
  Then the read becomes `e.name`

Scenario: an alias with one member that is not a failure class of the file is left alone (exceptional)
  Given `type Mixed = A | { _tag: 'Plain' }` or `type Mixed = A | string` and a switch on `_tag` of a `Mixed` parameter
  Then only the classes change, the `_tag` read stays

Scenario: an alias the file cannot see through is left alone (exceptional)
  Given an alias imported from another module, or a generic alias `type Box<T> = A | T` used as `Box<B>`
  Then the `_tag` read stays

Scenario: a union of plain data classes is not a failure union (invalid)
  Given plain data classes `class Circle { readonly _tag = 'Circle'; }`, the same for `Square`, `type Shape = Circle | Square` and `(s: Shape) => s._tag === 'Circle'`
  Then there is no report: members that are not failure classes never prove a failure

Scenario: the output is stable (idempotent)
  Given the output of the first scenario (classes already `NamedError`)
  Then the rule reports nothing on it

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const TWO_CLASSES = lines(
  "class A extends NamedError('A')<{ readonly message: string }> {}",
  "class B extends NamedError('B')<{ readonly message: string }> {}",
);

const valid: ValidCase[] = [
  {
    name: '[migrate-tagged-error][T-1596] the migrated alias switch is stable (idempotent)',
    code: lines(
      TWO_CLASSES,
      'export type AppError = A | B;',
      'export const status = (error: AppError): number => {',
      '  switch (error.name) {',
      "    case 'A':",
      '      return 400;',
      "    case 'B':",
      '      return 500;',
      '  }',
      '};',
    ),
  },
  {
    name: '[migrate-tagged-error][T-1596] an alias with a member that is not a failure class is left alone',
    code: lines(
      TWO_CLASSES,
      "type Mixed = A | { readonly _tag: 'Plain' };",
      'type Loose = A | string;',
      "export const a = (e: Mixed) => e._tag === 'A';",
      "export const b = (e: Loose) => (typeof e === 'string' ? 0 : e._tag === 'A');",
    ),
  },
  {
    name: '[migrate-tagged-error][T-1596] an imported alias and a generic alias are left alone',
    code: lines(
      "import type { Remote } from './remote';",
      TWO_CLASSES,
      'type Box<T> = A | T;',
      "export const a = (e: Remote) => e._tag === 'A';",
      "export const b = (e: Box<B>) => e._tag === 'A';",
    ),
  },
  {
    name: '[migrate-tagged-error][T-1596] a union of plain data classes is not a failure union',
    code: lines(
      "class Circle { readonly _tag = 'Circle'; }",
      "class Square { readonly _tag = 'Square'; }",
      'type Shape = Circle | Square;',
      "export const a = (s: Shape) => s._tag === 'Circle';",
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-tagged-error][T-1596] a switch on _tag of a parameter typed with a union alias of failure classes',
    code: lines(
      "class A extends Data.TaggedError('A')<{ readonly message: string }> {}",
      "class B extends Data.TaggedError('B')<{ readonly message: string }> {}",
      'export type AppError = A | B;',
      'export const status = (error: AppError): number => {',
      '  switch (error._tag) {',
      "    case 'A':",
      '      return 400;',
      "    case 'B':",
      '      return 500;',
      '  }',
      '};',
    ),
    errors: [report('autoTaggedError'), report('autoTaggedError'), report('autoErrorTagRead')],
    output: lines(
      "class A extends NamedError('A')<{ readonly message: string }> {}",
      "class B extends NamedError('B')<{ readonly message: string }> {}",
      'export type AppError = A | B;',
      'export const status = (error: AppError): number => {',
      '  switch (error.name) {',
      "    case 'A':",
      '      return 400;',
      "    case 'B':",
      '      return 500;',
      '  }',
      '};',
    ),
  },
  {
    name: '[migrate-tagged-error][T-1596] a comparison on a parameter typed with an inline union',
    code: lines(TWO_CLASSES, "export const a = (e: A | B) => e._tag === 'A';"),
    errors: [report('autoErrorTagRead')],
    output: lines(TWO_CLASSES, "export const a = (e: A | B) => e.name === 'A';"),
  },
  {
    name: '[migrate-tagged-error][T-1596] an alias declared after its use is still read',
    code: lines(
      TWO_CLASSES,
      "export const a = (e: AppError) => e._tag === 'A';",
      'type AppError = A | B;',
    ),
    errors: [report('autoErrorTagRead')],
    output: lines(
      TWO_CLASSES,
      "export const a = (e: AppError) => e.name === 'A';",
      'type AppError = A | B;',
    ),
  },
  {
    name: '[migrate-tagged-error][T-1596] an alias of aliases and a comparison in an if',
    code: lines(
      TWO_CLASSES,
      "class C extends NamedError('C') {}",
      'type AppError = A | B;',
      'type Wide = AppError | C;',
      'export function code(e: Wide): number {',
      "  if (e._tag === 'C') return 1;",
      '  return 0;',
      '}',
    ),
    errors: [report('autoErrorTagRead')],
    output: lines(
      TWO_CLASSES,
      "class C extends NamedError('C') {}",
      'type AppError = A | B;',
      'type Wide = AppError | C;',
      'export function code(e: Wide): number {',
      "  if (e.name === 'C') return 1;",
      '  return 0;',
      '}',
    ),
  },
];

runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
