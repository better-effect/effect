import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { resetRegistries } from '../../src/kit/program-registry.ts';
import { noDuplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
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
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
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
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118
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
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58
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
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7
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
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-core-18 @D-29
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
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-core-20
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
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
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
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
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
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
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
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118 @DV-35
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
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118 @DV-35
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
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118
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

// Cross-file scenarios: ESLint 10 only. One Linter lints several files in order; the registry of the kit
// lives in the process and is reset before every test.
interface Pass {
  readonly file: string;
  readonly code: string;
}

function lintPasses(
  passes: readonly Pass[],
  options: readonly unknown[],
  cwd: string = process.cwd(),
): string[][] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-harness' },
    rules: { 'no-duplicate-error-name': noDuplicateErrorNameRule },
  });
  const eslintRule = plugin.rules['no-duplicate-error-name'] as unknown as Rule.RuleModule;
  const linter = new Linter({ cwd });
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { h: { rules: { 'no-duplicate-error-name': eslintRule } } },
      rules: { 'h/no-duplicate-error-name': ['error', ...options] },
    },
  ];
  return passes.map((pass) =>
    linter
      .verify(pass.code, config, { filename: pass.file })
      .map((message) =>
        [
          message.messageId ?? message.message,
          '@',
          String(message.line),
          ':',
          String(message.column),
        ].join(''),
      ),
  );
}

const sharedA = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Shared extends NamedError('Shared')<{}> {}",
);
const sharedB = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Clash extends NamedError('Shared')<{ why: string }> {}",
);
const retry = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Retry extends NamedError('Retry')<{}> {}",
);
const oldName = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Name extends NamedError('Old')<{}> {}",
);
const newName = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Name extends NamedError('Name')<{}> {}",
);
const oldOther = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Other extends NamedError('Old')<{}> {}",
);
const pkgA = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Shared extends NamedError('Shared')<{}> {}",
);
const pkgB = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Clash extends NamedError('Shared')<{}> {}",
);

describe('no-duplicate-error-name cross-file (eslint)', () => {
  const roots: string[] = [];
  beforeEach(() => {
    resetRegistries();
  });
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  const workspace = (): string => {
    const root = mkdtempSync(join(tmpdir(), 'no-duplicate-error-name-'));
    roots.push(root);
    for (const folder of ['pkg-a', 'pkg-b']) {
      mkdirSync(join(root, folder, 'src'), { recursive: true });
      writeFileSync(join(root, folder, 'package.json'), '{}');
    }
    return root;
  };

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
  it('[no-duplicate-error-name] cross-file, the same tag in `src/a.ts` and then `src/b.ts` is reported in the second file (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: sharedA },
        { file: 'src/b.ts', code: sharedB },
      ],
      [],
    );
    expect(results).toEqual([[], ['duplicateTag@2:39']]);
  });

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
  it('[no-duplicate-error-name] valid, linting the same file again does not collide with its own earlier entry (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: retry },
        { file: 'src/a.ts', code: retry },
      ],
      [],
    );
    expect(results).toEqual([[], []]);
  });

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
  it('[no-duplicate-error-name] exceptional, a tag renamed in an earlier file frees the old tag (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: oldName },
        { file: 'src/a.ts', code: newName },
        { file: 'src/b.ts', code: oldOther },
      ],
      [],
    );
    expect(results).toEqual([[], [], []]);
  });

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-01 @⚑LB-20
  it('[no-duplicate-error-name] scope `package`, the same tag in two different packages is not reported (ESLint 10 only)', () => {
    const root = workspace();
    const results = lintPasses(
      [
        { file: join(root, 'pkg-a', 'src', 'a.ts'), code: pkgA },
        { file: join(root, 'pkg-b', 'src', 'b.ts'), code: pkgB },
      ],
      [],
      root,
    );
    expect(results).toEqual([[], []]);
  });

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-01 @⚑LB-20
  it('[no-duplicate-error-name] scope `workspace`, the same two files collide (ESLint 10 only)', () => {
    const root = workspace();
    const results = lintPasses(
      [
        { file: join(root, 'pkg-a', 'src', 'a.ts'), code: pkgA },
        { file: join(root, 'pkg-b', 'src', 'b.ts'), code: pkgB },
      ],
      [{ scope: 'workspace' }],
      root,
    );
    expect(results).toEqual([[], ['duplicateTag@2:39']]);
  });
});

describe('no-duplicate-error-name options', () => {
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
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
