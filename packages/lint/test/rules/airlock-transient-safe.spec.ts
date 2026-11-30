/*
# yagni-effect/airlock-transient-safe

Enforcer rule, phase 3 (catalogue #48; QG-10 guarantee G7, CC-17, DV-14, Q-P3-09). An airlock lists the errors it may retry on its own in `transient: [...]` (CC-17: transient retry is ON by default for that list, with jittered backoff). Repeating a call is only safe when the call has no side effect that the first attempt may already have caused. The rule forces a written justification next to every entry, so nobody adds a non-repeat-safe error without saying why.

Status of the API (read this first): in core wave A, `AirlockOptions` has only `classify` (packages/core/src/airlock.ts). The `transient` option, the default retry and the removal of transient errors from the op's error type arrive with core wave B (REPLAN-core T-652..T-654). Every scenario below is written against the documented future shape `airlock({ classify, transient: [ErrorClass, ...] })` from G3 CC-17. The rule is pure syntax on an object literal property, so it can be built and tested now, and it stays dormant until core wave B ships the option: migrated airlocks carry no `transient` key (REPLAN-tooling §C-AIR), so the rule finds nothing in them, and it guards the moment a user or agent adds one. Spec fixtures that mention `transient` are text only (RuleTester does not type-check them).

Rule contract:
- Severity `error` (catalogue row `airlock-transient-safe`, presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `none` (a justification cannot be invented).
- Scope: the first argument of a call whose callee is `airlock`, imported from `@better-effect/core` (aliases and namespace members followed), when that argument is an object literal with a property named `transient` (identifier or string key, not computed). Objects passed to other functions are never examined.
- Message id `transientUnjustified`, reported on each array element that has no justification comment. Text: "`transient` lists an error that is not known to be safe to repeat, so a retry could repeat a side effect. Fix: Justify it in a comment next to the entry, or remove it from `transient`" (catalogue wording; the row holds it today under the placeholder id `found`, T-806 splits the ids).
- Message id `transientNotLiteral`, reported on the `transient` value when it is not an array literal (identifier, call, member access, conditional; a shorthand property `{ transient }` too), and on a spread element inside an array literal. Text: "`transient` is not a literal list, so the rule cannot check each error. Fix: Write the errors out in an array literal, each with a justification comment". A wrapper `as const` or `satisfies` around an array literal is looked through.
- Justification comment: a line comment or a block comment on the same line as the element whose text starts with the marker `safe:` followed by non-blank text. It belongs to the element it touches: a leading comment directly before the element (only whitespace between), or a trailing comment directly after the element and its optional comma with no other token between. A comment on another line, a marker with no text after it, and a different marker do not count. The marker is case sensitive. Block-comment samples are not written out in this file (the generated spec header cannot contain a block-comment closer); the spec agent adds the block-comment cases from this paragraph: a block comment with the marker directly before or after the element counts exactly like a line comment.
- Option `marker` (string, exported default constant `DEFAULT_SAFE_MARKER = 'safe:'`): the required comment prefix; a custom value replaces the default.
- Valid without comment: `transient: []` (the migrated default) and an airlock without a `transient` property.

```gherkin
@rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14 @CC-17 @enforcer
Feature: yagni-effect/airlock-transient-safe

  Background:
    Given the rule "yagni-effect/airlock-transient-safe" is enabled at severity error
    And the file under lint is "src/airlocks/pg.ts"
    And the host is any of oxlint, ESLint or rslint
    And "airlock" is imported from "@better-effect/core"
    And the airlock option "transient" is a documented option of core wave B, not yet in core wave A

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: a transient error without a comment
    Given the source
      """ts
      export const pg = airlock({
        classify,
        transient: [ConnectionLost],
      })
      """
    When the rule runs
    Then it reports transientUnjustified at 3:15 covering "ConnectionLost"
    And no fix and no suggestion is offered

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: only the unjustified entries are reported
    Given the source
      """ts
      export const dynamo = airlock({
        classify,
        transient: [
          Throttled, // safe: GetItem and Query are read-only
          Timeout,
          ServerBusy, // safe: the request carries an idempotency token
        ],
      })
      """
    When the rule runs
    Then it reports transientUnjustified at 5:5 covering "Timeout"
    And it reports nothing else

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: a trailing line comment with the marker and text justifies the entry
    Given the source
      """ts
      export const pg = airlock({ classify, transient: [
        ConnectionLost, // safe: the statement never started on a lost connection
      ] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: one trailing comment justifies only the element it touches
    Given the source
      """ts
      export const pg = airlock({ classify, transient: [A, B] // safe: both are read-only
      })
      """
    When the rule runs
    Then it reports transientUnjustified at 1:51 covering "A"
    And it does not report B

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: a comment on another line does not count
    Given the source
      """ts
      export const pg = airlock({
        classify,
        transient: [
          // safe: read-only
          ConnectionLost,
        ],
      })
      """
    When the rule runs
    Then it reports transientUnjustified at 5:5 covering "ConnectionLost"

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: a marker without text or with a different marker does not count
    Given the source
      """ts
      export const pg = airlock({
        classify,
        transient: [
          A, // safe:
          B, // ok: read-only
          C, // Safe: read-only
        ],
      })
      """
    When the rule runs
    Then it reports transientUnjustified at 4:5 covering "A"
    And it reports transientUnjustified at 5:5 covering "B"
    And it reports transientUnjustified at 6:5 covering "C"

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: an empty transient list is valid
    Given the source
      """ts
      export const aws = airlock({ classify, transient: [] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: an airlock without a transient property is valid (core wave A shape)
    Given the source
      """ts
      export const aws = airlock({ classify })
      """
    When the rule runs
    Then it reports nothing
    And this is the shape every migrated airlock has, so the rule is dormant after a migration

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: a transient value that is not an array literal
    Given the source
      """ts
      export const pg = airlock({ classify, transient: retryable })
      """
    When the rule runs
    Then it reports transientNotLiteral at 1:50 covering "retryable"

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: a shorthand transient property is not a literal list
    Given the source
      """ts
      export const pg = airlock({ classify, transient })
      """
    When the rule runs
    Then it reports transientNotLiteral at 1:39 covering "transient"

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: a spread element inside the list is not a literal entry
    Given the source
      """ts
      export const pg = airlock({
        classify,
        transient: [...common], // safe: shared list
      })
      """
    When the rule runs
    Then it reports transientNotLiteral at 3:15 covering "...common"

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: as const around a literal list is looked through
    Given the source
      """ts
      export const pg = airlock({ classify, transient: [A] as const })
      """
    When the rule runs
    Then it reports transientUnjustified at 1:51 covering "A"

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: an object that is not an airlock argument is valid
    Given the source
      """ts
      export const settings = defineSettings({ transient: [Throttled] })
      const plain = { transient: [A, B] }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: an airlock from another library is valid
    Given "airlock" is imported from "some-other-lib"
    And the source
      """ts
      export const x = airlock({ classify, transient: [A] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: an airlock imported under an alias is followed
    Given "airlock" is imported as "import { airlock as gate } from '@better-effect/core'"
    And the source
      """ts
      export const x = gate({ classify, transient: [A] })
      """
    When the rule runs
    Then it reports transientUnjustified at 1:47 covering "A"

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: the marker option replaces the default marker
    Given the rule option { marker: 'idempotent:' }
    And the source
      """ts
      export const pg = airlock({
        classify,
        transient: [
          A, // idempotent: read-only
          B, // safe: read-only
        ],
      })
      """
    When the rule runs
    Then it reports transientUnjustified at 5:5 covering "B"
    And it does not report A

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { marker: 42 }
    When the rule is configured
    Then the host reports a configuration error for the rule schema

  @fix:none @rule:airlock-transient-safe @phase3 @catalogue:48 @DV-14
  Scenario: identical results on all hosts, no type information, idempotent
    Given the source
      """ts
      export const pg = airlock({ classify, transient: [A] })
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports transientUnjustified at 1:51 covering "A" with the same message text
    And no host crashes or needs type information
    And running the rule again on the unchanged source gives the same report
    And the output of a --fix run equals the source, because the rule has no fix

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import {
  DEFAULT_SAFE_MARKER,
  airlockTransientSafeRule,
} from '../../src/rules/airlock-transient-safe.ts';

// The rule is syntax-only and has no fix and no suggestion (`output: null`, no `suggestions` key). The feature
// shows each source without its import line (stated in the Background); every case prepends it (`head`) and the
// positions below are the feature's positions shifted by the head length. The feature describes the block-comment
// justification only in prose (the header of this file cannot contain a block-comment closer), so those cases are
// written here with the comment delimiters built by concatenation; their positions are located in the source text.
// The option scenario runs through the ESLint `Linter` (`support/options.ts`). No typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const OPEN = '/' + '*';
const CLOSE = '*' + '/';
/** A block comment `OPEN text CLOSE`. */
const block = (text: string): string => `${OPEN} ${text} ${CLOSE}`;

const HEAD = ["import { airlock } from '@better-effect/core';"];

function valid1(
  name: string,
  body: readonly string[],
  options?: unknown[],
  head: readonly string[] = HEAD,
): ValidCase {
  return {
    name: `[airlock-transient-safe] ${name}`,
    code: lines(...head, ...body),
    ...(options === undefined ? {} : { options }),
  };
}

type Expect = readonly [
  id: 'transientUnjustified' | 'transientNotLiteral',
  line: number,
  column: number,
];

function invalid1(
  name: string,
  body: readonly string[],
  errors: readonly Expect[],
  options?: unknown[],
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[airlock-transient-safe] ${name}`,
    code: lines(...head, ...body),
    ...(options === undefined ? {} : { options }),
    errors: errors.map(([id, line, column]) => reportAt(id, head.length + line, column)),
    output: null,
  };
}

/** 1-based position of the `nth` (default first) occurrence of `needle` in the body (head not counted). */
function pos(body: readonly string[], needle: string, nth = 1): readonly [number, number] {
  let seen = 0;
  for (const [index, row] of body.entries()) {
    let from = 0;
    for (;;) {
      const found = row.indexOf(needle, from);
      if (found < 0) break;
      seen += 1;
      if (seen === nth) return [index + 1, found + 1];
      from = found + 1;
    }
  }
  throw new Error(`needle not found: ${needle}`);
}

/** Expectation for the entry `needle` of a block-comment body. */
function unjustified(body: readonly string[], needle: string, nth = 1): Expect {
  const [line, column] = pos(body, needle, nth);
  return ['transientUnjustified', line, column];
}

const blockLeading = [
  'export const pg = airlock({',
  '  classify,',
  `  transient: [${block('safe: read-only')} ConnectionLost],`,
  '})',
];
const blockTrailing = [
  'export const pg = airlock({',
  '  classify,',
  '  transient: [',
  `    ConnectionLost ${block('safe: the statement never started')},`,
  `    Timeout, ${block('safe: read-only')}`,
  '  ],',
  '})',
];
const blockNoText = [
  'export const pg = airlock({',
  '  classify,',
  `  transient: [A ${block('safe:')}],`,
  '})',
];
const blockOther = [
  'export const pg = airlock({',
  '  classify,',
  `  transient: [A ${block('ok: read-only')}],`,
  '})',
];
const blockFar = [
  'export const pg = airlock({',
  '  classify,',
  '  transient: [',
  `    ${block('safe: read-only')}`,
  '    ConnectionLost,',
  '  ],',
  '})',
];
const valid: ValidCase[] = [
  valid1('a trailing line comment with the marker and text justifies the entry', [
    'export const pg = airlock({ classify, transient: [',
    '  ConnectionLost, // safe: the statement never started on a lost connection',
    '] })',
  ]),
  valid1('an empty transient list is valid', [
    'export const aws = airlock({ classify, transient: [] })',
  ]),
  valid1('an airlock without a transient property is valid (core wave A shape)', [
    'export const aws = airlock({ classify })',
  ]),
  valid1('an object that is not an airlock argument is valid', [
    'export const settings = defineSettings({ transient: [Throttled] })',
    'const plain = { transient: [A, B] }',
  ]),
  valid1(
    'an airlock from another library is valid',
    ['export const x = airlock({ classify, transient: [A] })'],
    undefined,
    ["import { airlock } from 'some-other-lib';"],
  ),
  valid1(
    'a block comment with the marker directly before the element counts like a line comment',
    blockLeading,
  ),
  valid1(
    'a block comment with the marker directly after the element counts like a line comment',
    blockTrailing,
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a transient error without a comment',
    ['export const pg = airlock({', '  classify,', '  transient: [ConnectionLost],', '})'],
    [['transientUnjustified', 3, 15]],
  ),
  invalid1(
    'only the unjustified entries are reported',
    [
      'export const dynamo = airlock({',
      '  classify,',
      '  transient: [',
      '    Throttled, // safe: GetItem and Query are read-only',
      '    Timeout,',
      '    ServerBusy, // safe: the request carries an idempotency token',
      '  ],',
      '})',
    ],
    [['transientUnjustified', 5, 5]],
  ),
  invalid1(
    'one trailing comment justifies only the element it touches',
    ['export const pg = airlock({ classify, transient: [A, B] // safe: both are read-only', '})'],
    [['transientUnjustified', 1, 51]],
  ),
  invalid1(
    'a comment on another line does not count',
    [
      'export const pg = airlock({',
      '  classify,',
      '  transient: [',
      '    // safe: read-only',
      '    ConnectionLost,',
      '  ],',
      '})',
    ],
    [['transientUnjustified', 5, 5]],
  ),
  invalid1(
    'a marker without text or with a different marker does not count',
    [
      'export const pg = airlock({',
      '  classify,',
      '  transient: [',
      '    A, // safe:',
      '    B, // ok: read-only',
      '    C, // Safe: read-only',
      '  ],',
      '})',
    ],
    [
      ['transientUnjustified', 4, 5],
      ['transientUnjustified', 5, 5],
      ['transientUnjustified', 6, 5],
    ],
  ),
  invalid1(
    'a transient value that is not an array literal',
    ['export const pg = airlock({ classify, transient: retryable })'],
    [['transientNotLiteral', 1, 50]],
  ),
  invalid1(
    'a shorthand transient property is not a literal list',
    ['export const pg = airlock({ classify, transient })'],
    [['transientNotLiteral', 1, 39]],
  ),
  invalid1(
    'a spread element inside the list is not a literal entry',
    [
      'export const pg = airlock({',
      '  classify,',
      '  transient: [...common], // safe: shared list',
      '})',
    ],
    [['transientNotLiteral', 3, 15]],
  ),
  invalid1(
    'as const around a literal list is looked through',
    ['export const pg = airlock({ classify, transient: [A] as const })'],
    [['transientUnjustified', 1, 51]],
  ),
  invalid1(
    'an airlock imported under an alias is followed',
    ['export const x = gate({ classify, transient: [A] })'],
    [['transientUnjustified', 1, 47]],
    undefined,
    ["import { airlock as gate } from '@better-effect/core';"],
  ),
  invalid1(
    'the marker option replaces the default marker',
    [
      'export const pg = airlock({',
      '  classify,',
      '  transient: [',
      '    A, // idempotent: read-only',
      '    B, // safe: read-only',
      '  ],',
      '})',
    ],
    [['transientUnjustified', 5, 5]],
    [{ marker: 'idempotent:' }],
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    ['export const pg = airlock({ classify, transient: [A] })'],
    [['transientUnjustified', 1, 51]],
  ),
  // Block-comment cases of the "Justification comment" paragraph (prose in the feature, written here).
  invalid1('a block comment with the marker but no text does not count', blockNoText, [
    unjustified(blockNoText, 'A'),
  ]),
  invalid1('a block comment with a different marker does not count', blockOther, [
    unjustified(blockOther, 'A'),
  ]),
  invalid1('a block comment on another line does not count', blockFar, [
    unjustified(blockFar, 'ConnectionLost'),
  ]),
  invalid1(
    'a block comment with the marker justifies only its own element',
    [
      'export const pg = airlock({',
      '  classify,',
      '  transient: [',
      `    A, ${block('safe: read-only')}`,
      '    B,',
      '  ],',
      '})',
    ],
    [['transientUnjustified', 5, 5]],
  ),
];

runRuleCases(
  'airlock-transient-safe',
  airlockTransientSafeRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('airlock-transient-safe options', () => {
  it('[airlock-transient-safe] the exported default marker is the documented one', () => {
    expect(DEFAULT_SAFE_MARKER).toBe('safe:');
  });

  it('[airlock-transient-safe] a valid marker is accepted', () => {
    expect(
      acceptsOptions('airlock-transient-safe', airlockTransientSafeRule, [
        { marker: 'idempotent:' },
      ]),
    ).toBe(true);
  });

  it('[airlock-transient-safe] an invalid option value is rejected by the schema', () => {
    expect(
      acceptsOptions('airlock-transient-safe', airlockTransientSafeRule, [{ marker: 42 }]),
    ).toBe(false);
  });
});
