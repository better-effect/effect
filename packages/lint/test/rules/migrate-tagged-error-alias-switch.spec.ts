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
