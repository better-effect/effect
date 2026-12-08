import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { rowOf } from '../../src/catalogue.ts';
import { configs } from '../../src/presets.ts';
import { noDuplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';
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

function source(names: readonly string[]): string {
  return [
    "import { NamedError } from '@better-effect/core';",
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
];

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
];

describe('[no-duplicate-error-name] platform names', () => {
  runRuleCases(RULE, noDuplicateErrorNameRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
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

async function repoLevel(path: string): Promise<unknown> {
  const eslint = new ESLint({ cwd: fileURLToPath(REPO_ROOT) });
  const calculated: unknown = await eslint.calculateConfigForFile(path);
  return isRecord(calculated) ? levelIn(calculated) : undefined;
}

const FULL_LIST_LEVEL = ['error', { platformNames: 'all' }];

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

  it('[no-duplicate-error-name] [DEN-13] the repository ESLint config uses the full list on package sources only', async () => {
    expect(await repoLevel('packages/schema/src/index.ts')).toStrictEqual([
      2,
      { platformNames: 'all' },
    ]);
    expect(await repoLevel('packages/schema/test/index.spec.ts')).toStrictEqual([2]);
    expect(await repoLevel('tools/scripts/render-migration-guide.ts')).toStrictEqual([2]);
  }, 60_000);

  it('[no-duplicate-error-name] [DEN-14] the repository eslint config uses the full list on package sources only', async () => {
    const loaded: unknown = await import(new URL('eslint.config.ts', REPO_ROOT).href);
    expectOneSourceOnlyFullList(entriesOf(isRecord(loaded) ? loaded['default'] : undefined), [
      'files',
      'name',
      'plugins',
      'rules',
    ]);
  });

  it('[no-duplicate-error-name] [DEN-15] the repository oxlint config uses the full list on package sources only', () => {
    const config = jsonFile('.oxlintrc.json');
    expect(setsFullList(config)).toBe(false);
    expectOneSourceOnlyFullList(entriesOf(config['overrides']));
  });
});
