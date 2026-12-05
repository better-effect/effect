import { beforeEach, describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { resetRegistries } from '../../src/kit/program-registry.ts';
import { noDuplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[no-duplicate-error-name] valid, different tags, and a NamedError of another library',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "import { NamedError as Foreign } from 'some-other-library';",
      "export class NotFound extends NamedError('NotFound')<{}> {}",
      "export class Gone extends NamedError('Gone')<{}> {}",
      "export class Alien extends Foreign('NotFound')<{}> {}",
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[no-duplicate-error-name] exceptional, a tag that is not a literal is skipped, no report and no crash',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "declare const name: 'Dynamic';",
      "export class First extends NamedError('First')<{}> {}",
      'export class Second extends NamedError(name)<{}> {}',
      'export class Third extends NamedError(`First${name}`)<{}> {}',
      'export class Fourth extends NamedError(name)<{}> {}',
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[no-duplicate-error-name] H7 valid, only the `NamedError` argument counts: members, plain errors and `e.name` reads are silent',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export class Legacy extends NamedError('Legacy')<{}> { readonly _tag = 'NotFound'; }",
      "export class Renamed extends NamedError('Renamed')<{}> { override readonly name = 'NotFound'; }",
      "export class Plain extends Error { override readonly name = 'NotFound'; }",
      "export class Typed extends Error { override readonly name = 'TypeError'; }",
      "export const isNotFound = (e: { readonly name: string }): boolean => e.name === 'NotFound';",
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[no-duplicate-error-name] H7 valid, names that only resemble a reserved name are not reserved',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "import { NamedError as Foreign } from 'some-other-library';",
      "export class Waited extends NamedError('TimeoutReached')<{}> {}",
      "export class Lower extends NamedError('typeerror')<{}> {}",
      "export class Wrapped extends NamedError('MyError')<{}> {}",
      "export class Alien extends Foreign('TimeoutLimitError')<{}> {}",
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[no-duplicate-error-name] H7 exceptional, a spread, a computed member read or a missing argument is skipped, no report and no crash',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "declare const names: readonly ['Spread'];",
      "declare const table: { readonly Key: 'Key' };",
      'export class First extends NamedError(...names)<{}> {}',
      'export class Second extends NamedError()<{}> {}',
      "export class Third extends NamedError(table['Key'])<{}> {}",
      'export class Fourth extends NamedError(...names)<{}> {}',
      "export class Fifth extends NamedError(table['Key'])<{}> {}",
    ),
    filename: 'src/sample.ts',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-duplicate-error-name] two classes in one file with the same tag: the second tag literal is reported',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export class Missing extends NamedError('NotFound')<{ path: string }> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 41, {
        tag: 'NotFound',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
  {
    name: '[no-duplicate-error-name] three classes with one tag give two reports, both naming the first class',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class Gone extends NamedError('Gone')<{}> {}",
      "export class Away extends NamedError('Gone')<{}> {}",
      "export class Left extends NamedError('Gone')<{}> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 38, {
        tag: 'Gone',
        other: 'src/sample.ts:2',
      }),
      reportAt('duplicateTag', 4, 38, {
        tag: 'Gone',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
  {
    name: '[no-duplicate-error-name] an aliased import and a class expression are judged like the plain form',
    code: lines(
      "import { NamedError as Failure } from '@better-effect/core';",
      "export class Busy extends Failure('Busy')<{}> {}",
      "export const Other = class extends Failure('Busy')<{}> {};",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 44, {
        tag: 'Busy',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
  {
    name: '[no-duplicate-error-name] a template literal without substitutions counts as a literal tag',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class Busy extends NamedError('Busy')<{}> {}",
      'export class Other extends NamedError(`Busy`)<{}> {}',
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 39, {
        tag: 'Busy',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
  {
    name: '[no-duplicate-error-name] same output in all hosts (in-file case)',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      '',
      "export class Slow extends NamedError('Slow')<{ ms: number }> {}",
      "export class Late extends NamedError('Slow')<{ ms: number }> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 4, 38, {
        tag: 'Slow',
        other: 'src/sample.ts:3',
      }),
    ],
    output: null,
  },
  {
    name: '[no-duplicate-error-name] H7, a tag equal to a standard platform error name is reported, naming the platform',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class BadInput extends NamedError('TypeError')<{ field: string }> {}",
      "export class Aborted extends NamedError('AbortError')<{}> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 2, 42, { tag: 'TypeError', other: 'platform' }),
      reportAt('duplicateTag', 3, 41, { tag: 'AbortError', other: 'platform' }),
    ],
    output: null,
  },
  {
    name: '[no-duplicate-error-name] H7, a tag equal to a core error name is reported on every use, naming core',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class Slow extends NamedError('TimeoutLimitError')<{ ms: number }> {}",
      "export class Late extends NamedError('TimeoutLimitError')<{ ms: number }> {}",
      "export class Stuck extends NamedError('AbandonedWork')<{}> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 2, 38, {
        tag: 'TimeoutLimitError',
        other: '@better-effect/core',
      }),
      reportAt('duplicateTag', 3, 38, {
        tag: 'TimeoutLimitError',
        other: '@better-effect/core',
      }),
      reportAt('duplicateTag', 4, 39, {
        tag: 'AbandonedWork',
        other: '@better-effect/core',
      }),
    ],
    output: null,
  },
  {
    name: '[no-duplicate-error-name] H7 legacy fixture, two classes with one `NamedError` name are still reported when their legacy `_tag` members differ',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class NotFound extends NamedError('NotFound')<{}> { readonly _tag = 'NotFound'; }",
      "export class Missing extends NamedError('NotFound')<{}> { readonly _tag = 'Missing'; }",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 41, {
        tag: 'NotFound',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
];

beforeEach(() => {
  resetRegistries();
});

runRuleCases(
  'no-duplicate-error-name',
  noDuplicateErrorNameRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-duplicate-error-name options', () => {
  it('[no-duplicate-error-name] the option schema accepts the two scopes', () => {
    expect(acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{}])).toBe(true);
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ scope: 'package' }]),
    ).toBe(true);
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ scope: 'workspace' }]),
    ).toBe(true);
  });
  it('[no-duplicate-error-name] the option schema rejects anything else', () => {
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ scope: 'repo' }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ scope: 1 }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ unknown: true }]),
    ).toBe(false);
  });
});
