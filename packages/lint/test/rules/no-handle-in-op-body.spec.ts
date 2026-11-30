/*
# @better-effect/no-handle-in-op-body

Enforcer rule, backlog batch D (plan row #20, QG-10 guarantee G7, S-wire-01, S-wire-09, DL-32; task T-956). `memo`, `batch`, `lazy`, `keyed` and `wire` return a handle that owns state: a cache, a batching queue, a lazily built value, a dependency graph. The state is useful only when the handle is created once and shared. Created inside an op body, every call of the op builds a new handle, so nothing is ever shared or hit, and a `wire` graph built per call builds (and later closes) its resources per call. Create the handle once at module level or in a `wire` factory.

Status of the API: `memo` exists in `@better-effect/cache` and `wire` in `@better-effect/wire`. `batch`, `lazy` and `keyed` are later waves; they are matched by exported name, so those branches stay dormant until the exports exist (precedent T-805, T-811). Spec fixtures are text only.

Rule contract:
- Severity `warn` (catalogue row `no-handle-in-op-body`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `none`: where the handle belongs is a design choice.
- Message id `handleInOpBody`, reported on the call expression that creates the handle (start at the callee). Text (catalogue): "`memo`, `batch`, `lazy`, `keyed` or `wire` is created inside an op, so every run builds a new cache. Fix: Create it once in a `wire` factory or at module level".
- Recognised call: the callee is an export of a `@better-effect/*` module whose exported name is listed in the option `names`: a named import (`memo(load)`, an alias such as `import { memo as cache }` is followed by its exported name `memo`), or a namespace member (`cacheNs.memo(load)`). The call is lexically inside the body function of an `op(...)(...)` call (`op` from `@better-effect/core`), including nested functions of that body. For an op nested in an op, the call is reported once.
- Options: `{ names?: string[] }`, default constant `DEFAULT_HANDLE_NAMES = ['memo', 'batch', 'lazy', 'keyed', 'wire']`. A custom array replaces the default (names are exported names, not local aliases). Entries are strings; no other keys.
- Not reported: a handle created at module level or in a `wire` factory outside any op body, a function of the same name from another library (React `memo`), a local function or a shadowing local binding of that name, a call whose exported name is not in `names`, a handle that is only used inside the op (`cached(id)` is a call of the handle, not its creation).
- Q: a handle created inside a `wire` factory that itself sits inside an op body is reported (the op body is the enclosing scope), the same as any other creation there.
- Factory op (T-1334, router upgrade T-852 run 2): `wire` runs an op that a factory returns once per build, with the deps of the build, so the body of that op is the factory body and a handle made directly there is made once per wiring. Migration writes factories in this form (`signingSecret: () => op('name')(async ({ use, deps }) => { const cache = memo(...); return { ... } })`), because the factory reads its deps from the op context. A factory op is an `op(...)(body)` call that is the value of an arrow (expression body, or the `return` of its block) or of a function expression, which is itself the value of a member of an object literal whose members are all functions (a factory map, spreads allowed), and that map is the first argument of `wire(...)`, the initializer of a variable, or the value an arrow or function returns (`satisfies` and `as` wrappers are looked through). The call is not reported when the nearest op body around it is a factory op. An op nested in a factory op, such as the service member `get: op(...)(...)`, is an op as before and still reports. A map that holds a non-function member, an object that is an argument of another call, and an op built by a plain function that no map holds are not factory ops.

```gherkin
@rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32 @enforcer
Feature: @better-effect/no-handle-in-op-body

  Background:
    Given the rule "@better-effect/no-handle-in-op-body" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "op" is imported from "@better-effect/core"
    And "memo" is imported from "@better-effect/cache"
    And "wire" is imported from "@better-effect/wire"

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: a memo is created inside an op body
    Given the source
      """ts
      op()(async ({ use }) => {
        const cached = memo(load)
        return await use(cached(id))
      })
      """
    When the rule runs
    Then it reports handleInOpBody at 2:18 covering "memo(load)"
    And the report has no suggestions

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: a wire graph is built inside an op
    Given the source
      """ts
      op()(async () => {
        const deps = wire(factories)
        return deps
      })
      """
    When the rule runs
    Then it reports handleInOpBody at 2:16 covering "wire(factories)"

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: batch, lazy and keyed are matched by their exported names
    Given "batch" and "keyed" are imported from "@better-effect/cache"
    And "lazy" is imported from "@better-effect/wire"
    And the source
      """ts
      op()(async () => {
        const b = batch(loadMany)
        const l = lazy(() => makeThing())
        const k = keyed(loadOne)
        return [b, l, k]
      })
      """
    When the rule runs
    Then it reports handleInOpBody at 2:13 covering "batch(loadMany)"
    And it reports handleInOpBody at 3:13 covering "lazy(() => makeThing())"
    And it reports handleInOpBody at 4:13 covering "keyed(loadOne)"

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: an aliased import is followed by its exported name
    Given "memo" is imported as "cache" from "@better-effect/cache"
    And the source
      """ts
      op()(async () => {
        const hit = cache(load)
        return hit
      })
      """
    When the rule runs
    Then it reports handleInOpBody at 2:15 covering "cache(load)"

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: a namespace member is followed
    Given "cacheNs" is imported as a namespace from "@better-effect/cache"
    And the source
      """ts
      op()(async () => {
        const hit = cacheNs.memo(load)
        return hit
      })
      """
    When the rule runs
    Then it reports handleInOpBody at 2:15 covering "cacheNs.memo(load)"

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: a handle created in a callback inside the op body is still inside the op
    Given the source
      """ts
      op()(async () => {
        const handlers = ids.map((id) => memo(() => load(id)))
        return handlers
      })
      """
    When the rule runs
    Then it reports handleInOpBody at 2:36 covering "memo(() => load(id))"

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: an op nested in an op reports the call once
    Given the source
      """ts
      op()(async ({ use }) => {
        const inner = op()(async () => {
          const c = memo(load)
          return c
        })
        return await use(inner)
      })
      """
    When the rule runs
    Then it reports handleInOpBody at 3:15 covering "memo(load)"
    And there is exactly one report

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: a handle created once at module level or in a wire factory is valid
    Given the source
      """ts
      const cached = memo(load)
      const deps = wire({
        db: () => makePool(),
        lookup: () => memo(loadOne),
      })
      op()(async ({ use }) => {
        return await use(cached(id))
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-handle-in-op-body @T-1334 @router:src/secrets.ts:26
  Scenario: a memo created in the op that a wire factory returns is valid
    Given the source
      """ts
      const app = wire({
        secret: () => op('secret')(async ({ deps }) => {
          const cache = memo(load)
          return { read: (key) => cache(key) }
        }),
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-handle-in-op-body @T-1334 @router:src/targets.ts:122
  Scenario: the factory map is a constant, a returned map or a satisfies expression
    Given the sources
      """ts
      export const layer = {
        table: () => op('table')(async () => memo(load)),
      }
      export const make = () => ({
        table: function () {
          return op('table')(async () => memo(load))
        },
      })
      export const typed = {
        table: () => { return op('table')(async () => wire(factories)) },
      } satisfies Factories
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-handle-in-op-body @T-1334
  Scenario: an op nested in the factory op still reports its handle
    Given the source
      """ts
      export const layer = {
        secret: () => op('secret')(async () => {
          return {
            get: op('get')(async () => {
              const hit = memo(load)
              return hit
            }),
          }
        }),
      }
      """
    When the rule runs
    Then it reports handleInOpBody at 5:21 covering "memo(load)"
    And there is exactly one report

  @fix:none @rule:no-handle-in-op-body @T-1334
  Scenario: an op that only looks like a factory entry still reports (exceptional)
    Given the sources
      """ts
      const handlers = { count: 1, build: () => op('build')(async () => memo(load)) }
      register({ build: () => op('build')(async () => memo(load)) })
      const build = () => op('build')(async () => memo(load))
      """
    When the rule runs
    Then it reports handleInOpBody at 1:67, 2:49 and 3:45, each covering "memo(load)", for the three memo calls: a map with a value member that is not a function, an object handed to another call, and a function that no map holds

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: a memo of another library is valid
    Given "memo" is imported from "react"
    And the source
      """ts
      op()(async () => {
        const view = memo(Component)
        return view
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: a local function named memo shadows the import
    Given the source
      """ts
      op()(async () => {
        const memo = (f) => f
        const same = memo(load)
        return same
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: using a handle inside the op is not creating one
    Given the source
      """ts
      const cached = memo(load)
      op()(async () => {
        const first = await cached(1)
        const second = await cached(2)
        return [first, second]
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: the names option replaces the default list, a wire call is then not reported
    Given the rule option { names: ['memo'] }
    And the source
      """ts
      op()(async () => {
        const deps = wire(factories)
        const hit = memo(load)
        return [deps, hit]
      })
      """
    When the rule runs
    Then it reports handleInOpBody at 3:15 covering "memo(load)"
    And the wire call on line 2 is not reported

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: an empty names option disables the rule
    Given the rule option { names: [] }
    And the source
      """ts
      op()(async () => {
        const hit = memo(loadAll)
        return hit
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { names: 'memo' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And { names: [3] } and the unknown key { handles: [] } are rejected the same way

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: the same report on a second run of the same source
    Given the source
      """ts
      op()(async () => {
        const slow = memo(loadSlow)
        return slow
      })
      """
    When the rule runs twice on the same source
    Then both runs report handleInOpBody at 2:16 covering "memo(loadSlow)"
    And no fix or suggestion is offered in either run

  @fix:none @rule:no-handle-in-op-body @phase3 @catalogue:20 @DL-32
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      op()(async () => {
        const quick = memo(loadQuick)
        return quick
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports handleInOpBody at 2:17 covering "memo(loadQuick)" with the same message text
    And no host crashes or needs type information
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noHandleInOpBodyRule } from '../../src/rules/no-handle-in-op-body.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends a head and the positions below are the feature's positions
// shifted by the head length. Dormant branches (`batch`, `lazy`, `keyed`) use the documented module names
// `@better-effect/cache` and `@better-effect/wire`. Each expected report names the text it covers; `invalid1`
// checks that text at the position, so a wrong column fails at load. Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-handle-in-op-body';

const DECLS = [
  'declare function load(...args: unknown[]): unknown;',
  'declare function loadOne(...args: unknown[]): unknown;',
  'declare function loadMany(...args: unknown[]): unknown;',
  'declare function loadAll(): unknown;',
  'declare function loadSlow(): unknown;',
  'declare function loadQuick(): unknown;',
  'declare function makeThing(): unknown;',
  'declare function makePool(): unknown;',
  'declare const factories: unknown;',
  'type Factories = Record<string, () => unknown>;',
  'declare const Component: unknown;',
  'declare const ids: readonly number[];',
  'declare const id: number;',
];
const OP = "import { op } from '@better-effect/core';";
const MEMO = "import { memo } from '@better-effect/cache';";
const WIRE = "import { wire } from '@better-effect/wire';";
const HEAD = [OP, MEMO, WIRE, ...DECLS];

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
    return { messageId: 'handleInOpBody', line: head.length + line, column };
  });
}

interface Extra {
  readonly head?: readonly string[];
  readonly options?: unknown[];
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  extra: Extra = {},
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

function valid1(name: string, body: readonly string[], extra: Extra = {}): ValidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...(extra.head ?? HEAD), ...body),
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

const valid: ValidCase[] = [
  valid1('a memo created in the op that a wire factory returns is valid', [
    'const app = wire({',
    "  secret: () => op('secret')(async ({ deps }) => {",
    '    const cache = memo(load)',
    '    return { read: (key) => cache(key) }',
    '  }),',
    '})',
  ]),
  valid1('the factory map is a constant, a returned map or a satisfies expression', [
    'export const layer = {',
    "  table: () => op('table')(async () => memo(load)),",
    '}',
    'export const make = () => ({',
    '  table: function () {',
    "    return op('table')(async () => memo(load))",
    '  },',
    '})',
    'export const typed = {',
    "  table: () => { return op('table')(async () => wire(factories)) },",
    '} satisfies Factories',
  ]),
  valid1('a handle created once at module level or in a wire factory is valid', [
    'const cached = memo(load)',
    'const deps = wire({',
    '  db: () => makePool(),',
    '  lookup: () => memo(loadOne),',
    '})',
    'op()(async ({ use }) => {',
    '  return await use(cached(id))',
    '})',
  ]),
  valid1(
    'a memo of another library is valid',
    ['op()(async () => {', '  const view = memo(Component)', '  return view', '})'],
    { head: [OP, "import { memo } from 'react';", WIRE, ...DECLS] },
  ),
  valid1('a local function named memo shadows the import', [
    'op()(async () => {',
    '  const memo = (f) => f',
    '  const same = memo(load)',
    '  return same',
    '})',
  ]),
  valid1('using a handle inside the op is not creating one', [
    'const cached = memo(load)',
    'op()(async () => {',
    '  const first = await cached(1)',
    '  const second = await cached(2)',
    '  return [first, second]',
    '})',
  ]),
  valid1(
    'an empty names option disables the rule',
    ['op()(async () => {', '  const hit = memo(loadAll)', '  return hit', '})'],
    { options: [{ names: [] }] },
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'an op nested in the factory op still reports its handle',
    [
      'export const layer = {',
      "  secret: () => op('secret')(async () => {",
      '    return {',
      "      get: op('get')(async () => {",
      '        const hit = memo(load)',
      '        return hit',
      '      }),',
      '    }',
      '  }),',
      '}',
    ],
    [[5, 21, 'memo(load)']],
  ),
  invalid1(
    'an op that only looks like a factory entry still reports',
    [
      "const handlers = { count: 1, build: () => op('build')(async () => memo(load)) }",
      "register({ build: () => op('build')(async () => memo(load)) })",
      "const build = () => op('build')(async () => memo(load))",
    ],
    [
      [1, 67, 'memo(load)'],
      [2, 49, 'memo(load)'],
      [3, 45, 'memo(load)'],
    ],
    { head: [...HEAD, 'declare function register(...args: unknown[]): unknown;'] },
  ),
  invalid1(
    'a memo is created inside an op body',
    [
      'op()(async ({ use }) => {',
      '  const cached = memo(load)',
      '  return await use(cached(id))',
      '})',
    ],
    [[2, 18, 'memo(load)']],
  ),
  invalid1(
    'a wire graph is built inside an op',
    ['op()(async () => {', '  const deps = wire(factories)', '  return deps', '})'],
    [[2, 16, 'wire(factories)']],
  ),
  invalid1(
    'batch, lazy and keyed are matched by their exported names',
    [
      'op()(async () => {',
      '  const b = batch(loadMany)',
      '  const l = lazy(() => makeThing())',
      '  const k = keyed(loadOne)',
      '  return [b, l, k]',
      '})',
    ],
    [
      [2, 13, 'batch(loadMany)'],
      [3, 13, 'lazy(() => makeThing())'],
      [4, 13, 'keyed(loadOne)'],
    ],
    {
      head: [
        OP,
        "import { memo, batch, keyed } from '@better-effect/cache';",
        "import { wire, lazy } from '@better-effect/wire';",
        ...DECLS,
      ],
    },
  ),
  invalid1(
    'an aliased import is followed by its exported name',
    ['op()(async () => {', '  const hit = cache(load)', '  return hit', '})'],
    [[2, 15, 'cache(load)']],
    { head: [OP, "import { memo as cache } from '@better-effect/cache';", WIRE, ...DECLS] },
  ),
  invalid1(
    'a namespace member is followed',
    ['op()(async () => {', '  const hit = cacheNs.memo(load)', '  return hit', '})'],
    [[2, 15, 'cacheNs.memo(load)']],
    { head: [OP, "import * as cacheNs from '@better-effect/cache';", WIRE, ...DECLS] },
  ),
  invalid1(
    'a handle created in a callback inside the op body is still inside the op',
    [
      'op()(async () => {',
      '  const handlers = ids.map((id) => memo(() => load(id)))',
      '  return handlers',
      '})',
    ],
    [[2, 36, 'memo(() => load(id))']],
  ),
  invalid1(
    'an op nested in an op reports the call once',
    [
      'op()(async ({ use }) => {',
      '  const inner = op()(async () => {',
      '    const c = memo(load)',
      '    return c',
      '  })',
      '  return await use(inner)',
      '})',
    ],
    [[3, 15, 'memo(load)']],
  ),
  invalid1(
    'the names option replaces the default list, a wire call is then not reported',
    [
      'op()(async () => {',
      '  const deps = wire(factories)',
      '  const hit = memo(load)',
      '  return [deps, hit]',
      '})',
    ],
    [[3, 15, 'memo(load)']],
    { options: [{ names: ['memo'] }] },
  ),
  invalid1(
    'the same report on a second run of the same source',
    ['op()(async () => {', '  const slow = memo(loadSlow)', '  return slow', '})'],
    [[2, 16, 'memo(loadSlow)']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['op()(async () => {', '  const quick = memo(loadQuick)', '  return quick', '})'],
    [[2, 17, 'memo(loadQuick)']],
  ),
];

runRuleCases(NAME, noHandleInOpBodyRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-handle-in-op-body options', () => {
  it('[no-handle-in-op-body] accepts no option and a list of exported names', () => {
    expect(acceptsOptions(NAME, noHandleInOpBodyRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noHandleInOpBodyRule, [{ names: ['memo'] }])).toBe(true);
  });
  it('[no-handle-in-op-body] rejects a string, a non-string entry and an unknown key', () => {
    expect(acceptsOptions(NAME, noHandleInOpBodyRule, [{ names: 'memo' }])).toBe(false);
    expect(acceptsOptions(NAME, noHandleInOpBodyRule, [{ names: [3] }])).toBe(false);
    expect(acceptsOptions(NAME, noHandleInOpBodyRule, [{ handles: [] }])).toBe(false);
  });
});
