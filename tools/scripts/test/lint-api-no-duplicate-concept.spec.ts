import { ok } from 'node:assert/strict';
import { unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES } from '../lint-api-model.ts';
import { formatFinding } from '../lint-api.ts';
import type { ApiFinding, PublicApi } from '../lint-api-types.ts';
import {
  NO_DUPLICATE_CONCEPT_RULE,
  isShapeCandidate,
  noDuplicateConcept,
  publicExports,
} from '../lint-api/no-duplicate-concept.ts';
import type { PublicExport } from '../lint-api/no-duplicate-concept.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import type { FixturePackage } from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { reportOk } from './support/lint-api-entries.ts';
import { CHECK_TIMEOUT_MS, check, lines } from './support/lint-api-mirrors-tag.ts';
import { REPO_ROOT, at, recorder } from './support/lint-api-spec-helpers.ts';

const RETRY_SOURCE = 'export function retry(): number { return 1; }';
const RETRY_FILE: Readonly<Record<string, readonly string[]>> = { 'src/retry.ts': [RETRY_SOURCE] };
const OPTIONS_BODY = '{ readonly capacity: number; readonly signal?: AbortSignal }';
const REPOSITORY_FLOOR = 492;
const REPOSITORY_DIRS: readonly string[] = [
  'cache',
  'core',
  'kernel',
  'kit',
  'lint',
  'schedule',
  'schema',
  'test',
  'wire',
];

interface Spot {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly name: string;
}

interface Binding {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
}

interface Fact {
  readonly read: (api: PublicApi) => unknown;
  readonly equals: unknown;
}

interface Row {
  readonly title: string;
  readonly root: () => string;
  readonly findings: readonly Spot[];
  readonly says?: readonly string[];
  readonly silent?: readonly string[];
  readonly bound?: readonly Binding[];
  readonly fact?: Fact;
}

interface Outcome {
  readonly spots: readonly Spot[];
  readonly bound: readonly Binding[] | undefined;
  readonly said: readonly string[];
  readonly leaked: readonly string[];
  readonly fact: unknown;
}

const brief = ({ rule, file, line, name }: ApiFinding): Spot => ({ rule, file, line, name });

const binding = ({ packageName, subpath, exportName }: ApiFinding): Binding => ({
  packageName,
  subpath,
  exportName,
});

const spot = (folder: string, line: number, name: string, file = 'src/index.ts'): Spot => ({
  rule: NO_DUPLICATE_CONCEPT_RULE,
  file: `packages/${folder}/${file}`,
  line,
  name,
});

const bound = (folder: string, exportName: string, subpath = '.'): Binding => ({
  packageName: `@better-effect/${folder}`,
  subpath,
  exportName,
});

const pkg = (
  index: readonly string[],
  more: Readonly<Record<string, readonly string[]>> = {},
): FixturePackage => ({
  files: {
    'src/index.ts': lines(...index),
    ...Object.fromEntries(Object.entries(more).map(([file, rows]) => [file, lines(...rows)])),
  },
});

const apiOf = (root: string): PublicApi => {
  const seen: PublicApi[] = [];
  reportOk(root, [recorder(seen)], SOURCES);
  return at(seen, 0);
};

const labelOf = ({ packageDir, name }: PublicExport): string => `${packageDir}:${name}`;

const labelsOf = (api: PublicApi): readonly string[] => publicExports(api).map(labelOf);

const exportOf = (api: PublicApi, label: string): PublicExport =>
  publicExports(api).find((item) => labelOf(item) === label) ?? unreachable(`no export ${label}`);

const candidatesOf = (api: PublicApi, labels: readonly string[]): readonly boolean[] =>
  labels.map((label) => isShapeCandidate(api, exportOf(api, label)));

const allSame = (count: number, value: boolean): readonly boolean[] =>
  Array.from({ length: count }, () => value);

const candidates = (labels: readonly string[], value: boolean): Fact => ({
  read: (api) => candidatesOf(api, labels),
  equals: allSame(labels.length, value),
});

const listed = (label: string): Fact => ({
  read: (api) => labelsOf(api).includes(label),
  equals: true,
});

const outcomeOf = (row: Row): Outcome => {
  const root = row.root();
  const found = check(root, noDuplicateConcept);
  const text = found.map(({ message }) => message).join('\n');
  return {
    spots: found.map(brief),
    bound: row.bound === undefined ? undefined : found.map(binding),
    said: (row.says ?? []).filter((fragment) => text.includes(fragment)),
    leaked: (row.silent ?? []).filter((fragment) => text.includes(fragment)),
    fact: row.fact?.read(apiOf(root)),
  };
};

const expectedOf = (row: Row): Outcome => ({
  spots: row.findings,
  bound: row.bound,
  said: row.says ?? [],
  leaked: [],
  fact: row.fact?.equals,
});

const aliasRoot = (): string =>
  createFixtureRoot({
    alpha: pkg(["export { retry, retry as retryOp } from './retry.ts';"], RETRY_FILE),
  });

const ALPHA_RETRY = (): FixturePackage => pkg(["export { retry } from './retry.ts';"], RETRY_FILE);

const FROM_ALPHA = "'../../alpha/src/retry.ts'";
const FROM_BETA = "'../../beta/src/retry.ts'";

const NAME_ROWS: readonly Row[] = [
  {
    title: 'the same name from another package is a re-export (valid)',
    root: () =>
      createFixtureRoot({
        alpha: ALPHA_RETRY(),
        beta: pkg([`export { retry } from ${FROM_ALPHA};`]),
      }),
    findings: [],
    fact: { read: labelsOf, equals: ['alpha:retry', 'beta:retry'] },
  },
  {
    title: 'another name from another package is a finding at that package (invalid)',
    root: () =>
      createFixtureRoot({
        alpha: ALPHA_RETRY(),
        beta: pkg([`export { retry as retryTwo } from ${FROM_ALPHA};`]),
      }),
    findings: [spot('beta', 1, 'retryTwo')],
    says: ['alpha:retry'],
    bound: [bound('beta', 'retryTwo')],
  },
  {
    title: 'a facade that sorts first is no finding and comes after the declaring package (valid)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([`export { retry } from ${FROM_BETA};`]),
        beta: pkg(["export { retry } from './retry.ts';"], RETRY_FILE),
      }),
    findings: [],
    fact: {
      read: (api) => ({
        order: labelsOf(api),
        inDeclaringPackage: [
          exportOf(api, 'beta:retry').inDeclaringPackage,
          exportOf(api, 'alpha:retry').inDeclaringPackage,
        ],
      }),
      equals: { order: ['beta:retry', 'alpha:retry'], inDeclaringPackage: [true, false] },
    },
  },
  {
    title:
      'a second name written by a facade and by the declaring package is found in the declaring package (invalid)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([`export { retry, retry as retryOp } from ${FROM_BETA};`]),
        beta: pkg(["export { retry, retry as retryOp } from './retry.ts';"], RETRY_FILE),
      }),
    findings: [spot('beta', 1, 'retryOp')],
    says: ['beta:retry'],
    bound: [bound('beta', 'retryOp')],
  },
  {
    title:
      'a declaration that its own package does not export is decided by package and name (invalid)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([`export { retry, retry as retryOp } from ${FROM_BETA};`]),
        beta: pkg(['export const other: number = 1;'], RETRY_FILE),
        gamma: pkg([`export { retry, retry as retryOp } from ${FROM_BETA};`]),
      }),
    findings: [spot('alpha', 1, 'retryOp')],
    says: ['alpha:retry'],
    silent: ['gamma:'],
    bound: [bound('alpha', 'retryOp')],
    fact: {
      read: (api) => {
        const items = publicExports(api).filter(
          ({ name }) => name === 'retry' || name === 'retryOp',
        );
        return {
          count: items.length,
          inDeclaringPackage: items.some(({ inDeclaringPackage }) => inDeclaringPackage),
        };
      },
      equals: { count: 4, inDeclaringPackage: false },
    },
  },
];

const RETRY_OPTIONS =
  'export interface RetryOptions { readonly times: number; readonly base: number }';

const aliasRow = (title: string, line: string, name: string, kept: string): Row => ({
  title,
  root: () => createFixtureRoot({ alpha: pkg([RETRY_SOURCE, RETRY_OPTIONS, line]) }),
  findings: [spot('alpha', 3, name)],
  says: [kept],
});

const ALIAS_ROWS: readonly Row[] = [
  aliasRow(
    'a constant that points at another export is a finding (invalid)',
    'export const retryOp: typeof retry = retry;',
    'retryOp',
    'alpha:retry',
  ),
  aliasRow(
    'a type alias of another exported type is one finding, not also a same-shape one (invalid)',
    'export type Options = RetryOptions;',
    'Options',
    'alpha:RetryOptions',
  ),
];

const NOT_ALIAS_ROWS: readonly Row[] = [
  {
    title: 'a type alias with a type argument is no alias (valid)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([
          'export interface Box<T> { readonly value: T }',
          'export type AnyBox = Box<unknown>;',
        ]),
      }),
    findings: [],
    fact: listed('alpha:AnyBox'),
  },
  {
    title: 'a type alias of a type that is not exported is no alias (valid)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([
          'interface InternalOptions { readonly times: number; readonly base: number }',
          'export type Options = InternalOptions;',
        ]),
      }),
    findings: [],
    fact: listed('alpha:Options'),
  },
];

const CHANNEL_INTERFACE = `export interface ChannelOptions ${OPTIONS_BODY}`;
const BOUND_TYPE = `export type BoundOptions = ${OPTIONS_BODY};`;

const SHAPE_ROWS: readonly Row[] = [
  {
    title:
      'an interface and a type literal with the same members are a finding at the later one (invalid)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([CHANNEL_INTERFACE]),
        beta: pkg([BOUND_TYPE]),
      }),
    findings: [spot('beta', 1, 'BoundOptions')],
    says: ['alpha:ChannelOptions', 'PC-009'],
    bound: [bound('beta', 'BoundOptions')],
  },
  {
    title: 'two types of the declaring package are ordered by name, not by the facade (invalid)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([
          "export type { BoundOptions, ChannelOptions } from '../../beta/src/types.ts';",
        ]),
        beta: pkg(["export type { BoundOptions, ChannelOptions } from './types.ts';"], {
          'src/types.ts': [CHANNEL_INTERFACE, BOUND_TYPE],
        }),
      }),
    findings: [spot('beta', 1, 'ChannelOptions')],
    says: ['beta:BoundOptions', 'PC-009'],
    silent: ['alpha:'],
    bound: [bound('beta', 'ChannelOptions')],
  },
];

const ISSUE =
  'export interface Issue { readonly message: string; readonly path: readonly PropertyKey[] }';

const problem = (path: string): readonly string[] => [
  ISSUE,
  `export interface Problem { readonly message: string; ${path} }`,
];

const differing = (title: string, rows: readonly string[], labels: readonly string[]): Row => ({
  title,
  root: () => createFixtureRoot({ alpha: pkg(rows) }),
  findings: [],
  fact: candidates(labels, true),
});

const DIFFERENT_ROWS: readonly Row[] = [
  differing(
    'a different member type and optionality is no duplicate (valid)',
    problem('readonly path?: readonly string[]'),
    ['alpha:Issue', 'alpha:Problem'],
  ),
  differing(
    'a different optionality is no duplicate (valid)',
    problem('readonly path?: readonly PropertyKey[]'),
    ['alpha:Issue', 'alpha:Problem'],
  ),
  differing(
    'a member that one type can write and the other cannot is no duplicate (valid)',
    [
      CHANNEL_INTERFACE,
      'export interface MutableChannelOptions { capacity: number; readonly signal?: AbortSignal }',
    ],
    ['alpha:ChannelOptions', 'alpha:MutableChannelOptions'],
  ),
];

const excluded = (title: string, rows: readonly string[], labels: readonly string[]): Row => ({
  title,
  root: () => createFixtureRoot({ alpha: pkg(rows) }),
  findings: [],
  fact: candidates(labels, false),
});

const EDGE_ROWS: readonly Row[] = [
  excluded(
    'a type with one member is not compared (valid edge)',
    [
      'export interface SleepOptions { readonly signal?: AbortSignal }',
      'export interface WaitOptions { readonly signal?: AbortSignal }',
    ],
    ['alpha:SleepOptions', 'alpha:WaitOptions'],
  ),
  excluded(
    'a generic type is not compared (valid edge)',
    [
      'export interface Box<T> { readonly value: T; readonly label: string }',
      'export interface Crate<T> { readonly value: T; readonly label: string }',
    ],
    ['alpha:Box', 'alpha:Crate'],
  ),
  excluded(
    'a class is not compared (valid edge)',
    [
      'export declare class Late extends Error { readonly ms: number; constructor(ms: number) }',
      'export declare class Slow extends Error { readonly ms: number; constructor(ms: number) }',
    ],
    ['alpha:Late', 'alpha:Slow'],
  ),
  excluded(
    'a mapped type is not compared (valid edge)',
    [
      "export type Flags = Readonly<Record<'a' | 'b', boolean>>;",
      "export type Switches = Readonly<Record<'a' | 'b', boolean>>;",
    ],
    ['alpha:Flags', 'alpha:Switches'],
  ),
];

const KEY_ROWS: readonly Row[] = [
  {
    title: 'two keys that map to one file give one finding at the first key (invalid edge)',
    root: () =>
      createFixtureRoot({
        alpha: {
          ...pkg(["export { retry, retry as retryOp } from './retry.ts';"], RETRY_FILE),
          exports: { '.': './src/index.ts', './extra': './src/index.ts' },
        },
      }),
    findings: [spot('alpha', 1, 'retryOp')],
    bound: [bound('alpha', 'retryOp')],
    fact: {
      read: (api) =>
        publicExports(api)
          .filter(({ name }) => name === 'retryOp')
          .map(({ entry }) => entry.subpath)
          .toSorted(),
      equals: ['.', './extra'],
    },
  },
  {
    title:
      'two keys that map to two files give one finding at the first key that writes the name (invalid edge)',
    root: () =>
      createFixtureRoot({
        alpha: {
          ...pkg(["export { retry } from './retry.ts';"], {
            ...RETRY_FILE,
            'src/extra.ts': ["export { retry, retry as retryOp } from './retry.ts';"],
          }),
          exports: { '.': './src/index.ts', './extra': './src/extra.ts' },
        },
      }),
    findings: [spot('alpha', 1, 'retryOp', 'src/extra.ts')],
    bound: [bound('alpha', 'retryOp', './extra')],
  },
];

const LEVEL_GETTER = 'export interface LevelGetter { readonly label: string; get level(): number }';

const ACCESSOR_ROWS: readonly Row[] = [
  {
    title: 'a getter with no setter equals a read-only member (exceptional)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([
          LEVEL_GETTER,
          'export interface LevelField { readonly label: string; readonly level: number }',
        ]),
      }),
    findings: [spot('alpha', 1, 'LevelGetter')],
    says: ['alpha:LevelField'],
  },
  {
    title: 'a getter with no setter differs from a writable member (exceptional)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([
          LEVEL_GETTER,
          'export interface LevelField { readonly label: string; level: number }',
        ]),
      }),
    findings: [],
    fact: candidates(['alpha:LevelGetter', 'alpha:LevelField'], true),
  },
  {
    title: 'a computed key is compared like a name (exceptional)',
    root: () =>
      createFixtureRoot({
        alpha: pkg([
          'declare const tag: unique symbol;',
          'export interface TagFirst { readonly label: string; readonly [tag]: string }',
          'export interface TagSecond { readonly label: string; readonly [tag]: string }',
        ]),
      }),
    findings: [spot('alpha', 3, 'TagSecond')],
    says: ['alpha:TagFirst'],
  },
];

const RECURSIVE_ROW: Row = {
  title: 'recursive members',
  root: () =>
    createFixtureRoot({
      alpha: pkg([
        'export interface ListNode { readonly value: number; readonly next?: ListNode }',
        'export interface ChainLink { readonly value: number; readonly next?: ChainLink }',
      ]),
    }),
  findings: [spot('alpha', 1, 'ListNode')],
  says: ['alpha:ChainLink'],
};

const ALIAS_FINDING_ROW: Row = {
  title: 'alias',
  root: aliasRoot,
  findings: [spot('alpha', 1, 'retryOp')],
  says: ['alpha:retry', 'PC-106'],
  bound: [bound('alpha', 'retryOp')],
};

describe('lint:api/no-duplicate-concept', () => {
  afterEach(removeFixtureRoots);

  it(
    '[NDC-01] a second export name for one declaration is a finding (invalid)',
    () => {
      expect(outcomeOf(ALIAS_FINDING_ROW)).toEqual(expectedOf(ALIAS_FINDING_ROW));
      const [finding] = check(aliasRoot(), noDuplicateConcept);
      ok(finding !== undefined);
      expect(
        formatFinding(finding).startsWith(
          'packages/alpha/src/index.ts:1: lint:api/no-duplicate-concept retryOp:',
        ),
      ).toBe(true);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(NAME_ROWS)(
    '[NDC-02] a name of one declaration in a package: $title',
    (row) => {
      expect(outcomeOf(row)).toEqual(expectedOf(row));
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(ALIAS_ROWS)(
    '[NDC-03] an alias in one package: $title',
    (row) => {
      expect(outcomeOf(row)).toEqual(expectedOf(row));
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(NOT_ALIAS_ROWS)(
    '[NDC-04] a look-alike that is no alias: $title',
    (row) => {
      expect(outcomeOf(row)).toEqual(expectedOf(row));
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(SHAPE_ROWS)(
    '[NDC-05] two types with the same members: $title',
    (row) => {
      expect(outcomeOf(row)).toEqual(expectedOf(row));
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(DIFFERENT_ROWS)(
    '[NDC-06] two types whose members differ: $title',
    (row) => {
      expect(outcomeOf(row)).toEqual(expectedOf(row));
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(EDGE_ROWS)(
    '[NDC-07] a type that is not compared: $title',
    (row) => {
      expect(outcomeOf(row)).toEqual(expectedOf(row));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NDC-08] types that point back to themselves are compared without a throw (exceptional)',
    () => {
      expect(outcomeOf(RECURSIVE_ROW)).toEqual(expectedOf(RECURSIVE_ROW));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NDC-09] [regression] the packages of this repository have no duplicate, and the rule reads their near-duplicate (valid)',
    () => {
      const api = apiOf(REPO_ROOT);
      expect(noDuplicateConcept.check(api).map(formatFinding)).toEqual([]);
      expect(
        reportOk(REPO_ROOT, [noDuplicateConcept], SOURCES).findings.map(formatFinding),
      ).toEqual([]);
      const items = publicExports(api);
      const labels = items.map(labelOf);
      expect(items.length).toBeGreaterThan(REPOSITORY_FLOOR);
      const dirs = new Set(items.map(({ packageDir }) => packageDir));
      expect(REPOSITORY_DIRS.filter((dir) => !dirs.has(dir))).toEqual([]);
      const named = ['schema:Issue', 'schema:StandardIssue', 'core:SleepOptions', 'lint:Severity'];
      expect(named.filter((label) => !labels.includes(label))).toEqual([]);
      expect(labels).not.toContain('lint:RuleLevel');
      expect(candidatesOf(api, ['schema:Issue', 'schema:StandardIssue'])).toEqual([true, true]);
      expect(exportOf(api, 'schema:Issue').inDeclaringPackage).toBe(true);
      expect(exportOf(api, 'kit:Issue').inDeclaringPackage).toBe(false);
      expect(labels.indexOf('schema:Issue')).toBeLessThan(labels.indexOf('kit:Issue'));
    },
    CHECK_TIMEOUT_MS,
  );

  it('[NDC-10] the rule is registered once with the runner (valid)', () => {
    expect(noDuplicateConcept.id).toBe(NO_DUPLICATE_CONCEPT_RULE);
    expect(API_RULES.filter((rule) => rule === noDuplicateConcept)).toHaveLength(1);
  });

  it.each(KEY_ROWS)(
    '[NDC-11] one name under several keys: $title',
    (row) => {
      expect(outcomeOf(row)).toEqual(expectedOf(row));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NDC-12] a type that carries a mirrors tag is found by the rule and hidden by the runner (valid)',
    () => {
      const root = createFixtureRoot({
        alpha: pkg([
          CHANNEL_INTERFACE,
          '/** @mirrors keyv */',
          `export interface KvOptions ${OPTIONS_BODY}`,
        ]),
      });
      expect(check(root, noDuplicateConcept)).toEqual([]);
      const raw = noDuplicateConcept.check(apiOf(root));
      expect(raw.map(binding)).toEqual([bound('alpha', 'KvOptions')]);
      expect(raw.map(({ name }) => name)).toEqual(['KvOptions']);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(ACCESSOR_ROWS)(
    '[NDC-13] accessors and computed keys: $title',
    (row) => {
      expect(outcomeOf(row)).toEqual(expectedOf(row));
    },
    CHECK_TIMEOUT_MS,
  );

  it('[NDC-14] a constant set to notImplemented, the RED form of a function, is no second name for it', () => {
    const stub = 'export function notImplemented(): never { throw new Error(); }';
    const load = 'export const load: () => string = notImplemented;';
    expect(check(createFixtureRoot({ alpha: pkg([stub, load]) }), noDuplicateConcept)).toEqual([]);
  });
});
