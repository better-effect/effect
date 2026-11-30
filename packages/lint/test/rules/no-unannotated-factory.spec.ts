/*
# @better-effect/no-unannotated-factory

Enforcer rule, backlog batch D (plan row #18, QG-10 guarantee G2, S-wire-02, Q-API-wire-01; task T-952). `wire({ ... })` builds the dependency object from a map of factories; a factory reads the dependencies built before it through its first parameter. The compiler infers the dependency type of a chain of unannotated factories only with effort and, when it fails, prints a long type error far from the cause. Giving the map one anchor type (`satisfies Factories<AppDeps>`, or `wire<AppDeps>(...)`) fixes inference for the whole map. The rule replaces the long error with the one-line remedy.

Rule contract:
- Severity `error` (catalogue row `no-unannotated-factory`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `suggestion`: the type name `AppDeps` is a placeholder that must exist, so a person confirms.
- Message id `unannotatedFactory`, reported on the first parameter of the factory (the destructuring pattern or the identifier, not the whole function). Text (catalogue): "A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain. Fix: Add `satisfies Factories<AppDeps>` to the map". The fix text is static; with a custom `depsTypeName` it still names `AppDeps` as the example.
- Recognised call: `wire(map)` where `wire` is imported from `@better-effect/wire` (aliases and namespace members followed), with no type arguments, and whose first argument IS an object literal (a map wrapped in `satisfies` or `as`, an identifier or a call result is not an object literal and is not checked). Each property is a factory when its value is an arrow function, a function expression, or the property is a method shorthand. Spread elements and other values are skipped.
- A factory is flagged when its first parameter has no type annotation and is used: an object pattern with at least one property, or an identifier that is read in the body. An unused identifier (`_deps`), an empty pattern, no parameter, and a parameter with any annotation are not flagged. Only the first parameter counts (the second is the factory context).
- Suggestion id `addSatisfies`, text: what "The map has no type that anchors inference of its factories", fix "Add `satisfies Factories<AppDeps>` after the map". It inserts ` satisfies Factories<<depsTypeName>>` directly after the closing brace of the object literal, and is offered only when both hold: a `type` alias or `interface` named `depsTypeName` is declared in the file, and `Factories` is imported as a type from `@better-effect/wire` (`import type { Factories }` or `import { type Factories }`, an alias is used under its local name). Otherwise the report has no suggestion (the output would not compile). Every report of the same map offers the same suggestion.
- Options: `{ depsTypeName?: string }`, default constant `DEFAULT_DEPS_TYPE_NAME = 'AppDeps'`. A non-empty string; no other keys.
- Not reported: `wire<AppDeps>({...})`, a map with `satisfies` or `as`, annotated first parameters, factories that take no parameter, `wire` of another library.

```gherkin
@rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32 @enforcer
Feature: @better-effect/no-unannotated-factory

  Background:
    Given the rule "@better-effect/no-unannotated-factory" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "wire" is imported from "@better-effect/wire"

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a factory destructures its deps without a type
    Given the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:10 covering "{ db }"
    And the report has no suggestions
    And the file declares no "AppDeps" and imports no "Factories", so a suggestion would not compile

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: with AppDeps declared and Factories imported the suggestion appends satisfies
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      type AppDeps = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 4:10 covering "{ db }"
    And applying suggestion addSatisfies gives
      """ts
      type AppDeps = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      } satisfies Factories<AppDeps>)
      """

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: an interface named AppDeps also enables the suggestion
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      interface AppDeps {
        db: Pool
        cache: Cache
      }
      export const deps = wire({ db: () => makePool(), cache: (d) => makeCache(d.db) })
      """
    When the rule runs
    Then it reports unannotatedFactory at 5:58 covering "d"
    And applying suggestion addSatisfies gives
      """ts
      interface AppDeps {
        db: Pool
        cache: Cache
      }
      export const deps = wire({ db: () => makePool(), cache: (d) => makeCache(d.db) } satisfies Factories<AppDeps>)
      """

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: AppDeps exists but Factories is not imported, report only
    Given the source
      """ts
      type AppDeps = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 4:10 covering "{ db }"
    And the report has no suggestions

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: Factories is imported but no AppDeps type exists, report only
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:10 covering "{ db }"
    And the report has no suggestions

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: the depsTypeName option names another deps type
    Given the rule option { depsTypeName: 'Services' }
    And "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      type Services = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 4:10 covering "{ db }"
    And applying suggestion addSatisfies gives
      """ts
      type Services = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      } satisfies Factories<Services>)
      """

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: every unannotated factory of the map is reported
    Given the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
        mailer: (deps) => makeMailer(deps.repo),
        queue: async function ({ db }) { return makeQueue(db) },
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:10 covering "{ db }"
    And it reports unannotatedFactory at 4:12 covering "deps"
    And it reports unannotatedFactory at 5:26 covering "{ db }"

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a method shorthand factory is checked like an arrow factory
    Given the source
      """ts
      wire({
        db: () => makePool(),
        async repo({ db }) {
          return makeRepo(db)
        },
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:14 covering "{ db }"

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a type argument, a satisfies clause or an as clause anchors the map
    Given the source
      """ts
      wire<AppDeps>({ db: () => makePool(), repo: ({ db }) => makeRepo(db) })
      wire({ db: () => makePool(), repo: ({ db }) => makeRepo(db) } satisfies Factories<AppDeps>)
      wire({ db: () => makePool(), repo: ({ db }) => makeRepo(db) } as Factories<AppDeps>)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: an annotated, unused or missing first parameter is valid
    Given the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }: AppDeps) => makeRepo(db),
        mailer: (deps: AppDeps) => makeMailer(deps.repo),
        clock: (_deps) => makeClock(),
        meta: ({}) => makeMeta(),
        cfg: (_, { signal }) => makeConfig(signal),
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a map that is not an object literal is not checked
    Given the source
      """ts
      const factories = { db: () => makePool(), repo: ({ db }) => makeRepo(db) }
      wire(factories)
      wire({ ...factories, extra: () => makeExtra() })
      """
    When the rule runs
    Then it reports nothing
    And the identifier "factories" is not an object literal at the call, and a spread element is skipped

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: wire reached through an alias is followed
    Given "wire" is imported as "build" from "@better-effect/wire"
    And the source
      """ts
      build({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:10 covering "{ db }"

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a wire function of another library is valid
    Given "wire" is imported from "some-di-lib"
    And the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { depsTypeName: 7 }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And the empty string and the unknown key { typeName: 'X' } are rejected the same way

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: applying the suggestion makes a second pass clean
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      type AppDeps = { db: Pool; users: Users }
      wire({
        db: () => makePool(),
        users: ({ db }) => makeUsers(db),
      })
      """
    When the rule runs and suggestion addSatisfies is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: identical reports on all hosts, no type information
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      type AppDeps = { db: Pool; orders: Orders }
      wire({
        db: () => makePool(),
        orders: ({ db }) => makeOrders(db),
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports unannotatedFactory at 4:12 covering "{ db }" with the same message text
    And hosts that apply suggestions offer addSatisfies with the same output
    And no host crashes or needs type information
```

Unit tests are generated from this BDD description.
*/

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
