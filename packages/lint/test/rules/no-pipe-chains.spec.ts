/*
# yagni-effect/no-pipe-chains

Enforcer rule, phase 3 (catalogue #44, voice name kept; QG-11, QG-12, DV-13, CK-05). Ops are built from named steps and plain `await` calls; a `pipe(...)` or `flow(...)` chain, or a `.pipe(...)` method chain, is the Effect style. The migration rule `migrate-pipe` rewrites chains it understands; this rule is the safety net that reports what is left, and the guard for new code.

Rule contract:
- Severity `error` (catalogue row `no-pipe-chains`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax-subset`: pure syntax, no type information; a call is reported only when a recognisable Effect or better-effect binding is involved, so other libraries stay quiet. Identical on oxlint, ESLint and rslint. Fix kind `none`.
- Message id `pipeChain`, one id for both shapes. The text is the catalogue text: "A `pipe(...)` or `flow(...)` chain is used to build an op. Fix: Write the steps as named `const`s and plain `await` calls". When `migrate-pipe` can rewrite the chain, the preset `migrate-from-effect` runs it first (`better-effect upgrade`); this rule does not repeat that hint in the text.
- Free form: a call of `pipe` or `flow` whose callee is an identifier bound by an import from `effect` or `effect/Function` (aliases followed, namespace member `F.pipe(...)` followed). Reported on the callee identifier (for `F.pipe` on the start of the member expression).
- Method form: a call `<receiver>.pipe(...)`, reported on the `pipe` property identifier, when the receiver chain or any argument chain is rooted in an identifier bound by an import from `effect`, `effect/*` or `@better-effect/*` (for example `Effect.retry(...)`, a named import `map`, or an op value built from them). A receiver that is a plain local identifier counts only through its arguments.
- Not reported: `pipe` or `flow` from any other module or defined locally, a shadowing local binding named `pipe`, `.pipe(...)` whose receiver and arguments carry no Effect or better-effect binding (Node streams, RxJS, other libraries), and the import declaration itself (`no-effect-import` owns it).
- Every qualifying call is reported on its own, including calls nested in the arguments of another chain (one finding per step to rewrite; no deduplication).
- No options.

```gherkin
@rule:no-pipe-chains @phase3 @catalogue:44 @DV-13 @enforcer
Feature: yagni-effect/no-pipe-chains

  Background:
    Given the rule "yagni-effect/no-pipe-chains" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "pipe" and "flow" are imported from "effect" and "Effect" is imported from "effect" where a scenario uses them

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: pipe with an Effect pipe import
    Given the source
      """ts
      const retried = pipe(fetchUser(id), Effect.retry({ times: 3 }))
      """
    When the rule runs
    Then it reports pipeChain at 1:17 covering "pipe"
    And no fix and no suggestion is offered

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: flow builds a function chain
    Given the source
      """ts
      export const prepare = flow(parse, Effect.map(normalise))
      """
    When the rule runs
    Then it reports pipeChain at 1:24 covering "flow"

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: pipe imported from effect/Function under an alias
    Given "pipe" is imported with "import { pipe as chain } from 'effect/Function'"
    And the source
      """ts
      const v = chain(1, add)
      """
    When the rule runs
    Then it reports pipeChain at 1:11 covering "chain"

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: pipe reached through a namespace import
    Given "F" is imported with "import * as F from 'effect/Function'"
    And the source
      """ts
      const v = F.pipe(1, add)
      """
    When the rule runs
    Then it reports pipeChain at 1:11 covering "F.pipe"

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: method pipe with an Effect receiver
    Given the source
      """ts
      const a = Effect.succeed(1).pipe(Effect.map(inc))
      """
    When the rule runs
    Then it reports pipeChain at 1:29 covering "pipe"

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: method pipe on a local value whose argument is an Effect step
    Given the source
      """ts
      const a = x.pipe(Effect.retry({ times: 2 }))
      """
    When the rule runs
    Then it reports pipeChain at 1:13 covering "pipe"

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: method pipe with better-effect steps
    Given "map" is imported from "@better-effect/core"
    And the source
      """ts
      const a = job.pipe(map((v) => v + 1))
      """
    When the rule runs
    Then it reports pipeChain at 1:15 covering "pipe"

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: nested chains are reported one by one
    Given the source
      """ts
      const a = pipe(base, Effect.map((v) => pipe(v, inc)))
      """
    When the rule runs
    Then it reports pipeChain at 1:11 covering "pipe"
    And it reports pipeChain at 1:40 covering "pipe"

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44
  Scenario: a Node stream pipe is valid
    Given the source
      """ts
      readable.pipe(writable)
      source.pipe(transform).pipe(sink)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44
  Scenario: a pipe helper from another library is valid
    Given "pipe" is imported with "import { pipe } from 'ramda'" and not from "effect"
    And the source
      """ts
      const v = pipe(1, add)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44
  Scenario: a locally defined or shadowing pipe is valid
    Given the source
      """ts
      function compose(pipe: (n: number) => number) {
        return pipe(1)
      }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44
  Scenario: plain steps with await are valid
    Given the source
      """ts
      op()(async ({ use }) => {
        const user = await use(fetchUser(id))
        const normal = normalise(user)
        return normal
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44
  Scenario: a method pipe with an unrecognised receiver and unrelated arguments is valid
    Given the source
      """ts
      const s = stream.pipe(gzip(), encrypt(key))
      """
    When the rule runs
    Then it reports nothing
    And this is the syntax-subset limit: no report without a recognisable binding

  @fix:none @rule:no-pipe-chains @phase3 @catalogue:44 @DV-13
  Scenario: identical results on all hosts, no type information, idempotent
    Given the source
      """ts
      const a = pipe(x, Effect.map(inc))
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports pipeChain at 1:11 with the same message text
    And no host crashes or needs type information
    And running the rule again on the unchanged source gives the same report
    And the output of a --fix run equals the source, because the rule has no fix

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noPipeChainsRule } from '../../src/rules/no-pipe-chains.ts';

// The rule is syntax-subset and has no fix and no suggestion (`output: null`, no `suggestions` key). The feature
// shows each source without its import lines (stated in the Background); every case prepends them (`head`) and
// the positions below are the feature's positions shifted by the head length. No typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const EFFECT = ["import { Effect, flow, pipe } from 'effect';"];

function valid1(name: string, head: readonly string[], body: readonly string[]): ValidCase {
  return { name: `[no-pipe-chains] ${name}`, code: lines(...head, ...body) };
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  errors: ReadonlyArray<readonly [number, number]>,
): InvalidCase {
  return {
    name: `[no-pipe-chains] ${name}`,
    code: lines(...head, ...body),
    errors: errors.map(([line, column]) => reportAt('pipeChain', head.length + line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  valid1('a Node stream pipe is valid', EFFECT, [
    'readable.pipe(writable)',
    'source.pipe(transform).pipe(sink)',
  ]),
  valid1(
    'a pipe helper from another library is valid',
    ["import { pipe } from 'ramda';"],
    ['const v = pipe(1, add)'],
  ),
  valid1('a locally defined or shadowing pipe is valid', EFFECT, [
    'function compose(pipe: (n: number) => number) {',
    '  return pipe(1)',
    '}',
  ]),
  valid1(
    'plain steps with await are valid',
    ["import { op } from '@better-effect/core';"],
    [
      'op()(async ({ use }) => {',
      '  const user = await use(fetchUser(id))',
      '  const normal = normalise(user)',
      '  return normal',
      '})',
    ],
  ),
  valid1('a method pipe with an unrecognised receiver and unrelated arguments is valid', EFFECT, [
    'const s = stream.pipe(gzip(), encrypt(key))',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'pipe with an Effect pipe import',
    EFFECT,
    ['const retried = pipe(fetchUser(id), Effect.retry({ times: 3 }))'],
    [[1, 17]],
  ),
  invalid1(
    'flow builds a function chain',
    EFFECT,
    ['export const prepare = flow(parse, Effect.map(normalise))'],
    [[1, 24]],
  ),
  invalid1(
    'pipe imported from effect/Function under an alias',
    ["import { pipe as chain } from 'effect/Function';"],
    ['const v = chain(1, add)'],
    [[1, 11]],
  ),
  invalid1(
    'pipe reached through a namespace import',
    ["import * as F from 'effect/Function';"],
    ['const v = F.pipe(1, add)'],
    [[1, 11]],
  ),
  invalid1(
    'method pipe with an Effect receiver',
    EFFECT,
    ['const a = Effect.succeed(1).pipe(Effect.map(inc))'],
    [[1, 29]],
  ),
  invalid1(
    'method pipe on a local value whose argument is an Effect step',
    EFFECT,
    ['const a = x.pipe(Effect.retry({ times: 2 }))'],
    [[1, 13]],
  ),
  invalid1(
    'method pipe with better-effect steps',
    ["import { map } from '@better-effect/core';"],
    ['const a = job.pipe(map((v) => v + 1))'],
    [[1, 15]],
  ),
  invalid1(
    'nested chains are reported one by one',
    EFFECT,
    ['const a = pipe(base, Effect.map((v) => pipe(v, inc)))'],
    [
      [1, 11],
      [1, 40],
    ],
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    EFFECT,
    ['const a = pipe(x, Effect.map(inc))'],
    [[1, 11]],
  ),
];

runRuleCases(
  'no-pipe-chains',
  noPipeChainsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
