/*
# @better-effect/no-escaping-lease-value

Enforcer rule, backlog batch D (plan row #17, QG-10 guarantee G4, S-wire-12, S-wire-16; task T-950). The `value` of a lease or resource handle is valid only while the handle is held: when the `using` / `await using` block ends, the handle is released and the value may be closed, returned to a pool or reused. Copying `h.value` to a variable that outlives the block, storing it on a longer-lived object, or returning it from the function that owns the handle hands the caller a value that may already be disposed. The rule complements the unicorn rule `no-using-resource-escape` (that one looks at the handle, this one at `.value`).

Status of the API: `resource` exists in core wave A (`packages/core/src/resource.ts`, handle with `.value`). Leases (a pool `lease`) belong to a later wave; the lease shape follows the catalogue text and `require-using` and is matched by name, so that branch stays dormant until the API exists (precedent T-805, T-811).

Rule contract:
- Severity `warn` (catalogue row `no-escaping-lease-value`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `none`: where the value should live is a design choice.
- Message id `escapingLeaseValue`, reported on the member expression `h.value` (start at the binding identifier; `h['value']` with a plain string key is the same property). Text (catalogue): "`lease.value` is stored or returned past the lease block, so it may be disposed when used. Fix: Keep every use inside the lease block".
- Handle binding: a `using` or `await using` declaration with a single identifier whose initialiser is an acquisition, with the shapes of `require-using` (kit constants `RESOURCE_FACTORIES`, `LEASE_METHODS`, `PERMIT_METHODS`): `use(resource(...))` / `ctx.use(resource(...))` with `resource` from `@better-effect/core` (aliases followed, one hop through a same-file const), or a `lease` / `acquire` method call on a receiver rooted in a `@better-effect/*` import or in a same-file binding of such a call; one optional outer `await`. A `const` binding is not tracked here (`require-using` reports it; once it is converted this rule applies).
- Escape forms (the read `h.value` is reported when it is):
  1. the right-hand side of an assignment (`=` only) whose target is an identifier declared outside the block that holds the handle declaration (module scope, a parameter or a variable of an enclosing function);
  2. the right-hand side of an assignment whose target is a member expression (`registry.current = h.value`, `this.conn = h.value`) when the root of the target is `this` or an identifier declared outside that block;
  3. the argument of a `return` statement that belongs to the function that contains the handle declaration (also a `return` in a nested `if` or `try` block of that function).
- Not an escape (not reported): reading a member of the value (`h.value.id`), passing the value to a call (`query(h.value, sql)`; storage behind a call is invisible to syntax), a `const` / `let` initialised with it inside the block (`const conn = h.value`), assignment to a variable or to a member of a variable that is declared inside the same block, a `return` in a nested function (`() => h.value`, a callback in the block), returning an object or array that merely contains the value (`return { conn: h.value }`: only the direct form is recognised), a handle bound with `const`, `.value` of any other object.
- No options.

```gherkin
@rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21 @enforcer
Feature: @better-effect/no-escaping-lease-value

  Background:
    Given the rule "@better-effect/no-escaping-lease-value" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "op" and "resource" are imported from "@better-effect/core"
    And "pool" is imported from "@better-effect/sync"

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: the value is copied to a variable declared outside the block
    Given the source
      """ts
      let saved
      op()(async ({ use }) => {
        await using conn = await use(resource(openConn, closeConn))
        saved = conn.value
      })
      """
    When the rule runs
    Then it reports escapingLeaseValue at 4:11 covering "conn.value"
    And the report has no suggestions

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: the value is stored on a longer-lived object
    Given the source
      """ts
      op()(async ({ use }) => {
        await using conn = await use(resource(openConn, closeConn))
        registry.current = conn.value
      })
      """
    When the rule runs
    Then it reports escapingLeaseValue at 3:22 covering "conn.value"

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: the value is stored on this
    Given the source
      """ts
      class Client {
        start() {
          return op()(async ({ use }) => {
            await using conn = await use(resource(openConn, closeConn))
            this.conn = conn.value
          })
        }
      }
      """
    When the rule runs
    Then it reports escapingLeaseValue at 5:19 covering "conn.value"

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: the value is returned from the function that owns the handle
    Given the source
      """ts
      op()(async ({ use }) => {
        await using conn = await use(resource(openConn, closeConn))
        return conn.value
      })
      """
    When the rule runs
    Then it reports escapingLeaseValue at 3:10 covering "conn.value"

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: a return in a nested block of the owning function is still an escape
    Given the source
      """ts
      op()(async ({ use }) => {
        await using conn = await use(resource(openConn, closeConn))
        if (await ready(conn.value)) {
          return conn.value
        }
        return undefined
      })
      """
    When the rule runs
    Then it reports escapingLeaseValue at 4:12 covering "conn.value"
    And the read in "ready(conn.value)" is a plain argument and is not reported

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: a lease from a pool follows the same rule
    Given the source
      """ts
      const conns = pool({ size: 4 })
      let kept
      op()(async () => {
        await using lease = await conns.lease('db')
        kept = lease.value
      })
      """
    When the rule runs
    Then it reports escapingLeaseValue at 5:10 covering "lease.value"

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: the value read through a string key and a context use is the same property
    Given the source
      """ts
      let saved
      op()(async (ctx) => {
        await using conn = await ctx.use(resource(openConn, closeConn))
        saved = conn['value']
      })
      """
    When the rule runs
    Then it reports escapingLeaseValue at 4:11 covering "conn['value']"

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: reading a member of the value and passing it to a call is valid
    Given the source
      """ts
      op()(async ({ use }) => {
        await using conn = await use(resource(openConn, closeConn))
        const id = conn.value.id
        await query(conn.value, 'select 1')
        return id
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: copies that stay inside the block are valid
    Given the source
      """ts
      op()(async ({ use }) => {
        await using conn = await use(resource(openConn, closeConn))
        const local = conn.value
        let last
        last = conn.value
        const box = {}
        box.current = conn.value
        await work(local, last, box)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: a callback that returns the value is not the owning function
    Given the source
      """ts
      op()(async ({ use }) => {
        await using conn = await use(resource(openConn, closeConn))
        const read = () => conn.value
        await work(read)
      })
      """
    When the rule runs
    Then it reports nothing
    And the arrow function is a nested function, its return does not leave the block

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: a handle bound with const is left to require-using
    Given the source
      """ts
      let saved
      op()(async ({ use }) => {
        const conn = await use(resource(openConn, closeConn))
        saved = conn.value
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: only the direct value is recognised, a wrapper object is not followed
    Given the source
      """ts
      op()(async ({ use }) => {
        await using conn = await use(resource(openConn, closeConn))
        return { conn: conn.value }
      })
      """
    When the rule runs
    Then it reports nothing
    And syntax alone cannot tell what the wrapper does with the value

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: the value of an object that is not a handle is valid
    Given the source
      """ts
      let saved
      op()(async () => {
        const box = makeBox()
        saved = box.value
        return box.value
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: a resource function of another library is not a handle
    Given "resource" is imported from "some-lib"
    And the source
      """ts
      let saved
      op()(async ({ use }) => {
        await using h = await use(resource(a, r))
        saved = h.value
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: applying the rule twice changes nothing and reports the same position
    Given the source
      """ts
      let cached
      op()(async ({ use }) => {
        await using db = await use(resource(openDb, closeDb))
        cached = db.value
      })
      """
    When the rule runs twice on the same source
    Then both runs report escapingLeaseValue at 4:12 covering "db.value"
    And no fix or suggestion is offered in either run

  @fix:none @rule:no-escaping-lease-value @phase3 @catalogue:17 @DV-21
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      let global
      op()(async ({ use }) => {
        await using sock = await use(resource(openSock, closeSock))
        global = sock.value
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports escapingLeaseValue at 4:12 covering "sock.value" with the same message text
    And no host crashes or needs type information
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noEscapingLeaseValueRule } from '../../src/rules/no-escaping-lease-value.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends `HEAD` and the positions below are the feature's positions
// shifted by the head length. Each expected report names the text it covers; `invalid1` checks that text at the
// position, so a wrong column fails at load. Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-escaping-lease-value';

const HEAD = [
  "import { op, resource } from '@better-effect/core';",
  "import { pool } from '@better-effect/sync';",
  'declare function openConn(): Promise<{ id: number }>;',
  'declare function closeConn(conn: { id: number }): Promise<void>;',
  'declare function work(...args: unknown[]): Promise<void>;',
  'declare function ready(value: unknown): Promise<boolean>;',
  'declare function query(value: unknown, sql: string): Promise<void>;',
  'declare const registry: { current: unknown };',
];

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
    return { messageId: 'escapingLeaseValue', line: head.length + line, column };
  });
}

function invalid1(name: string, body: readonly string[], hits: readonly Hit[]): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...HEAD, ...body),
    errors: reports(HEAD, body, hits),
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('reading a member of the value and passing it to a call is valid', [
    'op()(async ({ use }) => {',
    '  await using conn = await use(resource(openConn, closeConn))',
    '  const id = conn.value.id',
    "  await query(conn.value, 'select 1')",
    '  return id',
    '})',
  ]),
  valid1('copies that stay inside the block are valid', [
    'op()(async ({ use }) => {',
    '  await using conn = await use(resource(openConn, closeConn))',
    '  const local = conn.value',
    '  let last',
    '  last = conn.value',
    '  const box = {}',
    '  box.current = conn.value',
    '  await work(local, last, box)',
    '})',
  ]),
  valid1('a callback that returns the value is not the owning function', [
    'op()(async ({ use }) => {',
    '  await using conn = await use(resource(openConn, closeConn))',
    '  const read = () => conn.value',
    '  await work(read)',
    '})',
  ]),
  valid1('a handle bound with const is left to require-using', [
    'let saved',
    'op()(async ({ use }) => {',
    '  const conn = await use(resource(openConn, closeConn))',
    '  saved = conn.value',
    '})',
  ]),
  valid1('only the direct value is recognised, a wrapper object is not followed', [
    'op()(async ({ use }) => {',
    '  await using conn = await use(resource(openConn, closeConn))',
    '  return { conn: conn.value }',
    '})',
  ]),
  valid1(
    'the value of an object that is not a handle is valid',
    [
      'let saved',
      'op()(async () => {',
      '  const box = makeBox()',
      '  saved = box.value',
      '  return box.value',
      '})',
    ],
    [...HEAD, 'declare function makeBox(): { value: number };'],
  ),
  valid1(
    'a resource function of another library is not a handle',
    [
      'let saved',
      'op()(async ({ use }) => {',
      '  await using h = await use(resource(a, r))',
      '  saved = h.value',
      '})',
    ],
    [
      "import { op } from '@better-effect/core';",
      "import { resource } from 'some-lib';",
      'declare const a: unknown;',
      'declare const r: unknown;',
    ],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'the value is copied to a variable declared outside the block',
    [
      'let saved',
      'op()(async ({ use }) => {',
      '  await using conn = await use(resource(openConn, closeConn))',
      '  saved = conn.value',
      '})',
    ],
    [[4, 11, 'conn.value']],
  ),
  invalid1(
    'the value is stored on a longer-lived object',
    [
      'op()(async ({ use }) => {',
      '  await using conn = await use(resource(openConn, closeConn))',
      '  registry.current = conn.value',
      '})',
    ],
    [[3, 22, 'conn.value']],
  ),
  invalid1(
    'the value is stored on this',
    [
      'class Client {',
      '  start() {',
      '    return op()(async ({ use }) => {',
      '      await using conn = await use(resource(openConn, closeConn))',
      '      this.conn = conn.value',
      '    })',
      '  }',
      '}',
    ],
    [[5, 19, 'conn.value']],
  ),
  invalid1(
    'the value is returned from the function that owns the handle',
    [
      'op()(async ({ use }) => {',
      '  await using conn = await use(resource(openConn, closeConn))',
      '  return conn.value',
      '})',
    ],
    [[3, 10, 'conn.value']],
  ),
  invalid1(
    'a return in a nested block of the owning function is still an escape',
    [
      'op()(async ({ use }) => {',
      '  await using conn = await use(resource(openConn, closeConn))',
      '  if (await ready(conn.value)) {',
      '    return conn.value',
      '  }',
      '  return undefined',
      '})',
    ],
    [[4, 12, 'conn.value']],
  ),
  invalid1(
    'a lease from a pool follows the same rule',
    [
      'const conns = pool({ size: 4 })',
      'let kept',
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  kept = lease.value',
      '})',
    ],
    [[5, 10, 'lease.value']],
  ),
  invalid1(
    'the value read through a string key and a context use is the same property',
    [
      'let saved',
      'op()(async (ctx) => {',
      '  await using conn = await ctx.use(resource(openConn, closeConn))',
      "  saved = conn['value']",
      '})',
    ],
    [[4, 11, "conn['value']"]],
  ),
  invalid1(
    'applying the rule twice changes nothing and reports the same position',
    [
      'let cached',
      'op()(async ({ use }) => {',
      '  await using db = await use(resource(openConn, closeConn))',
      '  cached = db.value',
      '})',
    ],
    [[4, 12, 'db.value']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    [
      'let global',
      'op()(async ({ use }) => {',
      '  await using sock = await use(resource(openConn, closeConn))',
      '  global = sock.value',
      '})',
    ],
    [[4, 12, 'sock.value']],
  ),
];

runRuleCases(NAME, noEscapingLeaseValueRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-escaping-lease-value options', () => {
  it('[no-escaping-lease-value] takes no options', () => {
    expect(acceptsOptions(NAME, noEscapingLeaseValueRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noEscapingLeaseValueRule, [{ any: true }])).toBe(false);
  });
});
