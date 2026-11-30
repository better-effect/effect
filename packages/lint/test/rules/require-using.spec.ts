/*
# yagni-effect/require-using

Enforcer rule, phase 3 (catalogue #15, voice name; was `no-undisposed-handle`; QG-10 guarantee G4, DV-21, CC-05). A resource, lease or permit must be released on every path. The platform way is `using` (sync disposal) and `await using` (async disposal): the value is released when the block ends, even on throw or abort. A binding with `const` never releases it. `use(resource(acquire, release))` returns a handle that has `[Symbol.asyncDispose]` (packages/core/src/resource.ts), so it needs `await using`.

Status of the API: `resource` exists in core wave A. Leases and permits (pool and semaphore handles with `[Symbol.dispose]` / `[Symbol.asyncDispose]`) belong to later waves; their shapes below follow the catalogue text ("`await using x = ...` (resource, lease) or `using x = ...` (permit)") and are matched by name, so they stay dormant until such an API exists. Spec fixtures are text only.

Rule contract:
- Severity `error` (catalogue row `require-using`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `fix` (automatic) where safe, report-only where the handle escapes.
- Message id `requireUsing`, reported on the variable declaration (start at the `const` / `let` keyword). Text (catalogue): "A resource, lease or permit is bound with `const`, so it is never released. Fix: Use `await using x = ...` (resource, lease) or `using x = ...` (permit)".
- Acquisition shapes (the initialiser, with one optional outer `await`):
  - resource: `use(<resource-call>)` or `ctx.use(<resource-call>)`, where `<resource-call>` is a call of `resource` imported from `@better-effect/core` (aliases followed), or an identifier that the same file binds with `const x = resource(...)` (one hop). Fix keyword: `await using`.
  - lease: a call of a method named `lease` (`await pool.lease(key)`) on a receiver whose root identifier is imported from `@better-effect/*`, or bound in the same file to a call of such an import. Fix keyword: `await using`.
  - permit: a call of a method named `acquire` (`await sem.acquire()` or `sem.acquire()`) on a receiver as above. Fix keyword: `using`.
  - Exported constants of the matched names: `RESOURCE_FACTORIES = ['resource']`, `LEASE_METHODS = ['lease']`, `PERMIT_METHODS = ['acquire']`.
- Autofix: a single-declarator `const x = <acquisition>` is rewritten by replacing the keyword `const` with `await using` or `using`; everything else is copied untouched. Parenthesisation, comments and the initialiser text are preserved.
- Report without fix: `let` or `var` declarations (a reassignable binding has no `using` form); declarations with several declarators; a destructuring pattern (`const { value } = ...`, the handle itself is dropped); a handle bound with `const` that the same block later returns, yields, assigns to a property or passes out in an object or array (`return h`, `return { h }`, `this.h = h`: the handle escapes, and `await using` would release it at the end of the block, before the caller can use it).
- Not reported: `await using` and `using` declarations, a `const` that holds anything else, an acquisition that is returned directly without a binding (`return await use(resource(a, r))`: ownership passes straight to the caller, whose own binding is checked there), and a `resource` or `lease` or `acquire` from other libraries (receiver root not from `@better-effect/*`).
- No options.

```gherkin
@rule:require-using @phase3 @catalogue:15 @DV-21 @enforcer
Feature: yagni-effect/require-using

  Background:
    Given the rule "yagni-effect/require-using" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "op" and "resource" are imported from "@better-effect/core"

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: a resource handle bound with const
    Given the source
      """ts
      op()(async ({ use }) => {
        const dir = await use(resource(makeDir, removeDir))
        await work(dir.value)
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 2:3 covering "const dir"
    And the output is
      """ts
      op()(async ({ use }) => {
        await using dir = await use(resource(makeDir, removeDir))
        await work(dir.value)
      })
      """

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: the handle is reached through the context object
    Given the source
      """ts
      op()(async (ctx) => {
        const dir = await ctx.use(resource(makeDir, removeDir))
        await work(dir.value)
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 2:3 covering "const dir"
    And the output is
      """ts
      op()(async (ctx) => {
        await using dir = await ctx.use(resource(makeDir, removeDir))
        await work(dir.value)
      })
      """

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: a resource op bound earlier in the same file is followed one hop
    Given the source
      """ts
      const tempDir = resource(makeDir, removeDir)
      op()(async ({ use }) => {
        const dir = await use(tempDir)
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 3:3 covering "const dir"
    And the output is
      """ts
      const tempDir = resource(makeDir, removeDir)
      op()(async ({ use }) => {
        await using dir = await use(tempDir)
      })
      """

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: resource imported under an alias
    Given "resource" is imported as "import { resource as scoped } from '@better-effect/core'"
    And the source
      """ts
      op()(async ({ use }) => {
        const h = await use(scoped(a, r))
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 2:3 covering "const h"
    And the output is
      """ts
      op()(async ({ use }) => {
        await using h = await use(scoped(a, r))
      })
      """

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: a semaphore permit is released with using
    Given "semaphore" is imported from "@better-effect/core" and "sem" is bound by "const sem = semaphore(2)"
    And the source
      """ts
      op()(async () => {
        const permit = await sem.acquire()
        await work()
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 2:3 covering "const permit"
    And the output is
      """ts
      op()(async () => {
        using permit = await sem.acquire()
        await work()
      })
      """

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: a synchronous permit acquire is released with using
    Given "semaphore" is imported from "@better-effect/core" and "sem" is bound by "const sem = semaphore(2)"
    And the source
      """ts
      const p = sem.acquire()
      """
    When the rule runs with --fix
    Then it reports requireUsing at 1:1 covering "const p"
    And the output is
      """ts
      using p = sem.acquire()
      """

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: a lease is released with await using
    Given "pool" is bound by "import { pool } from '@better-effect/cache'"
    And the source
      """ts
      op()(async () => {
        const lease = await pool.lease(key)
        await use2(lease.value)
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 2:3 covering "const lease"
    And the output is
      """ts
      op()(async () => {
        await using lease = await pool.lease(key)
        await use2(lease.value)
      })
      """

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: comments and formatting around the declaration are preserved
    Given the source
      """ts
      op()(async ({ use }) => {
        // temp dir for the export
        const   dir = await use(resource(makeDir, removeDir)) // released at the end
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 3:3 covering "const   dir"
    And the output is
      """ts
      op()(async ({ use }) => {
        // temp dir for the export
        await using   dir = await use(resource(makeDir, removeDir)) // released at the end
      })
      """

  @fix:none @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: a handle that is bound and then returned is reported without a fix
    Given the source
      """ts
      op()(async ({ use }) => {
        const dir = await use(resource(makeDir, removeDir))
        return dir
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 2:3 covering "const dir"
    And the output equals the source
    And no suggestion is offered

  @fix:none @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: a handle stored in an object or a property is reported without a fix
    Given the source
      """ts
      op()(async ({ use }) => {
        const dir = await use(resource(makeDir, removeDir))
        holder.dir = dir
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 2:3 covering "const dir"
    And the output equals the source

  @fix:none @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: let, several declarators and destructuring are reported without a fix
    Given the source
      """ts
      op()(async ({ use }) => {
        let a = await use(resource(m1, r1))
        const b = await use(resource(m2, r2)), n = 1
        const { value } = await use(resource(m3, r3))
      })
      """
    When the rule runs with --fix
    Then it reports requireUsing at 2:3 covering "let a"
    And it reports requireUsing at 3:3 covering "const b"
    And it reports requireUsing at 4:3 covering "const { value }"
    And the output equals the source

  @fix:none @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: already await using or using is valid
    Given "semaphore" is imported from "@better-effect/core" and "sem" is bound by "const sem = semaphore(2)"
    And the source
      """ts
      op()(async ({ use }) => {
        await using dir = await use(resource(makeDir, removeDir))
        using permit = await sem.acquire()
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: an acquisition returned directly has no binding to flag
    Given the source
      """ts
      op()(async ({ use }) => {
        return await use(resource(makeDir, removeDir))
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:require-using @phase3 @catalogue:15
  Scenario: a const holding something that is not an acquisition is valid
    Given the source
      """ts
      op()(async ({ use }) => {
        const user = await use(loadUser(id))
        const t = timer.acquire()
      })
      """
    When the rule runs
    Then it reports nothing
    And "timer" is not imported from a better-effect module, so its acquire is not a permit

  @fix:none @rule:require-using @phase3 @catalogue:15
  Scenario: a resource function from another library is valid
    Given "resource" is imported from "some-lib"
    And the source
      """ts
      op()(async ({ use }) => {
        const h = await use(resource(a, r))
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: the fix is idempotent
    Given the source
      """ts
      op()(async ({ use }) => {
        const dir = await use(resource(makeDir, removeDir))
      })
      """
    When the rule runs with --fix and runs again on the output
    Then the second run reports nothing
    And the second --fix run changes nothing

  @fix:auto @rule:require-using @phase3 @catalogue:15 @DV-21
  Scenario: identical reports and output on all hosts, no type information
    Given the source
      """ts
      op()(async ({ use }) => {
        const dir = await use(resource(makeDir, removeDir))
      })
      """
    When the rule runs with --fix on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports requireUsing at 2:3 covering "const dir" with the same message text
    And every host produces the same fixed output
    And no host crashes or needs type information

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import {
  LEASE_METHODS,
  PERMIT_METHODS,
  RESOURCE_FACTORIES,
  requireUsingRule,
} from '../../src/rules/require-using.ts';

// The rule fixes automatically (`const` becomes `await using` or `using`), so a case that is fixed carries the
// one-pass `output` (the harness adds each output as an idempotency case); a report-only case has `output: null`.
// The feature shows each source without its import lines (stated in the Background and in the Given steps); every
// case prepends them (`head`) and the positions below are the feature's positions shifted by the head length.
// Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const OP = "import { op, resource } from '@better-effect/core';";
const SEM = ["import { op, semaphore } from '@better-effect/core';", 'const sem = semaphore(2);'];

type Pos = readonly [line: number, column: number];

function fixed(
  name: string,
  head: readonly string[],
  body: readonly string[],
  at: Pos,
  after: readonly string[],
): InvalidCase {
  return {
    name: `[require-using] ${name}`,
    code: lines(...head, ...body),
    errors: [reportAt('requireUsing', head.length + at[0], at[1])],
    output: lines(...head, ...after),
  };
}

function reportOnly(
  name: string,
  head: readonly string[],
  body: readonly string[],
  at: readonly Pos[],
): InvalidCase {
  return {
    name: `[require-using] ${name}`,
    code: lines(...head, ...body),
    errors: at.map(([line, column]) => reportAt('requireUsing', head.length + line, column)),
    output: null,
  };
}

function valid1(name: string, head: readonly string[], body: readonly string[]): ValidCase {
  return { name: `[require-using] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('already await using or using is valid', SEM, [
    'op()(async ({ use }) => {',
    '  await using dir = await use(resource(makeDir, removeDir))',
    '  using permit = await sem.acquire()',
    '})',
  ]),
  valid1(
    'an acquisition returned directly has no binding to flag',
    [OP],
    ['op()(async ({ use }) => {', '  return await use(resource(makeDir, removeDir))', '})'],
  ),
  valid1(
    'a const holding something that is not an acquisition is valid',
    [OP, "import { timer } from 'some-lib';"],
    [
      'op()(async ({ use }) => {',
      '  const user = await use(loadUser(id))',
      '  const t = timer.acquire()',
      '})',
    ],
  ),
  valid1(
    'a resource function from another library is valid',
    ["import { op } from '@better-effect/core';", "import { resource } from 'some-lib';"],
    ['op()(async ({ use }) => {', '  const h = await use(resource(a, r))', '})'],
  ),
];

const invalid: InvalidCase[] = [
  fixed(
    'a resource handle bound with const',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  const dir = await use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '})',
    ],
    [2, 3],
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '})',
    ],
  ),
  fixed(
    'the handle is reached through the context object',
    [OP],
    [
      'op()(async (ctx) => {',
      '  const dir = await ctx.use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '})',
    ],
    [2, 3],
    [
      'op()(async (ctx) => {',
      '  await using dir = await ctx.use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '})',
    ],
  ),
  fixed(
    'a resource op bound earlier in the same file is followed one hop',
    [OP],
    [
      'const tempDir = resource(makeDir, removeDir)',
      'op()(async ({ use }) => {',
      '  const dir = await use(tempDir)',
      '})',
    ],
    [3, 3],
    [
      'const tempDir = resource(makeDir, removeDir)',
      'op()(async ({ use }) => {',
      '  await using dir = await use(tempDir)',
      '})',
    ],
  ),
  fixed(
    'resource imported under an alias',
    ["import { op, resource as scoped } from '@better-effect/core';"],
    ['op()(async ({ use }) => {', '  const h = await use(scoped(a, r))', '})'],
    [2, 3],
    ['op()(async ({ use }) => {', '  await using h = await use(scoped(a, r))', '})'],
  ),
  fixed(
    'a semaphore permit is released with using',
    SEM,
    ['op()(async () => {', '  const permit = await sem.acquire()', '  await work()', '})'],
    [2, 3],
    ['op()(async () => {', '  using permit = await sem.acquire()', '  await work()', '})'],
  ),
  fixed(
    'a synchronous permit acquire is released with using',
    SEM,
    ['const p = sem.acquire()'],
    [1, 1],
    ['using p = sem.acquire()'],
  ),
  fixed(
    'a lease is released with await using',
    ["import { op } from '@better-effect/core';", "import { pool } from '@better-effect/cache';"],
    [
      'op()(async () => {',
      '  const lease = await pool.lease(key)',
      '  await use2(lease.value)',
      '})',
    ],
    [2, 3],
    [
      'op()(async () => {',
      '  await using lease = await pool.lease(key)',
      '  await use2(lease.value)',
      '})',
    ],
  ),
  fixed(
    'comments and formatting around the declaration are preserved',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  // temp dir for the export',
      '  const   dir = await use(resource(makeDir, removeDir)) // released at the end',
      '})',
    ],
    [3, 3],
    [
      'op()(async ({ use }) => {',
      '  // temp dir for the export',
      '  await using   dir = await use(resource(makeDir, removeDir)) // released at the end',
      '})',
    ],
  ),
  reportOnly(
    'a handle that is bound and then returned is reported without a fix',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  const dir = await use(resource(makeDir, removeDir))',
      '  return dir',
      '})',
    ],
    [[2, 3]],
  ),
  reportOnly(
    'a handle stored in an object or a property is reported without a fix',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  const dir = await use(resource(makeDir, removeDir))',
      '  holder.dir = dir',
      '})',
    ],
    [[2, 3]],
  ),
  reportOnly(
    'let, several declarators and destructuring are reported without a fix',
    [OP],
    [
      'op()(async ({ use }) => {',
      '  let a = await use(resource(m1, r1))',
      '  const b = await use(resource(m2, r2)), n = 1',
      '  const { value } = await use(resource(m3, r3))',
      '})',
    ],
    [
      [2, 3],
      [3, 3],
      [4, 3],
    ],
  ),
  fixed(
    'the fix is idempotent',
    [OP],
    ['op()(async ({ use }) => {', '  const dir = await use(resource(makeDir, removeDir))', '})'],
    [2, 3],
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '})',
    ],
  ),
  fixed(
    'identical reports and output on all hosts, no type information',
    [OP],
    ['op()(async ({ use }) => {', '  const dir = await use(resource(makeDir, removeDir))', '})'],
    [2, 3],
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '})',
    ],
  ),
];

runRuleCases(
  'require-using',
  requireUsingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('require-using constants', () => {
  it('[require-using] the exported name lists are the documented ones', () => {
    expect(RESOURCE_FACTORIES).toEqual(['resource']);
    expect(LEASE_METHODS).toEqual(['lease']);
    expect(PERMIT_METHODS).toEqual(['acquire']);
  });
});
