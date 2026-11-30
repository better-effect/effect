/*
# yagni-effect/airlock-transient-safe

Enforcer rule, phase 3 (catalogue #48; DL-54, DV-14, CC-17, Q-P3-09, Q-P3-19, recipes-plan RP-03/RP-04). An airlock lists the errors it may retry on its own in `transient: [...]`. A retry is only safe when the error says so itself and when it is not one statement of a lost transaction. Since H7 the rule no longer asks for a justification comment: it checks the class.

Rule contract (T-1131):
- Severity `error`. Mode `syntax-subset`: no type information; classes are resolved in the same file only; identical on oxlint, ESLint and rslint. Fix kind `none`.
- Scope: the first argument of a call whose callee is `airlock`, imported from `@better-effect/core` (aliases and namespace members followed), when that argument is an object literal with a property named `transient` (identifier or string key, not computed). Other objects are never examined.
- The `transient` value must be an array literal (an `as const` or `satisfies` wrapper is looked through). Otherwise `transientNotLiteral` on the value; a spread element inside the literal is `transientNotLiteral` on the spread.
- Flag check: an entry that is an identifier naming a class declared in the same file (class declaration, or a `const` bound to a class expression) must carry a member `transient` whose value is the literal `true` (written `readonly transient = true as const`, `as const` optional, instance or static). The check follows `extends` through same-file classes; a base that is not resolvable in the file counts as "may carry the flag". A missing flag, or a value other than `true`, is `transientUnjustified` on the entry.
- Silent entries: an identifier that is not declared in the file (imported), a member access such as `errors.Timeout`, any other expression, or a same-file binding that is not a class.
- Deadlock check: an entry whose name contains `Deadlock` or `Serialization` (case-insensitive), listed on a statement-level airlock, is `transientUnjustified` on the entry, even when its class carries the flag. Statement-level means the airlock call is invoked at once, `airlock({...})(wrapped)`, and `wrapped` contains no call of a function or method named `transaction`. A transaction-level airlock (the wrapped argument contains a `transaction(` call) and an airlock that is not invoked at once (the wrapped call is unknown) are silent for this check.
- `retry: false` in the same object literal switches the whole check off for that airlock: nothing repeats, so nothing is unsafe.
- The rule has no options. The justification-comment marker and its option are gone; a comment next to an entry never silences the report.
- One report per entry at most.

```gherkin
@rule:airlock-transient-safe @phase3 @catalogue:48 @DL-54 @DV-14 @enforcer
Feature: yagni-effect/airlock-transient-safe

  Background:
    Given the rule "yagni-effect/airlock-transient-safe" is enabled at severity error
    And the file under lint is "src/airlocks/pg.ts"
    And "airlock" is imported from "@better-effect/core"
    And the host is any of oxlint, ESLint or rslint
    And the shown sources omit that import line

  @fix:none
  Scenario: a listed class without the flag is reported
    Given the source
      """ts
      class ConnectionLost extends Error {}
      export const pg = airlock({ classify, transient: [ConnectionLost] })
      """
    When the rule runs
    Then it reports transientUnjustified on "ConnectionLost" in the list
    And no fix and no suggestion is offered

  @fix:none
  Scenario: a listed class with the flag is valid
    Given the source
      """ts
      class ConnectionLost extends Error {
        readonly transient = true as const
      }
      export const pg = airlock({ classify, transient: [ConnectionLost] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: the flag may be written without as const or as a static member
    Given the source
      """ts
      class A extends Error { readonly transient = true }
      class B extends Error { static transient = true }
      export const pg = airlock({ classify, transient: [A, B] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: a flag whose value is not true is reported
    Given the source
      """ts
      class ConnectionLost extends Error { readonly transient = false }
      export const pg = airlock({ classify, transient: [ConnectionLost] })
      """
    When the rule runs
    Then it reports transientUnjustified on "ConnectionLost" in the list

  @fix:none
  Scenario: only the unflagged entries are reported
    Given the source
      """ts
      class Throttled extends Error { readonly transient = true as const }
      class Boom extends Error {}
      class Busy extends Error { readonly transient = true as const }
      export const pg = airlock({ classify, transient: [Throttled, Boom, Busy] })
      """
    When the rule runs
    Then it reports transientUnjustified on "Boom" only

  @fix:none
  Scenario: the flag is inherited through a base class of the same file
    Given the source
      """ts
      class Base extends Error { readonly transient = true as const }
      class Child extends Base {}
      export const pg = airlock({ classify, transient: [Child] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: a base class of the same file without the flag does not help
    Given the source
      """ts
      class Base extends Error {}
      class Child extends Base {}
      export const pg = airlock({ classify, transient: [Child] })
      """
    When the rule runs
    Then it reports transientUnjustified on "Child" in the list

  @fix:none
  Scenario: a class that extends an imported base may inherit the flag
    Given the source
      """ts
      import { NetworkError } from './errors.ts'
      class Reset extends NetworkError {}
      export const pg = airlock({ classify, transient: [Reset] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: a const bound to a class expression is checked like a class
    Given the source
      """ts
      const Reset = class extends Error {}
      export const pg = airlock({ classify, transient: [Reset] })
      """
    When the rule runs
    Then it reports transientUnjustified on "Reset" in the list

  @fix:none
  Scenario: an imported class is silent
    Given the source
      """ts
      import { ConnectionLost } from './errors.ts'
      export const pg = airlock({ classify, transient: [ConnectionLost] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: a member access or a same-file binding that is not a class is silent
    Given the source
      """ts
      const made = makeError()
      export const pg = airlock({ classify, transient: [errors.Timeout, made] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: a justification comment no longer silences an unflagged class
    Given the source
      """ts
      class ConnectionLost extends Error {}
      export const pg = airlock({
        classify,
        transient: [
          ConnectionLost, // safe: read-only
        ],
      })
      """
    When the rule runs
    Then it reports transientUnjustified on "ConnectionLost" in the list

  @fix:none
  Scenario: a deadlock class on a statement-level airlock is reported
    Given the source
      """ts
      class DeadlockDetected extends Error { readonly transient = true as const }
      export const run = (db) => airlock({ classify, transient: [DeadlockDetected] })(() => db.query('update t set a = 1'))
      """
    When the rule runs
    Then it reports transientUnjustified on "DeadlockDetected" in the list

  @fix:none
  Scenario: a serialization failure on a statement-level airlock is reported, whatever its case
    Given the source
      """ts
      import { SerializationFailure } from './errors.ts'
      export const run = (db) => airlock({ classify, transient: [SerializationFailure] })(() => db.query('select 1'))
      """
    When the rule runs
    Then it reports transientUnjustified on "SerializationFailure" in the list

  @fix:none
  Scenario: a deadlock class on a transaction-level airlock is valid
    Given the source
      """ts
      class DeadlockDetected extends Error { readonly transient = true as const }
      export const run = (db) => airlock({ classify, transient: [DeadlockDetected] })(() => db.transaction(work))
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: a deadlock class on an airlock that is not invoked at once is valid
    Given the source
      """ts
      import { DeadlockDetected } from './errors.ts'
      export const pg = airlock({ classify, transient: [DeadlockDetected] })
      """
    When the rule runs
    Then it reports nothing because the wrapped call is not known here

  @fix:none
  Scenario: an entry that is both unflagged and a deadlock is reported once
    Given the source
      """ts
      class DeadlockDetected extends Error {}
      export const run = (db) => airlock({ classify, transient: [DeadlockDetected] })(() => db.query('x'))
      """
    When the rule runs
    Then it reports exactly one transientUnjustified on "DeadlockDetected" in the list

  @fix:none
  Scenario: retry false switches the check off
    Given the source
      """ts
      class Boom extends Error {}
      export const pg = airlock({ classify, retry: false, transient: [Boom] })
      """
    When the rule runs
    Then it reports nothing because nothing repeats

  @fix:none
  Scenario: an empty list and an airlock without the property are valid
    Given the source
      """ts
      export const a = airlock({ classify, transient: [] })
      export const b = airlock({ classify })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: a transient value that is not an array literal
    Given the source
      """ts
      export const pg = airlock({ classify, transient: retryable })
      """
    When the rule runs
    Then it reports transientNotLiteral on "retryable"

  @fix:none
  Scenario: a shorthand transient property is not a literal list
    Given the source
      """ts
      export const pg = airlock({ classify, transient })
      """
    When the rule runs
    Then it reports transientNotLiteral on "transient"

  @fix:none
  Scenario: a spread element inside the list is not a literal entry
    Given the source
      """ts
      export const pg = airlock({ classify, transient: [...common] })
      """
    When the rule runs
    Then it reports transientNotLiteral on "...common"

  @fix:none
  Scenario: as const around a literal list is looked through
    Given the source
      """ts
      class A extends Error {}
      export const pg = airlock({ classify, transient: [A] as const })
      """
    When the rule runs
    Then it reports transientUnjustified on "A" in the list

  @fix:none
  Scenario: an object that is not an airlock argument is valid
    Given the source
      """ts
      class A extends Error {}
      export const settings = defineSettings({ transient: [A] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: an airlock from another library is valid
    Given "airlock" is imported from "some-other-lib" instead
    And the source
      """ts
      class A extends Error {}
      export const x = airlock({ classify, transient: [A] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none
  Scenario: an airlock imported under an alias is followed
    Given "airlock" is imported as "import { airlock as gate } from '@better-effect/core'"
    And the source
      """ts
      class A extends Error {}
      export const x = gate({ classify, transient: [A] })
      """
    When the rule runs
    Then it reports transientUnjustified on "A" in the list

  @fix:none
  Scenario: the rule takes no options
    Given the rule option { marker: 'safe:' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema

  @fix:none
  Scenario: identical results on all hosts, no type information, idempotent
    Given the source
      """ts
      class A extends Error {}
      export const pg = airlock({ classify, transient: [A] })
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports transientUnjustified on "A" with the same message text
    And no host crashes or needs type information
    And the output of a --fix run equals the source, because the rule has no fix
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { airlockTransientSafeRule } from '../../src/rules/airlock-transient-safe.ts';

// The rule is syntax-only with no fix and no suggestion (`output: null`). The feature shows each source without
// its import line (Background): every case prepends it (`head`; imports that belong to a scenario are part of
// the head too), and the expected positions are located in the body text by `entry`, shifted by the head length.
const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = ["import { airlock } from '@better-effect/core';"];

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[airlock-transient-safe] ${name}`, code: lines(...head, ...body) };
}

type Id = 'transientUnjustified' | 'transientNotLiteral';
type Expect = readonly [id: Id, line: number, column: number];

function invalid1(
  name: string,
  body: readonly string[],
  errors: readonly Expect[],
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[airlock-transient-safe] ${name}`,
    code: lines(...head, ...body),
    errors: errors.map(([id, line, column]) => reportAt(id, head.length + line, column)),
    output: null,
  };
}

/** 1-based position of the first whole-word `name` at or after the first `transient` of the body. */
function entry(body: readonly string[], name: string, id: Id = 'transientUnjustified'): Expect {
  const first = body.findIndex((row) => row.includes('transient') && !row.includes('transient ='));
  if (first < 0) throw new Error('no transient list in body');
  for (let index = first; index < body.length; index += 1) {
    const row = body[index] ?? '';
    const mark = index === first ? row.indexOf('transient') : -1;
    const from = mark < 0 ? 0 : mark + 'transient'.length;
    const found = row
      .slice(from)
      .search(new RegExp(`(?<![\\w$])${name.replace(/\./g, '\\.')}(?![\\w$])`));
    if (found >= 0) return [id, index + 1, from + found + 1];
  }
  throw new Error(`entry not found: ${name}`);
}

const err = (name: string): string => `class ${name} extends Error {}`;
const flagged = (name: string, member = 'readonly transient = true as const'): string =>
  `class ${name} extends Error { ${member} }`;
const list = (entries: string, extra = ''): string =>
  `export const pg = airlock({ classify${extra}, transient: [${entries}] })`;
const stmt = (entries: string, wrapped: string): string =>
  `export const run = (db) => airlock({ classify, transient: [${entries}] })(() => ${wrapped})`;

const valid: ValidCase[] = [
  valid1('a listed class with the flag is valid', [
    'class ConnectionLost extends Error {',
    '  readonly transient = true as const',
    '}',
    list('ConnectionLost'),
  ]),
  valid1('the flag may be written without as const or as a static member', [
    flagged('A', 'readonly transient = true'),
    flagged('B', 'static transient = true'),
    list('A, B'),
  ]),
  valid1('the flag is inherited through a base class of the same file', [
    flagged('Base'),
    'class Child extends Base {}',
    list('Child'),
  ]),
  valid1(
    'a class that extends an imported base may inherit the flag',
    ['class Reset extends NetworkError {}', list('Reset')],
    [...HEAD, "import { NetworkError } from './errors.ts';"],
  ),
  valid1(
    'an imported class is silent',
    [list('ConnectionLost')],
    [...HEAD, "import { ConnectionLost } from './errors.ts';"],
  ),
  valid1('a member access or a same-file binding that is not a class is silent', [
    'const made = makeError()',
    list('errors.Timeout, made'),
  ]),
  valid1('a deadlock class on a transaction-level airlock is valid', [
    flagged('DeadlockDetected'),
    stmt('DeadlockDetected', 'db.transaction(work)'),
  ]),
  valid1(
    'a deadlock class on an airlock that is not invoked at once is valid',
    [list('DeadlockDetected')],
    [...HEAD, "import { DeadlockDetected } from './errors.ts';"],
  ),
  valid1('retry false switches the check off', [err('Boom'), list('Boom', ', retry: false')]),
  valid1('an empty list and an airlock without the property are valid', [
    'export const a = airlock({ classify, transient: [] })',
    'export const b = airlock({ classify })',
  ]),
  valid1('an object that is not an airlock argument is valid', [
    err('A'),
    'export const settings = defineSettings({ transient: [A] })',
  ]),
  valid1(
    'an airlock from another library is valid',
    [err('A'), 'export const x = airlock({ classify, transient: [A] })'],
    ["import { airlock } from 'some-other-lib';"],
  ),
];

const one = (
  name: string,
  body: readonly string[],
  target: string,
  head?: readonly string[],
): InvalidCase => invalid1(name, body, [entry(body, target)], head);

const commentBody = [
  err('ConnectionLost'),
  'export const pg = airlock({',
  '  classify,',
  '  transient: [',
  '    ConnectionLost, // safe: read-only',
  '  ],',
  '})',
];
const onlyBody = [
  flagged('Throttled'),
  err('Boom'),
  flagged('Busy'),
  list('Throttled, Boom, Busy'),
];
const spreadBody = [list('...common')];
const notLiteralBody = ['export const pg = airlock({ classify, transient: retryable })'];
const shorthandBody = ['export const pg = airlock({ classify, transient })'];

const invalid: InvalidCase[] = [
  one(
    'a listed class without the flag is reported',
    [err('ConnectionLost'), list('ConnectionLost')],
    'ConnectionLost',
  ),
  one(
    'a flag whose value is not true is reported',
    [flagged('ConnectionLost', 'readonly transient = false'), list('ConnectionLost')],
    'ConnectionLost',
  ),
  one('only the unflagged entries are reported', onlyBody, 'Boom'),
  one(
    'a base class of the same file without the flag does not help',
    [err('Base'), 'class Child extends Base {}', list('Child')],
    'Child',
  ),
  one(
    'a const bound to a class expression is checked like a class',
    ['const Reset = class extends Error {}', list('Reset')],
    'Reset',
  ),
  one(
    'a justification comment no longer silences an unflagged class',
    commentBody,
    'ConnectionLost',
  ),
  one(
    'a deadlock class on a statement-level airlock is reported',
    [flagged('DeadlockDetected'), stmt('DeadlockDetected', "db.query('update t set a = 1')")],
    'DeadlockDetected',
  ),
  one(
    'a serialization failure on a statement-level airlock is reported, whatever its case',
    [stmt('SerializationFailure', "db.query('select 1')")],
    'SerializationFailure',
    [...HEAD, "import { SerializationFailure } from './errors.ts';"],
  ),
  one(
    'an entry that is both unflagged and a deadlock is reported once',
    [err('DeadlockDetected'), stmt('DeadlockDetected', "db.query('x')")],
    'DeadlockDetected',
  ),
  invalid1('a transient value that is not an array literal', notLiteralBody, [
    entry(notLiteralBody, 'retryable', 'transientNotLiteral'),
  ]),
  invalid1('a shorthand transient property is not a literal list', shorthandBody, [
    [
      'transientNotLiteral',
      1,
      shorthandBody[0]?.indexOf('transient }') === undefined
        ? 0
        : (shorthandBody[0] as string).indexOf('transient }') + 1,
    ],
  ]),
  invalid1('a spread element inside the list is not a literal entry', spreadBody, [
    ['transientNotLiteral', 1, (spreadBody[0] as string).indexOf('...common') + 1],
  ]),
  one(
    'as const around a literal list is looked through',
    [err('A'), 'export const pg = airlock({ classify, transient: [A] as const })'],
    'A',
  ),
  one(
    'an airlock imported under an alias is followed',
    [err('A'), 'export const x = gate({ classify, transient: [A] })'],
    'A',
    ["import { airlock as gate } from '@better-effect/core';"],
  ),
  one(
    'identical results on all hosts, no type information, idempotent',
    [err('A'), list('A')],
    'A',
  ),
];

runRuleCases(
  'airlock-transient-safe',
  airlockTransientSafeRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('airlock-transient-safe options', () => {
  it('[airlock-transient-safe] the rule takes no options', () => {
    expect(acceptsOptions('airlock-transient-safe', airlockTransientSafeRule, [])).toBe(true);
    expect(
      acceptsOptions('airlock-transient-safe', airlockTransientSafeRule, [{ marker: 'safe:' }]),
    ).toBe(false);
  });
});
