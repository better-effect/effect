import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnmappedFailureRule } from '../../src/rules/no-unmapped-failure.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-unmapped-failure';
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
    name: '[no-unmapped-failure] typed valid: a precise record, `as const`, a precise assertion and a typed constant',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      "interface Forbidden { readonly _tag: 'Forbidden' }",
      'declare const getUser10: Op<string, NotFound | Forbidden>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'const statuses = { NotFound: 404, Forbidden: 403 };',
      'opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } });',
      'opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } as const });',
      'opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } as { NotFound: number; Forbidden: number } });',
      'opRoute(getUser10, { failures: statuses });',
    ),
  },
  {
    name: '[no-unmapped-failure] typed valid: `failures` on an unrelated call and a recipe call without `failures`',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser11: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly other?: unknown }): void;',
      'declare function unrelated(op: unknown, options: { readonly failures: unknown }): void;',
      'unrelated(getUser11, { failures: {} as any });',
      'opRoute(getUser11, { other: {} as any });',
      'opRoute(getUser11, {});',
    ),
  },
  {
    name: '[no-unmapped-failure] typed exceptional: an argument that is not an object literal is not judged',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser12: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: unknown): void;',
      'declare const options: { readonly failures: any };',
      'opRoute(getUser12, options);',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'typed: a bracketed `failures` key is judged like the plain key',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      "opRoute(getUser, { ['failures']: {} as any });",
    ),
    [at('widenedFailures', 5, 20, "['failures']: {} as any", undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: `failures: {} as any` is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      "interface Forbidden { readonly _tag: 'Forbidden' }",
      'declare const getUser: Op<string, NotFound | Forbidden>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser, { failures: {} as any });',
    ),
    [at('widenedFailures', 6, 20, 'failures: {} as any', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a `Record<string, number>` assertion is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      "interface Forbidden { readonly _tag: 'Forbidden' }",
      'declare const getUser2: Op<string, NotFound | Forbidden>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser2, { failures: { NotFound: 404, Forbidden: 403 } as Record<string, number> });',
    ),
    [at('widenedFailures', 6, 21, 'failures: { NotFound: 404', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a shorthand property whose variable is a `Record` is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser3: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const failures: Record<string, number>;',
      'opRoute(getUser3, { failures });',
    ),
    [at('widenedFailures', 6, 21, 'failures }', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a variable with a string index signature is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser4: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const table: { [tag: string]: number };',
      'opRoute(getUser4, { failures: table });',
    ),
    [at('widenedFailures', 6, 21, 'failures: table', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a spread of an `any` value makes the whole record `any` and is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser5: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const loose: any;',
      'opRoute(getUser5, { failures: { NotFound: 404, ...loose } });',
    ),
    [at('widenedFailures', 6, 21, 'failures: { NotFound: 404, ...loose }', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a member call whose property is a route function name is recognised',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser6: Op<string, NotFound>;',
      'declare const recipes: { opHandler(op: unknown, options: { readonly failures: unknown }): void };',
      'recipes.opHandler(getUser6, { failures: {} as any });',
    ),
    [at('widenedFailures', 5, 31, 'failures: {} as any', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a function imported from an `airlocks` directory is a recipe call',
    lines(
      "import type { Op } from '@better-effect/core';",
      "import { makeRoute } from './airlocks/http.ts';",
      "import { makeOther } from './other/http.ts';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser7: Op<string, NotFound>;',
      'makeRoute(getUser7, { failures: {} as any });',
      'makeOther(getUser7, { failures: {} as any });',
    ),
    [at('widenedFailures', 6, 23, 'failures: {} as any', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: the option `routeFunctions` replaces the default names',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser8: Op<string, NotFound>;',
      'declare function defineRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'defineRoute(getUser8, { failures: {} as any });',
      'opRoute(getUser8, { failures: {} as any });',
    ),
    [at('widenedFailures', 6, 25, 'failures: {} as any', undefined)],
    null,
    { options: [{ routeFunctions: ['defineRoute'] }] },
  ),
  invalid1(
    'typed: the option `recipeDirs` replaces the default directory',
    lines(
      "import type { Op } from '@better-effect/core';",
      "import { fromRecipes } from './recipes/http.ts';",
      "import { fromAirlocks } from './airlocks/http.ts';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser9: Op<string, NotFound>;',
      'fromRecipes(getUser9, { failures: {} as any });',
      'fromAirlocks(getUser9, { failures: {} as any });',
    ),
    [at('widenedFailures', 6, 25, 'failures: {} as any', undefined)],
    null,
    { options: [{ recipeDirs: ['recipes'] }] },
  ),
  invalid1(
    'typed host parity: the typed host reports, untyped hosts stay silent',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface Gone { readonly _tag: 'Gone' }",
      'declare const retire: Op<string, Gone>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(retire, { failures: {} as any });',
    ),
    [at('widenedFailures', 5, 19, 'failures: {} as any', undefined)],
    null,
    {},
  ),
];

// Type information: the typed table runs in ESLint only (projectService against test/fixtures/typed).
runRuleCases(NAME, noUnmappedFailureRule, { valid, invalid }, { hosts: ['eslint'], typed: true });

// Without a program (oxlint, ESLint without a project service) the rule must stay silent and must not crash.
const untyped: ValidCase[] = [
  {
    name: '[no-unmapped-failure] exceptional, no type information: nothing is reported and nothing crashes',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Teapot { readonly _tag: 'Teapot' }",
      'declare const brew: Op<string, Teapot>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(brew, { failures: {} as any });',
    ),
  },
  {
    name: '[no-unmapped-failure] typed host parity: the typed host reports, untyped hosts stay silent (untyped hosts stay silent)',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Gone { readonly _tag: 'Gone' }",
      'declare const retire: Op<string, Gone>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(retire, { failures: {} as any });',
    ),
  },
];

runRuleCases(
  NAME,
  noUnmappedFailureRule,
  { valid: untyped, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-unmapped-failure options', () => {
  it('[no-unmapped-failure] invalid options are configuration errors', () => {
    for (const accepted of [{}, { routeFunctions: ['opRoute'] }, { recipeDirs: ['airlocks'] }]) {
      expect(acceptsOptions(NAME, noUnmappedFailureRule, [accepted])).toBe(true);
    }
    const rejections: readonly unknown[] = [
      { routeFunctions: 'opRoute' },
      { recipeDirs: [1] },
      { unknown: [] },
    ];
    for (const rejected of rejections) {
      expect(acceptsOptions(NAME, noUnmappedFailureRule, [rejected])).toBe(false);
    }
  });
});
