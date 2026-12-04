import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noHandleInOpBodyRule } from '../../src/rules/no-handle-in-op-body.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends a head and the positions below are the feature's positions
// shifted by the head length. Dormant branches (`batch`, `lazy`, `resourceMap`) use the documented module names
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
    'batch, lazy and resourceMap are matched by their exported names',
    [
      'op()(async () => {',
      '  const b = batch(loadMany)',
      '  const l = lazy(() => makeThing())',
      '  const k = resourceMap(loadOne)',
      '  return [b, l, k]',
      '})',
    ],
    [
      [2, 13, 'batch(loadMany)'],
      [3, 13, 'lazy(() => makeThing())'],
      [4, 13, 'resourceMap(loadOne)'],
    ],
    {
      head: [
        OP,
        "import { memo, batch } from '@better-effect/cache';",
        "import { wire, lazy, resourceMap } from '@better-effect/wire';",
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
