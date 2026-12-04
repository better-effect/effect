import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnannotatedFactoryRule } from '../../src/rules/no-unannotated-factory.ts';

// The rule never autofixes (`output: null`); the one editor suggestion `addSatisfies` is asserted per report
// (the `suggestions` key is omitted when the feature says none is offered). The feature shows each source without
// imports (stated in the Background): every case prepends a head and the positions below are the feature's
// positions shifted by the head length. Each expected report names the text it covers; `invalid1` checks that text
// at the position, so a wrong column fails at load. Syntax only, so no typed table. The harness adds no
// idempotency case for suggestions, so the second-pass scenario is a valid case with the suggested output.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-unannotated-factory';

const DECLS = [
  'type Pool = unknown;',
  'type Repo = unknown;',
  'type Cache = unknown;',
  'type Users = unknown;',
  'type Orders = unknown;',
  'declare function makePool(...args: unknown[]): Pool;',
  'declare function makeRepo(...args: unknown[]): Repo;',
  'declare function makeCache(...args: unknown[]): Cache;',
  'declare function makeUsers(...args: unknown[]): Users;',
  'declare function makeOrders(...args: unknown[]): Orders;',
  'declare function makeMailer(...args: unknown[]): unknown;',
  'declare function makeQueue(...args: unknown[]): unknown;',
  'declare function makeClock(...args: unknown[]): unknown;',
  'declare function makeMeta(...args: unknown[]): unknown;',
  'declare function makeConfig(...args: unknown[]): unknown;',
  'declare function makeExtra(...args: unknown[]): unknown;',
];
const WIRE = "import { wire } from '@better-effect/wire';";
const FACTORIES = "import type { Factories } from '@better-effect/wire';";
const PLAIN = [WIRE, ...DECLS];
const WITH_FACTORIES = [WIRE, FACTORIES, ...DECLS];

/** One expected report: position in the feature source, covered text, optional suggestion output body. */
type Hit = readonly [line: number, column: number, covering: string, fixed?: readonly string[]];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering, fixed]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    return {
      messageId: 'unannotatedFactory',
      line: head.length + line,
      column,
      ...(fixed === undefined
        ? {}
        : { suggestions: [{ messageId: 'addSatisfies', output: lines(...head, ...fixed) }] }),
    };
  });
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
  options?: unknown[],
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
    ...(options === undefined ? {} : { options }),
  };
}

function valid1(name: string, head: readonly string[], body: readonly string[]): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const appDeps = 'type AppDeps = { db: Pool; repo: Repo }';
const repoMap = ['  db: () => makePool(),', '  repo: ({ db }) => makeRepo(db),'];

const valid: ValidCase[] = [
  valid1('a type argument, a satisfies clause or an as clause anchors the map', WITH_FACTORIES, [
    'wire<AppDeps>({ db: () => makePool(), repo: ({ db }) => makeRepo(db) })',
    'wire({ db: () => makePool(), repo: ({ db }) => makeRepo(db) } satisfies Factories<AppDeps>)',
    'wire({ db: () => makePool(), repo: ({ db }) => makeRepo(db) } as Factories<AppDeps>)',
  ]),
  valid1(
    'an annotated, unused or missing first parameter is valid',
    [...PLAIN, 'type AppDeps = { db: Pool; repo: Repo };'],
    [
      'wire({',
      '  db: () => makePool(),',
      '  repo: ({ db }: AppDeps) => makeRepo(db),',
      '  mailer: (deps: AppDeps) => makeMailer(deps.repo),',
      '  clock: (_deps) => makeClock(),',
      '  meta: ({}) => makeMeta(),',
      '  cfg: (_, { signal }) => makeConfig(signal),',
      '})',
    ],
  ),
  valid1(
    'a map that is not an object literal is not checked',
    [...PLAIN, 'type AppDeps = { db: Pool };'],
    [
      'const factories = { db: () => makePool(), repo: ({ db }) => makeRepo(db) }',
      'wire(factories)',
      'wire({ ...factories, extra: () => makeExtra() })',
    ],
  ),
  valid1(
    'a wire function of another library is valid',
    ["import { wire } from 'some-di-lib';", ...DECLS],
    ['wire({', ...repoMap, '})'],
  ),
  valid1('applying the suggestion makes a second pass clean', WITH_FACTORIES, [
    'type AppDeps = { db: Pool; users: Users }',
    'wire({',
    '  db: () => makePool(),',
    '  users: ({ db }) => makeUsers(db),',
    '} satisfies Factories<AppDeps>)',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a factory destructures its deps without a type',
    PLAIN,
    ['wire({', ...repoMap, '})'],
    [[3, 10, '{ db }']],
  ),
  invalid1(
    'with AppDeps declared and Factories imported the suggestion appends satisfies',
    WITH_FACTORIES,
    [appDeps, 'wire({', ...repoMap, '})'],
    [[4, 10, '{ db }', [appDeps, 'wire({', ...repoMap, '} satisfies Factories<AppDeps>)']]],
  ),
  invalid1(
    'an interface named AppDeps also enables the suggestion',
    WITH_FACTORIES,
    [
      'interface AppDeps {',
      '  db: Pool',
      '  cache: Cache',
      '}',
      'export const deps = wire({ db: () => makePool(), cache: (d) => makeCache(d.db) })',
    ],
    [
      [
        5,
        58,
        'd',
        [
          'interface AppDeps {',
          '  db: Pool',
          '  cache: Cache',
          '}',
          'export const deps = wire({ db: () => makePool(), cache: (d) => makeCache(d.db) } satisfies Factories<AppDeps>)',
        ],
      ],
    ],
  ),
  invalid1(
    'AppDeps exists but Factories is not imported, report only',
    PLAIN,
    [appDeps, 'wire({', ...repoMap, '})'],
    [[4, 10, '{ db }']],
  ),
  invalid1(
    'Factories is imported but no AppDeps type exists, report only',
    WITH_FACTORIES,
    ['wire({', ...repoMap, '})'],
    [[3, 10, '{ db }']],
  ),
  invalid1(
    'the depsTypeName option names another deps type',
    WITH_FACTORIES,
    ['type Services = { db: Pool; repo: Repo }', 'wire({', ...repoMap, '})'],
    [
      [
        4,
        10,
        '{ db }',
        [
          'type Services = { db: Pool; repo: Repo }',
          'wire({',
          ...repoMap,
          '} satisfies Factories<Services>)',
        ],
      ],
    ],
    [{ depsTypeName: 'Services' }],
  ),
  invalid1(
    'every unannotated factory of the map is reported',
    PLAIN,
    [
      'wire({',
      '  db: () => makePool(),',
      '  repo: ({ db }) => makeRepo(db),',
      '  mailer: (deps) => makeMailer(deps.repo),',
      '  queue: async function ({ db }) { return makeQueue(db) },',
      '})',
    ],
    [
      [3, 10, '{ db }'],
      [4, 12, 'deps'],
      [5, 26, '{ db }'],
    ],
  ),
  invalid1(
    'a method shorthand factory is checked like an arrow factory',
    PLAIN,
    [
      'wire({',
      '  db: () => makePool(),',
      '  async repo({ db }) {',
      '    return makeRepo(db)',
      '  },',
      '})',
    ],
    [[3, 14, '{ db }']],
  ),
  invalid1(
    'wire reached through an alias is followed',
    ["import { wire as build } from '@better-effect/wire';", ...DECLS],
    ['build({', ...repoMap, '})'],
    [[3, 10, '{ db }']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    WITH_FACTORIES,
    [
      'type AppDeps = { db: Pool; orders: Orders }',
      'wire({',
      '  db: () => makePool(),',
      '  orders: ({ db }) => makeOrders(db),',
      '})',
    ],
    [
      [
        4,
        12,
        '{ db }',
        [
          'type AppDeps = { db: Pool; orders: Orders }',
          'wire({',
          '  db: () => makePool(),',
          '  orders: ({ db }) => makeOrders(db),',
          '} satisfies Factories<AppDeps>)',
        ],
      ],
    ],
  ),
];

runRuleCases(NAME, noUnannotatedFactoryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unannotated-factory options', () => {
  it('[no-unannotated-factory] accepts no option and a deps type name', () => {
    expect(acceptsOptions(NAME, noUnannotatedFactoryRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnannotatedFactoryRule, [{ depsTypeName: 'Services' }])).toBe(
      true,
    );
  });
  it('[no-unannotated-factory] rejects a number, an empty string and an unknown key', () => {
    expect(acceptsOptions(NAME, noUnannotatedFactoryRule, [{ depsTypeName: 7 }])).toBe(false);
    expect(acceptsOptions(NAME, noUnannotatedFactoryRule, [{ depsTypeName: '' }])).toBe(false);
    expect(acceptsOptions(NAME, noUnannotatedFactoryRule, [{ typeName: 'X' }])).toBe(false);
  });
});
