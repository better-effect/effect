/*
# @better-effect/no-manual-release

Enforcer rule, backlog batch D (plan row #35, QG-10 guarantee G4, DV-21, CC-05; task T-948). A lease, permit or resource handle that is declared with `using` or `await using` is released by the block that owns it, exactly once, on ok, failure, defect and abort. A hand-written `release()` / `dispose()` / `[Symbol.dispose]()` on the same binding either runs the cleanup twice or, when it sits on one branch only, hides which path really releases. `require-using` (error) catches the opposite mistake (a `const` that never releases); this rule catches the redundant manual call.

Status of the API: `resource` exists in core wave A (`packages/core/src/resource.ts`). Leases and permits (a pool `lease`, a semaphore `acquire`) belong to later waves; their shapes follow the catalogue text and the `require-using` feature and are matched by name, so the matching branches stay dormant until such an API exists (precedent T-805, T-811). The sources below import nothing; the Background says which names come from where. Specs prepend the imports.

Rule contract:
- Severity `warn` (catalogue row `no-manual-release`; presets `recommended`, `strict`, `migrate-from-effect`; voice decision: warning). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `suggestion`, never autofix: removing a line changes control flow when the call was conditional, so a person confirms it.
- Message id `manualRelease`, reported on the call expression of the manual release (start at the callee object, so `await h.release()` reports from `h`, not from `await`). Text (catalogue): "`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped. Fix: Declare it with `using` or `await using` and let the scope release it".
- Suggestion id `removeManualRelease`, text: what "The block that declares the binding already releases it", fix "Delete the manual call". Offered only when the binding is declared with `using` or `await using` AND the call, with one optional outer `await`, is the whole expression of an expression statement. The statement is deleted; when it is alone on its line the whole line (indentation and line break) goes, otherwise only the statement text. For a binding declared with `const` there is no suggestion: `require-using` converts the binding, and after that this rule offers the deletion.
- Handle binding (the same acquisition shapes as `require-using`, exported constants `RESOURCE_FACTORIES = ['resource']`, `LEASE_METHODS = ['lease']`, `PERMIT_METHODS = ['acquire']` are reused from the kit): the initialiser of a `const`, `using` or `await using` declaration with a single identifier is `use(<resource-call>)` or `ctx.use(<resource-call>)` (the call is `resource` imported from `@better-effect/core`, aliases followed, or a const bound once in the same file to such a call), or a call of a method named `lease` or `acquire` on a receiver whose root identifier is imported from `@better-effect/*` or bound in the same file to a call of such an import; one optional outer `await`.
- A manual call is: a call whose callee is a member of the handle binding, with a property named in `methods` (non-computed `h.release()`), or a computed well-known symbol member written as an entry such as `[Symbol.dispose]` (`h[Symbol.dispose]()`). Optional chaining (`h?.release()`) counts. Every reference of the binding counts, also inside nested functions (a call in a callback is still a manual call), but a different binding or an alias (`const h2 = h; h2.release()`) is not followed.
- Options: `{ methods?: string[] }`, default constant `DEFAULT_RELEASE_METHODS = ['release', 'dispose', '[Symbol.dispose]', '[Symbol.asyncDispose]']`. A custom array replaces the default. No other keys (`additionalProperties: false`); entries are strings.
- Not reported: a handle with no manual call, a method of that name on any object that is not a handle binding (`lock.release()` of another library, `other.release()`), a `const` whose initialiser is not an acquisition.
- One report per manual call; the same suggestion text on every host.

```gherkin
@rule:no-manual-release @phase3 @catalogue:35 @DV-21 @enforcer
Feature: @better-effect/no-manual-release

  Background:
    Given the rule "@better-effect/no-manual-release" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "op" and "resource" are imported from "@better-effect/core"
    And "pool" and "semaphore" are imported from "@better-effect/sync"

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a lease declared with await using is also released by hand
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        await work(lease.value)
        lease.release()
      })
      """
    When the rule runs
    Then it reports manualRelease at 5:3 covering "lease.release()"
    And applying suggestion removeManualRelease gives
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        await work(lease.value)
      })
      """

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a permit declared with using is disposed by hand
    Given the source
      """ts
      const gate = semaphore(2)
      op()(async () => {
        using permit = gate.acquire()
        await work()
        permit[Symbol.dispose]()
      })
      """
    When the rule runs
    Then it reports manualRelease at 5:3 covering "permit[Symbol.dispose]()"
    And applying suggestion removeManualRelease gives
      """ts
      const gate = semaphore(2)
      op()(async () => {
        using permit = gate.acquire()
        await work()
      })
      """

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: an awaited async disposal of a resource handle is removed with its await
    Given the source
      """ts
      op()(async ({ use }) => {
        await using dir = await use(resource(makeDir, removeDir))
        await work(dir.value)
        await dir[Symbol.asyncDispose]()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:9 covering "dir[Symbol.asyncDispose]()"
    And applying suggestion removeManualRelease gives
      """ts
      op()(async ({ use }) => {
        await using dir = await use(resource(makeDir, removeDir))
        await work(dir.value)
      })
      """

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a permit bound with const is reported without a suggestion
    Given the source
      """ts
      const gate = semaphore(2)
      op()(async () => {
        const permit = gate.acquire()
        await work()
        permit[Symbol.dispose]()
      })
      """
    When the rule runs
    Then it reports manualRelease at 5:3 covering "permit[Symbol.dispose]()"
    And the report has no suggestions
    And "require-using" owns the const binding, so there is nothing to delete yet

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: the release is an expression inside another statement
    Given the source
      """ts
      op()(async ({ use }) => {
        await using dir = await use(resource(makeDir, removeDir))
        const done = await work(dir.value)
        done && dir.release()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:11 covering "dir.release()"
    And the report has no suggestions
    And deleting the whole statement would also drop the `done` test, so nothing is offered

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a manual release in a callback is reported, the arrow body is not a statement
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        queueMicrotask(() => lease.release())
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:24 covering "lease.release()"
    And the report has no suggestions

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: each manual call is reported on its own
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        lease.release()
        lease.release()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:3 covering "lease.release()"
    And it reports manualRelease at 5:3 covering "lease.release()"
    And each report offers removeManualRelease for its own statement

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: dispose is a default method name
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('cache')
        lease.dispose()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:3 covering "lease.dispose()"
    And applying suggestion removeManualRelease gives
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('cache')
      })
      """

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: the methods option replaces the default list
    Given the rule option { methods: ['release'] }
    And the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('queue')
        lease.dispose()
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: the methods option can name another method
    Given the rule option { methods: ['close'] }
    And the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('files')
        lease.close()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:3 covering "lease.close()"
    And applying suggestion removeManualRelease gives
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('files')
      })
      """

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a handle that the block releases and nobody touches is valid
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async ({ use }) => {
        await using lease = await conns.lease('db')
        using permit = gate.acquire()
        await using dir = await use(resource(makeDir, removeDir))
        await work(lease.value, dir.value)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: release on an object that is not a better-effect handle is valid
    Given "makeLock" is imported from "some-lib"
    And the source
      """ts
      op()(async () => {
        const lock = makeLock()
        await work()
        lock.release()
        lock[Symbol.dispose]()
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: an acquire of another library is not a permit
    Given "timer" is imported from "some-lib"
    And the source
      """ts
      op()(async () => {
        using t = timer.acquire()
        t[Symbol.dispose]()
      })
      """
    When the rule runs
    Then it reports nothing
    And the receiver root "timer" is not imported from a better-effect module

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a call on another binding or on an alias is not followed
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        const same = lease
        same.release()
        other.release()
      })
      """
    When the rule runs
    Then it reports nothing
    And syntax alone does not follow the alias "same"

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { methods: 'release' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And the option { methods: [1] } and the unknown key { names: [] } are rejected the same way

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: applying the suggestion makes a second pass clean
    Given the source
      """ts
      const conns = pool({ size: 2 })
      op()(async () => {
        await using lease = await conns.lease('jobs')
        lease.release()
      })
      """
    When the rule runs and suggestion removeManualRelease is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      const conns = pool({ size: 8 })
      op()(async () => {
        await using lease = await conns.lease('search')
        lease.release()
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports manualRelease at 4:3 covering "lease.release()" with the same message text
    And hosts that apply suggestions offer removeManualRelease with the same output
    And no host crashes or needs type information
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noManualReleaseRule } from '../../src/rules/no-manual-release.ts';

// The rule never autofixes (`output: null`); the one editor suggestion `removeManualRelease` is asserted per
// report. The feature shows each source without imports (stated in the Background): every case prepends `HEAD`
// and the positions below are the feature's positions shifted by the head length. Each expected report names the
// text it covers; `invalid1` checks that text at the position, so a wrong column fails at load. Syntax only, so
// no typed table. Idempotency: the harness adds none for suggestions, so the second-pass scenario is a valid case.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-manual-release';

const HEAD = [
  "import { op, resource } from '@better-effect/core';",
  "import { pool, semaphore } from '@better-effect/sync';",
  'declare function work(...args: unknown[]): Promise<void>;',
  'declare function makeDir(): Promise<string>;',
  'declare function removeDir(dir: string): Promise<void>;',
];

/** One expected report: position in the feature source, covered text, and the suggestion output body (if any). */
type Hit = readonly [line: number, column: number, covering: string, fixed?: readonly string[]];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering, fixed]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1))
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    return {
      messageId: 'manualRelease',
      line: head.length + line,
      column,
      ...(fixed === undefined
        ? {}
        : {
            suggestions: [{ messageId: 'removeManualRelease', output: lines(...head, ...fixed) }],
          }),
    };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  extra: { head?: readonly string[]; options?: unknown[] } = {},
): InvalidCase {
  const head = extra.head ?? HEAD;
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

function valid1(
  name: string,
  body: readonly string[],
  extra: { head?: readonly string[]; options?: unknown[] } = {},
): ValidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...(extra.head ?? HEAD), ...body),
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

const poolHead = ['const conns = pool({ size: 4 })'];

const valid: ValidCase[] = [
  valid1(
    'the methods option replaces the default list',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('queue')",
      '  lease.dispose()',
      '})',
    ],
    { options: [{ methods: ['release'] }] },
  ),
  valid1(
    'a handle that the block releases and nobody touches is valid',
    [
      ...poolHead,
      'op()(async ({ use }) => {',
      "  await using lease = await conns.lease('db')",
      '  using permit = gate.acquire()',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  await work(lease.value, dir.value)',
      '})',
    ],
    { head: [...HEAD, 'const gate = semaphore(2)'] },
  ),
  valid1(
    'release on an object that is not a better-effect handle is valid',
    [
      'op()(async () => {',
      '  const lock = makeLock()',
      '  await work()',
      '  lock.release()',
      '  lock[Symbol.dispose]()',
      '})',
    ],
    { head: [...HEAD, "import { makeLock } from 'some-lib';"] },
  ),
  valid1(
    'an acquire of another library is not a permit',
    ['op()(async () => {', '  using t = timer.acquire()', '  t[Symbol.dispose]()', '})'],
    { head: [...HEAD, "import { timer } from 'some-lib';"] },
  ),
  valid1(
    'a call on another binding or on an alias is not followed',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  const same = lease',
      '  same.release()',
      '  other.release()',
      '})',
    ],
    { head: [...HEAD, 'declare const other: { release(): void };'] },
  ),
  valid1('applying the suggestion makes a second pass clean', [
    'const conns = pool({ size: 2 })',
    'op()(async () => {',
    "  await using lease = await conns.lease('jobs')",
    '})',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a lease declared with await using is also released by hand',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  await work(lease.value)',
      '  lease.release()',
      '})',
    ],
    [
      [
        5,
        3,
        'lease.release()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('db')",
          '  await work(lease.value)',
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'a permit declared with using is disposed by hand',
    [
      'const gate = semaphore(2)',
      'op()(async () => {',
      '  using permit = gate.acquire()',
      '  await work()',
      '  permit[Symbol.dispose]()',
      '})',
    ],
    [
      [
        5,
        3,
        'permit[Symbol.dispose]()',
        [
          'const gate = semaphore(2)',
          'op()(async () => {',
          '  using permit = gate.acquire()',
          '  await work()',
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'an awaited async disposal of a resource handle is removed with its await',
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  await work(dir.value)',
      '  await dir[Symbol.asyncDispose]()',
      '})',
    ],
    [
      [
        4,
        9,
        'dir[Symbol.asyncDispose]()',
        [
          'op()(async ({ use }) => {',
          '  await using dir = await use(resource(makeDir, removeDir))',
          '  await work(dir.value)',
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'a permit bound with const is reported without a suggestion',
    [
      'const gate = semaphore(2)',
      'op()(async () => {',
      '  const permit = gate.acquire()',
      '  await work()',
      '  permit[Symbol.dispose]()',
      '})',
    ],
    [[5, 3, 'permit[Symbol.dispose]()']],
  ),
  invalid1(
    'the release is an expression inside another statement',
    [
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  const done = await work(dir.value)',
      '  done && dir.release()',
      '})',
    ],
    [[4, 11, 'dir.release()']],
  ),
  invalid1(
    'a manual release in a callback is reported, the arrow body is not a statement',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  queueMicrotask(() => lease.release())',
      '})',
    ],
    [[4, 24, 'lease.release()']],
  ),
  invalid1(
    'each manual call is reported on its own',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('db')",
      '  lease.release()',
      '  lease.release()',
      '})',
    ],
    [
      [
        4,
        3,
        'lease.release()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('db')",
          '  lease.release()',
          '})',
        ],
      ],
      [
        5,
        3,
        'lease.release()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('db')",
          '  lease.release()',
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'dispose is a default method name',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('cache')",
      '  lease.dispose()',
      '})',
    ],
    [
      [
        4,
        3,
        'lease.dispose()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('cache')",
          '})',
        ],
      ],
    ],
  ),
  invalid1(
    'the methods option can name another method',
    [
      ...poolHead,
      'op()(async () => {',
      "  await using lease = await conns.lease('files')",
      '  lease.close()',
      '})',
    ],
    [
      [
        4,
        3,
        'lease.close()',
        [
          ...poolHead,
          'op()(async () => {',
          "  await using lease = await conns.lease('files')",
          '})',
        ],
      ],
    ],
    { options: [{ methods: ['close'] }] },
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    [
      'const conns = pool({ size: 8 })',
      'op()(async () => {',
      "  await using lease = await conns.lease('search')",
      '  lease.release()',
      '})',
    ],
    [
      [
        4,
        3,
        'lease.release()',
        [
          'const conns = pool({ size: 8 })',
          'op()(async () => {',
          "  await using lease = await conns.lease('search')",
          '})',
        ],
      ],
    ],
  ),
];

runRuleCases(NAME, noManualReleaseRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-manual-release options', () => {
  it('[no-manual-release] accepts no option and a list of method names', () => {
    expect(acceptsOptions(NAME, noManualReleaseRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noManualReleaseRule, [{ methods: ['close'] }])).toBe(true);
  });
  it('[no-manual-release] rejects a string, a non-string entry and an unknown key', () => {
    expect(acceptsOptions(NAME, noManualReleaseRule, [{ methods: 'release' }])).toBe(false);
    expect(acceptsOptions(NAME, noManualReleaseRule, [{ methods: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, noManualReleaseRule, [{ names: [] }])).toBe(false);
  });
});
