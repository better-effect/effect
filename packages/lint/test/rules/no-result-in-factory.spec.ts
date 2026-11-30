/*
# @better-effect/no-result-in-factory

Enforcer rule, backlog batch D (plan row #19, QG-10 guarantee G2, S-wire-04, DL-32; task T-954; flagged by LB-19 / Q-LT-14). A `wire` factory returns the dependency itself: the value that `wire` stores under the key and hands to every op. A factory that returns `ok(pool)` or `err(failure)` stores the `Result` wrapper as the dependency, so the first op that calls a method on it fails at run time with a confusing message far from the cause. A typed build failure is raised through the factory context (`fail`, DL-32: build failures are typed), not by returning a `Result`.

Open question (Q-LT-14, LB-19, DECISIONS-PENDING): the plan text of row #19 says "a `Result` or an op". Our `wire` lets a factory return an `Op` (the `FactoryResult` type in `packages/wire/src/wire.ts`; a returned op yields the dependency and may carry a typed build failure, Q-RP-02, DECISIONS #41). So this rule flags only a returned core `ok(...)` / `err(...)` call and never an op, until the wire spec settles; a decision then changes a default, not the rule. The catalogue row text (`what` mentions an op, `fix` says "throw") predates DL-32 and is replaced by the contract below (T-991 copies it).

Rule contract:
- Severity `error` (catalogue row `no-result-in-factory`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax-subset`: no type information, identical on oxlint, ESLint and rslint; only the direct call forms below are recognised. Fix kind `none`: the right remedy (a plain value, `fail`, or an op) depends on intent.
- Message id `resultInFactory`, reported on the returned call expression (start at the callee `ok` / `err`). Text: see the T-1138 item below.
- Recognised factory: a property of the object-literal first argument of `wire(...)` (`wire` from `@better-effect/wire`, aliases and namespace members followed) whose value is an arrow function, a function expression or a method shorthand. Spread elements and non-function values are skipped; a map that is not an object literal at the call is not checked.
- T-1138 (H7, T-1100 merged): a `Result` is now one plain union read by `kind` (`ok`, `failure`, `defect`, `aborted`), so a returned object literal in that shape is a `Result` too. A returned object literal (parentheses ignored) with a non-computed `kind` property (identifier or string key) whose value is the string literal `'ok'`, `'failure'`, `'defect'` or `'aborted'` is reported like an `ok(...)` / `err(...)` call, at the start of the object literal. An object with another `kind` value, a `kind` that is not a string literal, no `kind`, or the old `{ ok: true }` shape is plain data and is not reported. Text: "A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself. Fix: Return the value, or raise a typed failure through the factory context `fail`".
- Recognised return: the factory's arrow expression body, or the argument of a `return` statement that belongs to the factory itself (not to a function nested in it), when that expression (parentheses ignored) is a call of `ok` or `err` imported from `@better-effect/core` (aliases and namespace members followed, for example `core.ok(...)`). `async` factories are the same. One report per returned call.
- Not reported: `fail(...)` of the factory context (`return fail(e)`), a returned value or op, `ok` / `err` of another library or a local function of that name, an `ok(...)` that is not returned (`const r = ok(1)`), a call returned by a function nested in the factory (a callback), forms that wrap the call (`Promise.resolve(ok(x))`, a conditional expression, `await ok(x)`): only the direct form is recognised.
- No options.

```gherkin
@rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19 @enforcer
Feature: @better-effect/no-result-in-factory

  Background:
    Given the rule "@better-effect/no-result-in-factory" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "wire" is imported from "@better-effect/wire"
    And "ok" and "err" are imported from "@better-effect/core"

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: an arrow factory returns ok
    Given the source
      """ts
      wire({
        db: () => ok(makePool()),
      })
      """
    When the rule runs
    Then it reports resultInFactory at 2:13 covering "ok(makePool())"
    And the report has no suggestions

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: a factory returns err on one path and a value on another
    Given the source
      """ts
      wire({
        repo: ({ db }) => {
          if (!db) return err(new Missing())
          return makeRepo(db)
        },
      })
      """
    When the rule runs
    Then it reports resultInFactory at 3:21 covering "err(new Missing())"
    And the value return on line 4 is not reported

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: every returned Result of the same factory is reported
    Given the source
      """ts
      wire({
        cfg: async () => {
          const raw = await readConfig()
          if (raw === undefined) return err(new NoConfig())
          return ok(parse(raw))
        },
      })
      """
    When the rule runs
    Then it reports resultInFactory at 4:35 covering "err(new NoConfig())"
    And it reports resultInFactory at 5:12 covering "ok(parse(raw))"

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: a method shorthand and a function expression factory are checked
    Given the source
      """ts
      wire({
        a() {
          return ok(1)
        },
        b: function () {
          return err(new Broken())
        },
      })
      """
    When the rule runs
    Then it reports resultInFactory at 3:12 covering "ok(1)"
    And it reports resultInFactory at 6:12 covering "err(new Broken())"

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: ok reached through an alias or a namespace member is followed
    Given "ok" is imported as "success" from "@better-effect/core"
    And "core" is imported as a namespace from "@better-effect/core"
    And the source
      """ts
      wire({
        a: () => success(makeA()),
        b: () => core.err(new Broken()),
      })
      """
    When the rule runs
    Then it reports resultInFactory at 2:12 covering "success(makeA())"
    And it reports resultInFactory at 3:12 covering "core.err(new Broken())"

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: a typed build failure raised through the factory context is valid
    Given the source
      """ts
      wire({
        db: (_, { fail }) => fail(new Missing()),
        repo: (_, { fail }) => {
          return fail(new Broken())
        },
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: returning a plain value or an op is valid while Q-LT-14 is open
    Given the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
        mailer: () => buildMailerOp(),
      })
      """
    When the rule runs
    Then it reports nothing
    And returning an op is not flagged because the wire spec lets a factory return an op

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: an ok of another library is valid
    Given "ok" is imported from "some-result-lib"
    And the source
      """ts
      wire({
        db: () => ok(makePool()),
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: an ok that is not the returned expression is valid
    Given the source
      """ts
      wire({
        db: () => {
          const seed = ok(1)
          const all = [1, 2].map((n) => ok(n))
          return makePool(seed, all)
        },
      })
      """
    When the rule runs
    Then it reports nothing
    And the arrow callback of map returns from a nested function, not from the factory

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: wrapped forms are not recognised
    Given the source
      """ts
      wire({
        a: () => Promise.resolve(ok(1)),
        b: () => (ready ? ok(1) : makeB()),
      })
      """
    When the rule runs
    Then it reports nothing
    And only the direct call form is recognised by this syntax-subset rule

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: a Result returned outside a wire map is valid
    Given the source
      """ts
      const build = () => ok(makePool())
      wire(build)
      other({ db: () => ok(1) })
      """
    When the rule runs
    Then it reports nothing
    And "build" is not an object literal at the wire call and "other" is not wire

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: a wire function of another library is valid
    Given "wire" is imported from "some-di-lib"
    And the source
      """ts
      wire({
        db: () => err(new Broken()),
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-62 @Q-LT-14
  Scenario: an arrow factory returns an object literal in the ok shape
    Given the source
      """ts
      wire({
        db: () => ({ kind: 'ok', value: makePool() }),
      })
      """
    When the rule runs
    Then it reports resultInFactory at 2:14 covering "{ kind: 'ok', value: makePool() }"
    And the report has no suggestions

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-62 @Q-LT-14
  Scenario: returned object literals of the failure, defect and aborted shapes are reported
    Given the source
      """ts
      wire({
        a: () => {
          return { kind: 'failure', error: new Broken() }
        },
        b: () => ({ 'kind': 'defect', defect: 1 }),
        c: () => ({ kind: 'aborted', reason: 1 }),
      })
      """
    When the rule runs
    Then it reports resultInFactory at 3:12 covering "{ kind: 'failure', error: new Broken() }"
    And it reports resultInFactory at 5:13 covering "{ 'kind': 'defect', defect: 1 }"
    And it reports resultInFactory at 6:13 covering "{ kind: 'aborted', reason: 1 }"

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-62 @Q-LT-14
  Scenario: the old ok-flag literal and other kind values are plain data
    Given the source
      """ts
      wire({
        a: () => ({ ok: true, value: makePool() }),
        b: () => ({ kind: 'pending' }),
        c: () => ({ kind: makeKind(), value: 1 }),
        d: () => ({ value: 1 }),
        e: () => ({ ['kind']: 'ok' }),
      })
      """
    When the rule runs
    Then it reports nothing
    And a computed key is not a plain `kind` property

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-62 @Q-LT-14
  Scenario: a kind-shaped object that is not the returned expression is valid
    Given the source
      """ts
      wire({
        db: () => {
          const probe = { kind: 'ok', value: 1 }
          const all = [1].map((n) => ({ kind: 'ok', value: n }))
          return makePool(probe, all)
        },
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: the same report on a second run of the same source
    Given the source
      """ts
      wire({
        queue: () => ok(makeQueue()),
      })
      """
    When the rule runs twice on the same source
    Then both runs report resultInFactory at 2:16 covering "ok(makeQueue())"
    And no fix or suggestion is offered in either run

  @fix:none @rule:no-result-in-factory @phase3 @catalogue:19 @DL-32 @⚑LB-19
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      wire({
        store: () => err(new NoStore()),
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports resultInFactory at 2:16 covering "err(new NoStore())" with the same message text
    And no host crashes or needs type information
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noResultInFactoryRule } from '../../src/rules/no-result-in-factory.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends a head and the positions below are the feature's positions
// shifted by the head length. The valid form of the typed build failure is `(_, { fail }) => fail(...)`, the
// factory context being the second parameter (BDD Findings of T-954). Each expected report names the text it
// covers; `invalid1` checks that text at the position, so a wrong column fails at load. Syntax only.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-result-in-factory';

const DECLS = [
  'declare function makePool(...args: unknown[]): unknown;',
  'declare function makeRepo(...args: unknown[]): unknown;',
  'declare function makeA(): unknown;',
  'declare function makeB(): unknown;',
  'declare function makeQueue(): unknown;',
  'declare function buildMailerOp(): unknown;',
  'declare function readConfig(): Promise<string | undefined>;',
  'declare function parse(raw: string): unknown;',
  'declare const ready: boolean;',
  'declare function other(map: unknown): void;',
  'declare class Missing {}',
  'declare class NoConfig {}',
  'declare class Broken {}',
  'declare class NoStore {}',
  'declare function makeKind(): string;',
];
const WIRE = "import { wire } from '@better-effect/wire';";
const HEAD = [WIRE, "import { ok, err } from '@better-effect/core';", ...DECLS];

/** One expected report: position in the feature source and covered text. */
type Hit = readonly [line: number, column: number, covering: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    return { messageId: 'resultInFactory', line: head.length + line, column };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('a typed build failure raised through the factory context is valid', [
    'wire({',
    '  db: (_, { fail }) => fail(new Missing()),',
    '  repo: (_, { fail }) => {',
    '    return fail(new Broken())',
    '  },',
    '})',
  ]),
  valid1('returning a plain value or an op is valid while Q-LT-14 is open', [
    'wire({',
    '  db: () => makePool(),',
    '  repo: ({ db }) => makeRepo(db),',
    '  mailer: () => buildMailerOp(),',
    '})',
  ]),
  valid1(
    'an ok of another library is valid',
    ['wire({', '  db: () => ok(makePool()),', '})'],
    [WIRE, "import { ok } from 'some-result-lib';", ...DECLS],
  ),
  valid1('an ok that is not the returned expression is valid', [
    'wire({',
    '  db: () => {',
    '    const seed = ok(1)',
    '    const all = [1, 2].map((n) => ok(n))',
    '    return makePool(seed, all)',
    '  },',
    '})',
  ]),
  valid1('wrapped forms are not recognised', [
    'wire({',
    '  a: () => Promise.resolve(ok(1)),',
    '  b: () => (ready ? ok(1) : makeB()),',
    '})',
  ]),
  valid1('a Result returned outside a wire map is valid', [
    'const build = () => ok(makePool())',
    'wire(build)',
    'other({ db: () => ok(1) })',
  ]),
  valid1('the old ok-flag literal and other kind values are plain data', [
    'wire({',
    '  a: () => ({ ok: true, value: makePool() }),',
    "  b: () => ({ kind: 'pending' }),",
    '  c: () => ({ kind: makeKind(), value: 1 }),',
    '  d: () => ({ value: 1 }),',
    "  e: () => ({ ['kind']: 'ok' }),",
    '})',
  ]),
  valid1('a kind-shaped object that is not the returned expression is valid', [
    'wire({',
    '  db: () => {',
    "    const probe = { kind: 'ok', value: 1 }",
    "    const all = [1].map((n) => ({ kind: 'ok', value: n }))",
    '    return makePool(probe, all)',
    '  },',
    '})',
  ]),
  valid1(
    'a wire function of another library is valid',
    ['wire({', '  db: () => err(new Broken()),', '})'],
    ["import { wire } from 'some-di-lib';", "import { err } from '@better-effect/core';", ...DECLS],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'an arrow factory returns ok',
    ['wire({', '  db: () => ok(makePool()),', '})'],
    [[2, 13, 'ok(makePool())']],
  ),
  invalid1(
    'a factory returns err on one path and a value on another',
    [
      'wire({',
      '  repo: ({ db }) => {',
      '    if (!db) return err(new Missing())',
      '    return makeRepo(db)',
      '  },',
      '})',
    ],
    [[3, 21, 'err(new Missing())']],
  ),
  invalid1(
    'every returned Result of the same factory is reported',
    [
      'wire({',
      '  cfg: async () => {',
      '    const raw = await readConfig()',
      '    if (raw === undefined) return err(new NoConfig())',
      '    return ok(parse(raw))',
      '  },',
      '})',
    ],
    [
      [4, 35, 'err(new NoConfig())'],
      [5, 12, 'ok(parse(raw))'],
    ],
  ),
  invalid1(
    'a method shorthand and a function expression factory are checked',
    [
      'wire({',
      '  a() {',
      '    return ok(1)',
      '  },',
      '  b: function () {',
      '    return err(new Broken())',
      '  },',
      '})',
    ],
    [
      [3, 12, 'ok(1)'],
      [6, 12, 'err(new Broken())'],
    ],
  ),
  invalid1(
    'ok reached through an alias or a namespace member is followed',
    ['wire({', '  a: () => success(makeA()),', '  b: () => core.err(new Broken()),', '})'],
    [
      [2, 12, 'success(makeA())'],
      [3, 12, 'core.err(new Broken())'],
    ],
    [
      WIRE,
      "import { ok as success } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
      ...DECLS,
    ],
  ),
  invalid1(
    'an arrow factory returns an object literal in the ok shape',
    ['wire({', "  db: () => ({ kind: 'ok', value: makePool() }),", '})'],
    [[2, 14, "{ kind: 'ok', value: makePool() }"]],
  ),
  invalid1(
    'returned object literals of the failure, defect and aborted shapes are reported',
    [
      'wire({',
      '  a: () => {',
      "    return { kind: 'failure', error: new Broken() }",
      '  },',
      "  b: () => ({ 'kind': 'defect', defect: 1 }),",
      "  c: () => ({ kind: 'aborted', reason: 1 }),",
      '})',
    ],
    [
      [3, 12, "{ kind: 'failure', error: new Broken() }"],
      [5, 13, "{ 'kind': 'defect', defect: 1 }"],
      [6, 13, "{ kind: 'aborted', reason: 1 }"],
    ],
  ),
  invalid1(
    'the same report on a second run of the same source',
    ['wire({', '  queue: () => ok(makeQueue()),', '})'],
    [[2, 16, 'ok(makeQueue())']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['wire({', '  store: () => err(new NoStore()),', '})'],
    [[2, 16, 'err(new NoStore())']],
  ),
];

runRuleCases(NAME, noResultInFactoryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-result-in-factory options', () => {
  it('[no-result-in-factory] takes no options', () => {
    expect(acceptsOptions(NAME, noResultInFactoryRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noResultInFactoryRule, [{ any: true }])).toBe(false);
  });
});
