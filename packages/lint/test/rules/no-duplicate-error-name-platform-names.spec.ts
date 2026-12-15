import { readFileSync } from 'node:fs';
import { cwd } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { rowOf } from '../../src/catalogue.ts';
import { scopeRef } from '../../src/catalogue/scopes.ts';
import { configs } from '../../src/presets.ts';
import { noDuplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';
import type { RuleOptions } from '../../src/types.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const RULE = 'no-duplicate-error-name';
const RULE_ID = `@better-effect/${RULE}`;
const REPO_ROOT = new URL('../../../../', import.meta.url);
const SOURCE_GLOB = 'packages/*/src/**/*.ts';
const FILENAME = 'src/sample.ts';

const ALL: unknown[] = [{ platformNames: 'all' }];
const ERRORS: unknown[] = [{ platformNames: 'errors' }];
const REPO_MODULES: readonly string[] = [
  '@better-effect/kernel',
  'packages/kernel/src/named-error',
];
const REPO: unknown[] = [{ platformNames: 'all', namedErrorModules: REPO_MODULES }];
const CORE_FILE = 'packages/core/src/resource.ts';

const DOM_EXCEPTION_NAMES: readonly string[] = [
  'IndexSizeError',
  'HierarchyRequestError',
  'WrongDocumentError',
  'InvalidCharacterError',
  'NoModificationAllowedError',
  'NotFoundError',
  'NotSupportedError',
  'InUseAttributeError',
  'InvalidStateError',
  'SyntaxError',
  'InvalidModificationError',
  'NamespaceError',
  'InvalidAccessError',
  'TypeMismatchError',
  'SecurityError',
  'NetworkError',
  'AbortError',
  'URLMismatchError',
  'QuotaExceededError',
  'TimeoutError',
  'InvalidNodeTypeError',
  'DataCloneError',
  'EncodingError',
  'NotReadableError',
  'UnknownError',
  'ConstraintError',
  'DataError',
  'TransactionInactiveError',
  'ReadOnlyError',
  'VersionError',
  'OperationError',
  'NotAllowedError',
  'OptOutError',
];

const OTHER_PLATFORM_NAMES: readonly string[] = [
  'SuppressedError',
  'DOMException',
  'OverconstrainedError',
  'RTCError',
  'WebTransportError',
  'GPUPipelineError',
  'IdentityCredentialError',
  'CompileError',
  'LinkError',
  'RuntimeError',
];

const NARROW_NAMES: readonly string[] = [
  'Error',
  'EvalError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'TypeError',
  'URIError',
  'AggregateError',
  'AbortError',
  'TimeoutError',
];

const BROAD_ONLY_NAMES: readonly string[] = [
  ...DOM_EXCEPTION_NAMES.filter((name) => !NARROW_NAMES.includes(name)),
  ...OTHER_PLATFORM_NAMES,
];

const FREE_NAMES: readonly string[] = [
  'KeyMissingError',
  'NotFound',
  'notfounderror',
  'ValidationError',
  'DOMStringSizeError',
  'NoDataAllowedError',
];

function source(names: readonly string[], from = '@better-effect/core'): string {
  return [
    `import { NamedError } from '${from}';`,
    ...names.map(
      (name, index) => `export class C${String(index)} extends NamedError('${name}')<{}> {}`,
    ),
  ].join('\n');
}

function reportsOf(names: readonly string[], other: string): InvalidCase['errors'] {
  return names.map((tag, index) =>
    reportAt('duplicateTag', index + 2, 35 + String(index).length, { tag, other }),
  );
}

function accepted(title: string, names: readonly string[], options?: unknown[]): ValidCase {
  return {
    name: `[${RULE}] ${title}`,
    code: source(names),
    filename: FILENAME,
    ...(options === undefined ? {} : { options }),
  };
}

function reported(
  title: string,
  names: readonly string[],
  options?: unknown[],
  other = 'platform',
): InvalidCase {
  return { ...accepted(title, names, options), errors: reportsOf(names, other) };
}

function fromModule(title: string, filename: string, from: string, options: unknown[]): ValidCase {
  return {
    name: `[${RULE}] ${title}`,
    code: source(['NotFoundError'], from),
    filename,
    options,
  };
}

const ALIASED = [
  "import { NamedError as Failure } from '@better-effect/kernel';",
  "export class C0 extends Failure('NotFoundError')<{}> {}",
].join('\n');

const TYPE_ONLY = [
  "import type { NamedError } from '@better-effect/kernel';",
  "export class C0 extends NamedError('NotFoundError')<{}> {}",
].join('\n');

const DECLARING_MODULE = [
  'declare function NamedError(tag: string): new () => Error;',
  "const TimeoutBase = NamedError('TimeoutLimitError');",
  'export class TimeoutLimitError extends TimeoutBase {}',
].join('\n');

const valid: ValidCase[] = [
  accepted(
    '[DEN-04] [regression] by default the broad-only platform names are free',
    BROAD_ONLY_NAMES,
  ),
  accepted(
    '[DEN-06] the errors list leaves the broad-only platform names free',
    BROAD_ONLY_NAMES,
    ERRORS,
  ),
  accepted('[DEN-07] [regression] by default look-alike names are free', FREE_NAMES),
  accepted('[DEN-07] the full list is exact and case-sensitive', FREE_NAMES, ALL),
  {
    name: `[${RULE}] [DEN-08] the full list ignores the NamedError of another library`,
    code: [
      "import { NamedError as Foreign } from 'some-other-library';",
      "export class Alien extends Foreign('NotFoundError')<{}> {}",
    ].join('\n'),
    filename: FILENAME,
    options: ALL,
  },
  fromModule(
    '[DEN-19] [regression] by default NamedError from the kernel package is not judged',
    CORE_FILE,
    '@better-effect/kernel',
    ALL,
  ),
  {
    name: `[${RULE}] [DEN-19] a type-only import of NamedError is not judged`,
    code: TYPE_ONLY,
    filename: CORE_FILE,
    options: REPO,
  },
  fromModule(
    '[DEN-19] a module with the same file name at another path is not judged',
    FILENAME,
    './named-error.ts',
    REPO,
  ),
  fromModule(
    '[DEN-19] a module with the same file name in another package is not judged',
    'packages/core/src/scope.ts',
    './named-error.ts',
    REPO,
  ),
  fromModule(
    '[DEN-19] a package whose name starts like a listed one is not judged',
    CORE_FILE,
    '@better-effect/kernel-extra',
    REPO,
  ),
  {
    name: `[${RULE}] [DEN-20] the declaring module owns its name`,
    code: DECLARING_MODULE,
    filename: 'packages/kernel/src/named-error.ts',
    options: REPO,
  },
];

function fromModuleReport(
  title: string,
  filename: string,
  from: string,
  options: unknown[],
): InvalidCase {
  return {
    ...fromModule(title, filename, from, options),
    errors: reportsOf(['NotFoundError'], 'platform'),
  };
}

const invalid: InvalidCase[] = [
  reported('[DEN-01] the full list reserves every Web IDL error name', DOM_EXCEPTION_NAMES, ALL),
  reported(
    '[DEN-02] the full list reserves the other global, derived and WebAssembly names',
    OTHER_PLATFORM_NAMES,
    ALL,
  ),
  reported('[DEN-03] [regression] by default the narrow platform names are reserved', NARROW_NAMES),
  reported('[DEN-03] the errors list reserves the narrow platform names', NARROW_NAMES, ERRORS),
  reported(
    '[DEN-05] a reserved name is never registered, even across the workspace',
    ['NetworkError', 'NetworkError'],
    [{ scope: 'workspace', platformNames: 'all' }],
  ),
  reported(
    '[DEN-05] a core name keeps its owner under the full list',
    ['TimeoutLimitError'],
    ALL,
    '@better-effect/core',
  ),
  fromModuleReport(
    '[DEN-16] the full list judges NamedError taken from the kernel package in a core file',
    CORE_FILE,
    '@better-effect/kernel',
    REPO,
  ),
  fromModuleReport(
    "[DEN-17] the full list judges NamedError taken from the kernel's own module",
    'packages/kernel/src/scope.ts',
    './named-error.ts',
    REPO,
  ),
  fromModuleReport(
    '[DEN-17] a parent-folder import of the kernel module is judged too',
    'packages/kernel/src/internal/invoke.ts',
    '../named-error.ts',
    REPO,
  ),
  {
    name: `[${RULE}] [DEN-18] an aliased NamedError of a listed module is judged`,
    code: ALIASED,
    filename: 'packages/core/src/resource.ts',
    options: REPO,
    errors: [reportAt('duplicateTag', 2, 33, { tag: 'NotFoundError', other: 'platform' })],
  },
];

describe('[no-duplicate-error-name] platform names', () => {
  runRuleCases(
    RULE,
    noDuplicateErrorNameRule,
    { valid, invalid },
    { hosts: ['eslint', 'oxlint'], cwd: cwd() },
  );
});

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function entriesOf(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function levelIn(entry: Readonly<Record<string, unknown>>): unknown {
  const rules = entry['rules'];
  return isRecord(rules) ? rules[RULE_ID] : undefined;
}

function setsFullList(entry: Readonly<Record<string, unknown>>): boolean {
  const level = levelIn(entry);
  return (
    Array.isArray(level) &&
    level.some((option) => isRecord(option) && option['platformNames'] === 'all')
  );
}

function expectOneSourceOnlyFullList(
  entries: readonly Readonly<Record<string, unknown>>[],
  expectedKeys: readonly string[] = ['files', 'rules'],
): void {
  const naming = entries.filter((entry) => levelIn(entry) !== undefined);
  const full = naming.filter(setsFullList);
  const shapes = full.map((entry) => ({
    keys: Object.keys(entry).toSorted(),
    files: entry['files'],
    level: levelIn(entry),
  }));
  expect(shapes).toStrictEqual([
    {
      keys: expectedKeys,
      files: [SOURCE_GLOB],
      level: FULL_LIST_LEVEL,
    },
  ]);
  expect(naming.at(-1)).toBe(full[0]);
}

function jsonFile(path: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(new URL(path, REPO_ROOT), 'utf8'));
  return isRecord(parsed) ? parsed : {};
}

const FULL_LIST_LEVEL = ['error', { platformNames: 'all', namedErrorModules: REPO_MODULES }];

describe('[no-duplicate-error-name] options, catalogue and configs', () => {
  it('[no-duplicate-error-name] [DEN-09] the schema accepts both platform name lists', () => {
    const accepts = [ERRORS, ALL, [{ scope: 'workspace', platformNames: 'errors' }]].map(
      (options) => acceptsOptions(RULE, noDuplicateErrorNameRule, options),
    );
    expect(accepts).toStrictEqual([true, true, true]);
  });

  it('[no-duplicate-error-name] [DEN-09] [regression] the schema rejects any other list value', () => {
    const accepts = ['some', true, ['all']].map((platformNames) =>
      acceptsOptions(RULE, noDuplicateErrorNameRule, [{ platformNames }]),
    );
    expect(accepts).toStrictEqual([false, false, false]);
  });

  it('[no-duplicate-error-name] [DEN-21] the schema accepts a list of non-empty module strings and nothing else', () => {
    const accepts = [REPO_MODULES, [], 'x', [''], [3]].map((namedErrorModules) =>
      acceptsOptions(RULE, noDuplicateErrorNameRule, [{ namedErrorModules }]),
    );
    expect(accepts).toStrictEqual([true, true, false, false, false]);
    expect({
      platformNames: 'all',
      namedErrorModules: REPO_MODULES,
    } satisfies RuleOptions['no-duplicate-error-name']).toStrictEqual(REPO[0]);
  });

  it('[no-duplicate-error-name] [DEN-22] the catalogue row sets the option on package sources only, by scope name and scope reference', () => {
    expect(rowOf(RULE)?.internal.filter((setting) => setting.files !== undefined)).toStrictEqual([
      {
        gate: 'root',
        level: 'error',
        files: ['src'],
        options: [{ platformNames: 'all', namedErrorModules: scopeRef('named-error-modules') }],
      },
    ]);
  });

  it('[no-duplicate-error-name] [DEN-11] the catalogue goal names the platform name decision', () => {
    expect(rowOf(RULE)?.goal).toContain('DL-144');
  });

  for (const preset of ['recommended', 'strict', 'migrate-from-effect'] as const) {
    it(`[no-duplicate-error-name] [DEN-12] [regression] the ${preset} preset gives the rule no option`, () => {
      const levels = configs[preset]
        .map((entry) => entry.rules[RULE_ID])
        .filter((level) => level !== undefined);
      expect(levels.length).toBeGreaterThan(0);
      expect(levels.filter((level) => typeof level !== 'string')).toStrictEqual([]);
      expect(JSON.stringify(configs[preset].map((entry) => entry.rules))).not.toContain(
        'platformNames',
      );
    });
  }

  for (const preset of ['recommended', 'migrate-from-effect']) {
    it(`[no-duplicate-error-name] [DEN-12] [regression] the shipped oxlint ${preset} preset gives the rule no option`, () => {
      const path = `packages/lint/presets/oxlint/${preset}.json`;
      expect(typeof levelIn(jsonFile(path))).toBe('string');
      expect(readFileSync(new URL(path, REPO_ROOT), 'utf8')).not.toContain('platformNames');
    });
  }

  it('[no-duplicate-error-name] [DEN-13] the repository oxlint config uses the full list on package sources only', () => {
    const config = jsonFile('.oxlintrc.json');
    expectOneSourceOnlyFullList(entriesOf(config['overrides']));
  });

  it('[no-duplicate-error-name] [DEN-14] the repository oxlint config uses the full list on package sources only', () => {
    const config = jsonFile('.oxlintrc.json');
    expectOneSourceOnlyFullList(entriesOf(config['overrides']));
  });

  it('[no-duplicate-error-name] [DEN-15] the repository oxlint config uses the full list on package sources only', () => {
    const config = jsonFile('.oxlintrc.json');
    expect(setsFullList(config)).toBe(false);
    expectOneSourceOnlyFullList(entriesOf(config['overrides']));
  });
});
