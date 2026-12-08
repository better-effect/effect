import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { messagesOf } from '../../src/catalogue.ts';
import { RENAMED_API } from '../../src/kit/renamed-api.ts';
import { noRenamedApiRule } from '../../src/rules/no-renamed-api.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const CORE = '@better-effect/core';
const value = (at: readonly [number, number]): InvalidCase['errors'][number] =>
  reportAt('renamedApi', at[0], at[1], { from: 'Tagged', to: 'NamedError' });
const typeError = (at: readonly [number, number]): InvalidCase['errors'][number] =>
  reportAt('renamedApi', at[0], at[1], {
    from: 'TaggedError',
    to: 'NamedError',
  });
const typeCtor = (at: readonly [number, number]): InvalidCase['errors'][number] =>
  reportAt('renamedApi', at[0], at[1], {
    from: 'TaggedConstructor',
    to: 'NamedErrorConstructor',
  });

const valid: ValidCase[] = [
  {
    name: '[DL-123] valid, code that already uses the new names',
    code: lines(
      `import { NamedError } from '${CORE}';`,
      `import type { NamedErrorConstructor } from '${CORE}';`,
      "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export type C = NamedErrorConstructor<'NotFound'>;",
    ),
  },
  {
    name: '[DL-123] valid, a local class called Tagged is not the core export',
    code: lines('class Tagged {}', 'export const t = new Tagged();'),
  },
  {
    name: '[DL-123] valid, the same name from another package is left alone',
    code: lines("import { Tagged } from 'some-lib';", 'export const t = Tagged;'),
  },
  {
    name: '[DL-123] valid, a table row keeps its own module (Tagged from the schedule package)',
    code: lines("import { Tagged } from '@better-effect/schedule';", 'export const t = Tagged;'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[DL-123] the value import and its reference are rewritten',
    code: lines(
      `import { Tagged } from '${CORE}';`,
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
    ),
    errors: [value([1, 10]), value([2, 24])],
    output: lines(
      `import { NamedError } from '${CORE}';`,
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
    ),
  },
  {
    name: '[DL-123] an aliased import changes only the imported name',
    code: lines(`import { Tagged as T } from '${CORE}';`, "class A extends T('A') {}"),
    errors: [value([1, 10])],
    output: lines(`import { NamedError as T } from '${CORE}';`, "class A extends T('A') {}"),
  },
  {
    name: '[DL-123] type imports are rewritten in the import and in every type reference',
    code: lines(
      `import type { TaggedError } from '${CORE}';`,
      "export type Failure = TaggedError<'A'> | TaggedError<'B'>;",
    ),
    errors: [typeError([1, 15]), typeError([2, 23]), typeError([2, 42])],
    output: lines(
      `import type { NamedError } from '${CORE}';`,
      "export type Failure = NamedError<'A'> | NamedError<'B'>;",
    ),
  },
  {
    name: '[DL-123] the constructor type gets its own new name',
    code: lines(
      `import type { TaggedConstructor } from '${CORE}';`,
      "export type C = TaggedConstructor<'A'>;",
    ),
    errors: [typeCtor([1, 15]), typeCtor([2, 17])],
    output: lines(
      `import type { NamedErrorConstructor } from '${CORE}';`,
      "export type C = NamedErrorConstructor<'A'>;",
    ),
  },
  {
    name: '[DL-123] a namespace import is rewritten at the member',
    code: lines(`import * as core from '${CORE}';`, "class A extends core.Tagged('A') {}"),
    errors: [value([2, 22])],
    output: lines(`import * as core from '${CORE}';`, "class A extends core.NamedError('A') {}"),
  },
  {
    name: '[DL-123] other names in the same import are not touched',
    code: lines(`import { Tagged, op } from '${CORE}';`, 'export const t = [Tagged, op];'),
    errors: [value([1, 10]), value([2, 19])],
    output: lines(
      `import { NamedError, op } from '${CORE}';`,
      'export const t = [NamedError, op];',
    ),
  },
  {
    name: '[DL-123] a re-export from the core package is rewritten',
    code: `export { Tagged } from '${CORE}';`,
    errors: [value([1, 10])],
    output: `export { NamedError } from '${CORE}';`,
  },
  {
    name: '[DL-123] exceptional, a shadowing parameter is not a reference to the import',
    code: lines(
      `import { Tagged } from '${CORE}';`,
      'export const f = (Tagged: number): number => Tagged + 1;',
      "export class A extends Tagged('A') {}",
    ),
    errors: [value([1, 10]), value([3, 24])],
    output: lines(
      `import { NamedError } from '${CORE}';`,
      'export const f = (Tagged: number): number => Tagged + 1;',
      "export class A extends NamedError('A') {}",
    ),
  },
  {
    name: '[DL-123] exceptional, the new name is already taken in the file',
    code: lines(
      `import { Tagged } from '${CORE}';`,
      'const NamedError = 1;',
      'export const t = [Tagged, NamedError];',
    ),
    errors: [value([1, 10]), value([3, 19])],
    output: null,
  },
];

runRuleCases(
  'no-renamed-api',
  noRenamedApiRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-renamed-api table and text', () => {
  it('[DL-123] the table holds the DL-123 rows and the DL-114 row', () => {
    expect(RENAMED_API.map((row) => [row.from, row.to, row.kind])).toStrictEqual([
      ['Tagged', 'NamedError', 'value'],
      ['TaggedError', 'NamedError', 'type'],
      ['TaggedConstructor', 'NamedErrorConstructor', 'type'],
      ['Timeout', 'TimeoutLimitError', 'value'],
    ]);
    for (const row of RENAMED_API) {
      expect(row.module).toBe(CORE);
      expect(row.decision).toBe(row.from === 'Timeout' ? 'DL-114' : 'DL-123');
    }
  });

  it('[DL-123] the report text names both identifiers', () => {
    const text = messagesOf('no-renamed-api')['renamedApi'] ?? '';
    expect(text).toContain('{{from}}');
    expect(text).toContain('{{to}}');
  });
});
