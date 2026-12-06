import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noLeakyFailureBodyRule } from '../../src/rules/no-leaky-failure-body.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-leaky-failure-body';
const lines = (...rows: string[]): string => rows.join('\n');

/** One expected report; `covering` is the text the feature says the report starts at. */
interface Hit {
  readonly report: ExpectedReport;
  readonly covering: string;
}

interface HitSuggestion {
  readonly messageId: string;
  readonly output: string;
  readonly data?: Record<string, unknown>;
}

function at(
  messageId: string,
  line: number,
  column: number,
  covering: string,
  data?: Record<string, unknown>,
  suggestion?: HitSuggestion,
): Hit {
  return {
    covering,
    report: {
      messageId,
      line,
      column,
      ...(data === undefined ? {} : { data }),
      ...(suggestion === undefined ? {} : { suggestions: [suggestion] }),
    },
  };
}

function invalid1(
  title: string,
  code: string,
  hits: readonly Hit[],
  output: string | null,
  extra: { options?: unknown[]; filename?: string } = {},
): InvalidCase {
  const rows = code.split('\n');
  for (const hit of hits) {
    const { line, column } = hit.report;
    const row = rows[(line ?? 1) - 1] ?? '';
    if (!row.startsWith(hit.covering, (column ?? 1) - 1))
      throw new Error(
        `bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`,
      );
  }
  return {
    name: `[${NAME}] ${title}`,
    code,
    errors: hits.map((hit) => hit.report),
    output,
    ...(extra.options === undefined ? {} : { options: extra.options }),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-leaky-failure-body] typed valid: fields that exist only through the global `Error` do not count',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Plain extends Error { readonly _tag: 'Plain'; readonly id: string }",
      'declare const plain: Op<string, Plain>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(plain, { failures: { Plain: 500 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed valid: a mapper entry picks the public fields',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string; readonly id: string }",
      'declare const getUser2: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser2, { failures: { DbError: (e: DbError) => ({ status: 500, body: { id: e.id } }) } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed valid: a numeric entry for a failure without sensitive fields',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound'; readonly id: string }",
      'declare const getUser3: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser3, { failures: { NotFound: 404 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed valid: with the default list an `id` field is public',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Missing { readonly _tag: 'Missing'; readonly id: string }",
      'declare const fetchTwo: Op<string, Missing>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(fetchTwo, { failures: { Missing: 404 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed valid: an unrelated call, an entry whose key is not a tag of the op, and an `any` op',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const store2: Op<string, DbError>;',
      'declare const anyOp: any;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare function unrelated(op: unknown, options: { readonly failures: unknown }): void;',
      'unrelated(store2, { failures: { DbError: 500 } });',
      'opRoute(store2, { failures: { Teapot: 418 } });',
      'opRoute(anyOp, { failures: { DbError: 500 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed exceptional: computed keys, spreads and a `failures` value that is not an object literal are not judged',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const store3: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const shared: { readonly DbError: number };',
      "declare const key: 'DbError';",
      'opRoute(store3, { failures: { [key]: 500 } });',
      'opRoute(store3, { failures: { ...shared } });',
      'opRoute(store3, { failures: shared });',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'typed: a bracketed `failures` key is judged like the plain key',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const load: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      "opRoute(load, { ['failures']: { DbError: 500 } });",
    ),
    [at('leakyFailureBody', 5, 33, 'DbError: 500', { tag: 'DbError', field: 'sql' })],
    null,
    {},
  ),
  invalid1(
    'typed: a numeric entry for a failure with a `sql` field is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string; readonly id: string }",
      "interface NotFound { readonly _tag: 'NotFound'; readonly id: string }",
      'declare const getUser: Op<string, DbError | NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser, { failures: { DbError: 500, NotFound: 404 } });',
    ),
    [at('leakyFailureBody', 6, 32, 'DbError: 500', { tag: 'DbError', field: 'sql' })],
    null,
    {},
  ),
  invalid1(
    'typed: a string-literal key is matched like an identifier key',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const load: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      "opRoute(load, { failures: { 'DbError': 500 } });",
    ),
    [at('leakyFailureBody', 5, 29, "'DbError': 500", { tag: 'DbError', field: 'sql' })],
    null,
    {},
  ),
  invalid1(
    'typed: a number-typed constant counts as the shorthand',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly query: string }",
      'declare const save: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const SERVER_ERROR: number;',
      'opRoute(save, { failures: { DbError: SERVER_ERROR } });',
    ),
    [at('leakyFailureBody', 6, 29, 'DbError: SERVER_ERROR', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: with several sensitive fields the first of the option list is named in the data',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface AuthError { readonly _tag: 'AuthError'; readonly password: string; readonly token: string }",
      'declare const login: Op<string, AuthError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(login, { failures: { AuthError: 401 } });',
    ),
    [at('leakyFailureBody', 5, 30, 'AuthError: 401', { tag: 'AuthError', field: 'token' })],
    null,
    {},
  ),
  invalid1(
    'typed: a field that the failure type redeclares from `Error` counts',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface Wrapped extends Error { readonly _tag: 'Wrapped'; readonly cause: unknown }",
      'declare const call: Op<string, Wrapped>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(call, { failures: { Wrapped: 502 } });',
    ),
    [at('leakyFailureBody', 5, 29, 'Wrapped: 502', { tag: 'Wrapped', field: 'cause' })],
    null,
    {},
  ),
  invalid1(
    'typed exceptional: the option `sensitiveFields` replaces the list and changes the verdict',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface Missing { readonly _tag: 'Missing'; readonly id: string }",
      "interface Broken { readonly _tag: 'Broken'; readonly sql: string }",
      'declare const fetchOne: Op<string, Missing | Broken>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(fetchOne, { failures: { Missing: 404, Broken: 500 } });',
    ),
    [at('leakyFailureBody', 6, 33, 'Missing: 404', { tag: 'Missing', field: 'id' })],
    null,
    { options: [{ sensitiveFields: ['id'] }] },
  ),
  invalid1(
    'typed: a function imported from an `airlocks` directory is a recipe call',
    lines(
      "import type { Op } from '@better-effect/core';",
      "import { makeRoute } from './airlocks/http.ts';",
      "import { makeOther } from './other/http.ts';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const store: Op<string, DbError>;',
      'makeRoute(store, { failures: { DbError: 500 } });',
      'makeOther(store, { failures: { DbError: 500 } });',
    ),
    [at('leakyFailureBody', 6, 32, 'DbError: 500', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed host parity: the typed host reports, untyped hosts stay silent',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface Crashed { readonly _tag: 'Crashed'; readonly cause: unknown; readonly code: number }",
      'declare const run: Op<string, Crashed>;',
      'declare function opHandler(op: unknown, options: { readonly failures: unknown }): void;',
      'opHandler(run, { failures: { Crashed: 500 } });',
    ),
    [at('leakyFailureBody', 5, 30, 'Crashed: 500', undefined)],
    null,
    {},
  ),
];

// Type information: the typed table runs in ESLint only (projectService against test/fixtures/typed).
runRuleCases(NAME, noLeakyFailureBodyRule, { valid, invalid }, { hosts: ['eslint'], typed: true });

// Without a program (oxlint, ESLint without a project service) the rule must stay silent and must not crash.
const untyped: ValidCase[] = [
  {
    name: '[no-leaky-failure-body] exceptional, no type information: nothing is reported and nothing crashes',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Exploded { readonly _tag: 'Exploded'; readonly stack: string; readonly secret: string }",
      'declare const boom: Op<string, Exploded>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(boom, { failures: { Exploded: 500 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed host parity: the typed host reports, untyped hosts stay silent (untyped hosts stay silent)',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Crashed { readonly _tag: 'Crashed'; readonly cause: unknown; readonly code: number }",
      'declare const run: Op<string, Crashed>;',
      'declare function opHandler(op: unknown, options: { readonly failures: unknown }): void;',
      'opHandler(run, { failures: { Crashed: 500 } });',
    ),
  },
];

runRuleCases(
  NAME,
  noLeakyFailureBodyRule,
  { valid: untyped, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-leaky-failure-body options', () => {
  it('[no-leaky-failure-body] invalid options are configuration errors', () => {
    for (const accepted of [
      {},
      { sensitiveFields: ['sql'] },
      { routeFunctions: ['opRoute'] },
      { recipeDirs: ['airlocks'] },
    ]) {
      expect(acceptsOptions(NAME, noLeakyFailureBodyRule, [accepted])).toBe(true);
    }
    const rejections: readonly unknown[] = [
      { sensitiveFields: 'sql' },
      { sensitiveFields: [1] },
      { routeFunctions: 'opRoute' },
      { unknown: [] },
    ];
    for (const rejected of rejections) {
      expect(acceptsOptions(NAME, noLeakyFailureBodyRule, [rejected])).toBe(false);
    }
  });
});
