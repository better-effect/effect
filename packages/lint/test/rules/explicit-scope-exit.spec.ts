/*
# yagni-effect/explicit-scope-exit

Enforcer rule, phase 3 (catalogue A4 new, DL-28; DV-05, CC-19, QG-00, QG-11). `scope(fn, options?)` decides what happens to children that are still running when the body returns: `onExit: 'abort'` aborts them and then waits (the default, like Effect), `onExit: 'join'` waits for them. The default is the same as Effect's, but better-effect makes every scope STATE it, so nobody (agent or human) relies on a silent default. The migration rule `migrate-concurrency` already writes `onExit: 'abort'` for migrated forks; this rule keeps new code honest.

Status of the API: `scope` and its options are core wave B (REPLAN-core T-643..T-645); `@better-effect/core` wave A does not export it yet. The rule is syntax only and works on `scope(fn, opts)` regardless; spec fixtures are text only.

Rule contract:
- Severity `error` (DV-05 and CC-19 say "error"). Ruling needed: the catalogue row `explicit-scope-exit` in packages/lint/src/catalogue/rows.ts currently says `warn`, fix `none` and a placeholder text; T-808 changes it to `error`, fix `suggestion`, and the two texts below (see Findings in T-807). Presets: `recommended`, `strict`, `migrate-from-effect`. Mode `syntax`: no type information, identical on oxlint, ESLint and rslint.
- Message id `missingOnExit`, reported on the whole `scope(...)` call expression (start at the callee). Text: "A `scope` call does not state `onExit`, so how it ends its children is a silent default. Fix: Pass `{ onExit: 'abort' }` (aborts children still running, then waits, like Effect) or `{ onExit: 'join' }` (waits for them)".
- Recognised call: callee is `scope` imported from `@better-effect/core` (aliases and namespace members such as `core.scope` followed).
- Reported when the call has no second argument, or the second argument is an object literal that has no `onExit` property (identifier or string key) and no spread element. Not reported: a second argument that is not an object literal (identifier, call, conditional: the rule cannot know), an object literal with a spread (may hold `onExit`), an object literal that has the key `onExit` with any value (a wrong value is a type error, not this rule's job).
- Suggestions, in this order: `addOnExitAbort` (`onExit: 'abort'`), then `addOnExitJoin` (`onExit: 'join'`). No autofix: choosing abort or join changes behaviour, so the user or agent decides.
- Suggestion text: no second argument: insert `, { onExit: '<mode>' }` directly after the first argument (before a trailing comma when present). Object literal without the key: insert `onExit: '<mode>'` as the FIRST property, single-line objects as `onExit: '<mode>', ` after `{ `, multi-line objects as a new line with the indentation of the first existing property and a trailing comma; an empty object `{}` becomes `{ onExit: '<mode>' }`.
- A call with no arguments at all (`scope()`) is reported without suggestions (no body to attach to).
- No options.

```gherkin
@rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05 @CC-19 @enforcer
Feature: yagni-effect/explicit-scope-exit

  Background:
    Given the rule "yagni-effect/explicit-scope-exit" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "scope" is imported from "@better-effect/core"

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05 @CC-19
  Scenario: scope without options
    Given the source
      """ts
      await scope(async (s) => {
        s.spawn(refresh)
      })
      """
    When the rule runs
    Then it reports missingOnExit at 1:7 covering "scope("
    And two suggestions are offered, addOnExitAbort first and addOnExitJoin second
    And applying addOnExitAbort gives
      """ts
      await scope(async (s) => {
        s.spawn(refresh)
      }, { onExit: 'abort' })
      """
    And applying addOnExitJoin gives
      """ts
      await scope(async (s) => {
        s.spawn(refresh)
      }, { onExit: 'join' })
      """
    And no autofix is applied by --fix

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05 @CC-19
  Scenario: a one-line body keeps the call on one line
    Given the source
      """ts
      const r = await scope(async (s) => s.spawn(job))
      """
    When the rule runs
    Then it reports missingOnExit at 1:17 covering "scope("
    And applying addOnExitAbort gives
      """ts
      const r = await scope(async (s) => s.spawn(job), { onExit: 'abort' })
      """

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05 @CC-19
  Scenario: a trailing comma after the first argument is kept
    Given the source
      """ts
      await scope(
        body,
      )
      """
    When the rule runs
    Then it reports missingOnExit at 1:7 covering "scope("
    And applying addOnExitJoin gives
      """ts
      await scope(
        body, { onExit: 'join' },
      )
      """

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05 @CC-19
  Scenario: an options literal with other keys gets onExit first
    Given the source
      """ts
      await scope(body, { abandonAfter: 5_000 })
      """
    When the rule runs
    Then it reports missingOnExit at 1:7 covering "scope("
    And applying addOnExitAbort gives
      """ts
      await scope(body, { onExit: 'abort', abandonAfter: 5_000 })
      """

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05 @CC-19
  Scenario: a multi-line options literal gets a new first line with the same indentation
    Given the source
      """ts
      await scope(body, {
        abandonAfter: 5_000,
      })
      """
    When the rule runs
    Then it reports missingOnExit at 1:7 covering "scope("
    And applying addOnExitJoin gives
      """ts
      await scope(body, {
        onExit: 'join',
        abandonAfter: 5_000,
      })
      """

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05 @CC-19
  Scenario: an empty options literal is filled in
    Given the source
      """ts
      await scope(body, {})
      """
    When the rule runs
    Then it reports missingOnExit at 1:7 covering "scope("
    And applying addOnExitAbort gives
      """ts
      await scope(body, { onExit: 'abort' })
      """

  @fix:none @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05 @CC-19
  Scenario: scope called without arguments is reported without suggestions
    Given the source
      """ts
      await scope()
      """
    When the rule runs
    Then it reports missingOnExit at 1:7 covering "scope("
    And no suggestion is offered

  @fix:none @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05
  Scenario: onExit already stated is valid
    Given the source
      """ts
      await scope(body, { onExit: 'abort' })
      await scope(body, { abandonAfter: 1_000, onExit: 'join' })
      await scope(body, { 'onExit': 'abort' })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05
  Scenario: an options identifier or other expression is valid, the rule cannot know
    Given the source
      """ts
      await scope(body, options)
      await scope(body, pick())
      await scope(body, { ...base })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-scope-exit @phase3 @catalogue:A4
  Scenario: an onExit value that is not a known mode is left to the compiler
    Given the source
      """ts
      await scope(body, { onExit: mode })
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05
  Scenario: scope reached through an alias or a namespace member
    Given "scope" is imported as "import { scope as nursery } from '@better-effect/core'"
    And the source
      """ts
      await nursery(body)
      await core.scope(body)
      """
    When the rule runs
    Then it reports missingOnExit at 1:7 covering "nursery("
    And it reports missingOnExit at 2:7 covering "core.scope("

  @fix:none @rule:explicit-scope-exit @phase3 @catalogue:A4
  Scenario: a scope function from another library is valid
    Given "scope" is imported from "some-other-lib"
    And the source
      """ts
      await scope(body)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-scope-exit @phase3 @catalogue:A4
  Scenario: a local function or method named scope is valid
    Given the source
      """ts
      function scope(fn: () => void) { fn() }
      scope(() => {})
      registry.scope(() => {})
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05
  Scenario: applying a suggestion makes a second pass clean
    Given the source
      """ts
      await scope(body)
      """
    When the rule runs and addOnExitAbort is applied
    And the rule runs again on the output "await scope(body, { onExit: 'abort' })"
    Then the second run reports nothing

  @fix:suggest @rule:explicit-scope-exit @phase3 @catalogue:A4 @DV-05
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      await scope(body)
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports missingOnExit at 1:7 covering "scope(" with the same message text
    And hosts that apply suggestions offer addOnExitAbort and addOnExitJoin with the same text and order
    And no host crashes or needs type information

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { explicitScopeExitRule } from '../../src/rules/explicit-scope-exit.ts';

// The rule has no autofix (`output: null`): the fixes are the two editor suggestions `addOnExitAbort` (first)
// and `addOnExitJoin` (second), whose outputs are checked per report. The feature shows each source without its
// import line (stated in the Background); every case prepends it (`head`) and the positions below are the
// feature's positions shifted by the head length. Where the feature shows the output of one suggestion only, the
// other is that output with the mode word swapped. The call without arguments is reported without suggestions
// (the `suggestions` key is omitted). Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = ["import { scope } from '@better-effect/core';"];

type Mode = 'abort' | 'join';

function swap(output: string, shown: Mode): string {
  const other: Mode = shown === 'abort' ? 'join' : 'abort';
  return output.replace(`onExit: '${shown}'`, `onExit: '${other}'`);
}

/** Expected `missingOnExit` report at the feature's position with both suggestions (outputs given without head). */
function missing(
  head: readonly string[],
  line: number,
  column: number,
  output: readonly string[],
  shown: Mode = 'abort',
): ExpectedReport {
  const text = lines(...head, ...output);
  const abort = shown === 'abort' ? text : swap(text, shown);
  const join = shown === 'join' ? text : swap(text, shown);
  return {
    messageId: 'missingOnExit',
    line: head.length + line,
    column,
    suggestions: [
      { messageId: 'addOnExitAbort', output: abort },
      { messageId: 'addOnExitJoin', output: join },
    ],
  };
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  errors: readonly ExpectedReport[],
): InvalidCase {
  return {
    name: `[explicit-scope-exit] ${name}`,
    code: lines(...head, ...body),
    errors,
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[explicit-scope-exit] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('onExit already stated is valid', [
    "await scope(body, { onExit: 'abort' })",
    "await scope(body, { abandonAfter: 1_000, onExit: 'join' })",
    "await scope(body, { 'onExit': 'abort' })",
  ]),
  valid1('an options identifier or other expression is valid, the rule cannot know', [
    'await scope(body, options)',
    'await scope(body, pick())',
    'await scope(body, { ...base })',
  ]),
  valid1('an onExit value that is not a known mode is left to the compiler', [
    'await scope(body, { onExit: mode })',
  ]),
  valid1(
    'a scope function from another library is valid',
    ['await scope(body)'],
    ["import { scope } from 'some-other-lib';"],
  ),
  valid1(
    'a local function or method named scope is valid',
    ['function scope(fn: () => void) { fn() }', 'scope(() => {})', 'registry.scope(() => {})'],
    [],
  ),
  valid1('applying a suggestion makes a second pass clean', [
    "await scope(body, { onExit: 'abort' })",
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'scope without options',
    HEAD,
    ['await scope(async (s) => {', '  s.spawn(refresh)', '})'],
    [
      missing(HEAD, 1, 7, [
        'await scope(async (s) => {',
        '  s.spawn(refresh)',
        "}, { onExit: 'abort' })",
      ]),
    ],
  ),
  invalid1(
    'a one-line body keeps the call on one line',
    HEAD,
    ['const r = await scope(async (s) => s.spawn(job))'],
    [
      missing(HEAD, 1, 17, [
        "const r = await scope(async (s) => s.spawn(job), { onExit: 'abort' })",
      ]),
    ],
  ),
  invalid1(
    'a trailing comma after the first argument is kept',
    HEAD,
    ['await scope(', '  body,', ')'],
    [missing(HEAD, 1, 7, ['await scope(', "  body, { onExit: 'join' },", ')'], 'join')],
  ),
  invalid1(
    'an options literal with other keys gets onExit first',
    HEAD,
    ['await scope(body, { abandonAfter: 5_000 })'],
    [missing(HEAD, 1, 7, ["await scope(body, { onExit: 'abort', abandonAfter: 5_000 })"])],
  ),
  invalid1(
    'a multi-line options literal gets a new first line with the same indentation',
    HEAD,
    ['await scope(body, {', '  abandonAfter: 5_000,', '})'],
    [
      missing(
        HEAD,
        1,
        7,
        ['await scope(body, {', "  onExit: 'join',", '  abandonAfter: 5_000,', '})'],
        'join',
      ),
    ],
  ),
  invalid1(
    'an empty options literal is filled in',
    HEAD,
    ['await scope(body, {})'],
    [missing(HEAD, 1, 7, ["await scope(body, { onExit: 'abort' })"])],
  ),
  invalid1(
    'scope called without arguments is reported without suggestions',
    HEAD,
    ['await scope()'],
    [{ messageId: 'missingOnExit', line: HEAD.length + 1, column: 7 }],
  ),
  invalid1(
    'scope reached through an alias or a namespace member',
    [
      "import { scope as nursery } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
    ],
    ['await nursery(body)', 'await core.scope(body)'],
    [
      missing(
        [
          "import { scope as nursery } from '@better-effect/core';",
          "import * as core from '@better-effect/core';",
        ],
        1,
        7,
        ["await nursery(body, { onExit: 'abort' })", 'await core.scope(body)'],
      ),
      missing(
        [
          "import { scope as nursery } from '@better-effect/core';",
          "import * as core from '@better-effect/core';",
        ],
        2,
        7,
        ['await nursery(body)', "await core.scope(body, { onExit: 'abort' })"],
      ),
    ],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    HEAD,
    ['await scope(body)'],
    [missing(HEAD, 1, 7, ["await scope(body, { onExit: 'abort' })"])],
  ),
];

runRuleCases(
  'explicit-scope-exit',
  explicitScopeExitRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
