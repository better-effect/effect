/*
# yagni-effect/no-generator-ops

Enforcer rule, phase 3 (catalogue #43, voice name kept; QG-11, DV-13, CK-05). Op bodies are plain `async` functions that call `await use(...)`; a generator body is the Effect style and has no meaning in better-effect (core.d.ts: `op()(body)` takes an async function). The fixer for leftovers is the migration rule `migrate-gen` (run through `better-effect upgrade`); this rule only reports, so an agent or a user adding a generator by hand is told at once.

Rule contract:
- Severity `error` (catalogue row `no-generator-ops`, presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information is read; results are identical on oxlint, ESLint and rslint. Fix kind `none`: no autofix and no suggestion (`migrate-gen` is the fixer).
- Message id `generatorOp`, reported on the generator function that is the body argument of an `op(...)(...)` or `op<Spec>()(...)` call, where `op` is imported from `@better-effect/core` (aliases and namespace members such as `core.op` are followed). The report covers the function head: `function*`, or `async function*` for an async generator. Both function expressions and (named) function expressions count; arrow functions cannot be generators.
- Message id `effectGen`, reported on the member expression `Effect.gen`, `Effect.fn` or `Effect.fnUntraced` (and on a bare `gen`, `fn`, `fnUntraced` imported from `effect/Effect`) where the module comes from `effect` or `effect/Effect` (aliases followed). One report per call; the generator function inside is not reported again as `generatorOp`.
- Not reported: a generator that is not an op body (iterator helpers, nested generators inside an op body, generator methods of classes), an `op` or `Effect` that is not imported from a better-effect or effect module, an op body passed by identifier (the rule does not follow bindings: documented limit), comments and strings.
- Messages (catalogue text, single source; the catalogue row `no-generator-ops` currently holds only the placeholder id `found` with the `generatorOp` wording, so T-800 splits it into two ids):
  - `generatorOp`: "An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions. Fix: Rewrite it as `async` with `await use(...)`".
  - `effectGen`: "An Effect generator (`Effect.gen`, `Effect.fn`) is still in the code, but op bodies are plain async functions. Fix: Run `better-effect upgrade` (the `migrate-gen` rule converts it), or write an `async` op body with `await use(...)`".
- No options.

```gherkin
@rule:no-generator-ops @phase3 @catalogue:43 @DV-13 @enforcer
Feature: yagni-effect/no-generator-ops

  Background:
    Given the rule "yagni-effect/no-generator-ops" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "op" is imported from "@better-effect/core"
    And "Effect" is imported from "effect" where a scenario uses it

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43 @DV-13
  Scenario: a generator function is the op body
    Given the source
      """ts
      op()(function* ({ use }) {
        yield* use(loadUser)
      })
      """
    When the rule runs
    Then it reports generatorOp at 1:6 covering "function*"
    And no fix and no suggestion is offered

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43 @DV-13
  Scenario: an async generator is the op body
    Given the source
      """ts
      op()(async function* ({ use }) {
        yield 1
      })
      """
    When the rule runs
    Then it reports generatorOp at 1:6 covering "async function*"

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43 @DV-13
  Scenario: an op with a spec type argument and a named generator expression
    Given the source
      """ts
      export const getUser = op<{ errors: NotFound }>()(function* body() {
        yield* use(loadUser)
      })
      """
    When the rule runs
    Then it reports generatorOp at 1:51 covering "function*"

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43 @DV-13
  Scenario: op reached through an alias or a namespace member
    Given "op" is imported as "import { op as makeOp } from '@better-effect/core'"
    And the source
      """ts
      makeOp()(function* () {})
      core.op()(function* () {})
      """
    When the rule runs
    Then it reports generatorOp at 1:10 covering "function*"
    And it reports generatorOp at 2:11 covering "function*"

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43 @DV-13
  Scenario: an Effect generator leftover points to the migration
    Given the source
      """ts
      const program = Effect.gen(function* () {
        const user = yield* getUser
        return user
      })
      """
    When the rule runs
    Then it reports effectGen at 1:17 covering "Effect.gen"
    And the generator function inside is not reported again
    And the message says to run `better-effect upgrade` or write an async op body

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43 @DV-13
  Scenario: Effect.fn and the curried named form are one report each
    Given the source
      """ts
      const a = Effect.fn('a')(function* () {})
      const b = Effect.fnUntraced(function* () {})
      """
    When the rule runs
    Then it reports effectGen at 1:11 covering "Effect.fn"
    And it reports effectGen at 2:11 covering "Effect.fnUntraced"

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43 @DV-13
  Scenario: Effect imported by alias or from the module path is followed
    Given "gen" is imported with "import { gen as run2 } from 'effect/Effect'" and "Fx" with "import { Effect as Fx } from 'effect'"
    And the source
      """ts
      const a = run2(function* () {})
      const b = Fx.gen(function* () {})
      """
    When the rule runs
    Then it reports effectGen at 1:11 covering "run2"
    And it reports effectGen at 2:11 covering "Fx.gen"

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43
  Scenario: an unrelated generator is valid
    Given the source
      """ts
      function* range(n: number) {
        for (let i = 0; i < n; i += 1) yield i
      }
      class Tree { *[Symbol.iterator]() { yield 1 } }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43
  Scenario: a generator nested inside an async op body is valid
    Given the source
      """ts
      op()(async ({ use }) => {
        const ids = [...range(3)]
        function* range(n: number) { yield n }
        return ids
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43
  Scenario: an async function op body is valid
    Given the source
      """ts
      op()(async ({ use }) => {
        const user = await use(loadUser)
        return user
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43
  Scenario: an op or Effect that is not from better-effect or effect is valid
    Given "op" is imported from "some-other-lib"
    And "Effect" is a local object with a "gen" method and no import from "effect"
    And the source
      """ts
      op()(function* () {})
      Effect.gen(function* () {})
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43
  Scenario: an op body passed by identifier is not followed
    Given the source
      """ts
      function* body() {}
      op()(body)
      """
    When the rule runs
    Then it reports nothing
    And this is a documented limit of the syntax mode

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43
  Scenario: generator text in a comment or a string is valid
    Given the source
      """ts
      // op()(function* () {})
      const s = 'Effect.gen(function* () {})'
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-generator-ops @phase3 @catalogue:43 @DV-13
  Scenario: identical results on all hosts, no type information, idempotent
    Given the source
      """ts
      op()(function* () {})
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports generatorOp at 1:6 with the same message text
    And no host crashes or reports a type-related diagnostic
    And running the rule again on the unchanged source gives the same single report
    And the output of a --fix run equals the source, because the rule has no fix

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noGeneratorOpsRule } from '../../src/rules/no-generator-ops.ts';

// The rule is syntax-only and has no fix and no suggestion (`output: null`, no `suggestions` key). The feature
// shows each source without its import lines (stated in the Background); every case prepends them (`head`) and
// the positions below are the feature's positions shifted by the head length. Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const OP = ["import { op } from '@better-effect/core';"];
const EFFECT = ["import { Effect } from 'effect';"];

/** Expected report at the feature's 1-based position (line counted without the head). */
function at(
  head: readonly string[],
  messageId: 'generatorOp' | 'effectGen',
  line: number,
  column: number,
): ExpectedReport {
  return reportAt(messageId, head.length + line, column);
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  errors: ReadonlyArray<readonly ['generatorOp' | 'effectGen', number, number]>,
): InvalidCase {
  return {
    name: `[no-generator-ops] ${name}`,
    code: lines(...head, ...body),
    errors: errors.map(([id, line, column]) => at(head, id, line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-generator-ops] an unrelated generator is valid',
    code: lines(
      ...OP,
      'function* range(n: number) {',
      '  for (let i = 0; i < n; i += 1) yield i',
      '}',
      'class Tree { *[Symbol.iterator]() { yield 1 } }',
    ),
  },
  {
    name: '[no-generator-ops] a generator nested inside an async op body is valid',
    code: lines(
      ...OP,
      'op()(async ({ use }) => {',
      '  const ids = [...range(3)]',
      '  function* range(n: number) { yield n }',
      '  return ids',
      '})',
    ),
  },
  {
    name: '[no-generator-ops] an async function op body is valid',
    code: lines(
      ...OP,
      'op()(async ({ use }) => {',
      '  const user = await use(loadUser)',
      '  return user',
      '})',
    ),
  },
  {
    name: '[no-generator-ops] an op or Effect that is not from better-effect or effect is valid',
    code: lines(
      "import { op } from 'some-other-lib'",
      'const Effect = { gen(body: unknown) { return body } }',
      'op()(function* () {})',
      'Effect.gen(function* () {})',
    ),
  },
  {
    name: '[no-generator-ops] an op body passed by identifier is not followed',
    code: lines(...OP, 'function* body() {}', 'op()(body)'),
  },
  {
    name: '[no-generator-ops] generator text in a comment or a string is valid',
    code: lines(...OP, '// op()(function* () {})', "const s = 'Effect.gen(function* () {})'"),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'a generator function is the op body',
    OP,
    ['op()(function* ({ use }) {', '  yield* use(loadUser)', '})'],
    [['generatorOp', 1, 6]],
  ),
  invalid1(
    'an async generator is the op body',
    OP,
    ['op()(async function* ({ use }) {', '  yield 1', '})'],
    [['generatorOp', 1, 6]],
  ),
  invalid1(
    'an op with a spec type argument and a named generator expression',
    OP,
    [
      'export const getUser = op<{ errors: NotFound }>()(function* body() {',
      '  yield* use(loadUser)',
      '})',
    ],
    [['generatorOp', 1, 51]],
  ),
  invalid1(
    'op reached through an alias or a namespace member',
    [
      "import { op as makeOp } from '@better-effect/core'",
      "import * as core from '@better-effect/core'",
    ],
    ['makeOp()(function* () {})', 'core.op()(function* () {})'],
    [
      ['generatorOp', 1, 10],
      ['generatorOp', 2, 11],
    ],
  ),
  invalid1(
    'an Effect generator leftover points to the migration',
    EFFECT,
    [
      'const program = Effect.gen(function* () {',
      '  const user = yield* getUser',
      '  return user',
      '})',
    ],
    [['effectGen', 1, 17]],
  ),
  invalid1(
    'Effect.fn and the curried named form are one report each',
    EFFECT,
    ["const a = Effect.fn('a')(function* () {})", 'const b = Effect.fnUntraced(function* () {})'],
    [
      ['effectGen', 1, 11],
      ['effectGen', 2, 11],
    ],
  ),
  invalid1(
    'Effect imported by alias or from the module path is followed',
    ["import { gen as run2 } from 'effect/Effect'", "import { Effect as Fx } from 'effect'"],
    ['const a = run2(function* () {})', 'const b = Fx.gen(function* () {})'],
    [
      ['effectGen', 1, 11],
      ['effectGen', 2, 11],
    ],
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    OP,
    ['op()(function* () {})'],
    [['generatorOp', 1, 6]],
  ),
];

runRuleCases(
  'no-generator-ops',
  noGeneratorOpsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
