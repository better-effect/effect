import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noPlatformDuplicateRule } from '../../src/rules/no-platform-duplicate.ts';

const NAME = 'no-platform-duplicate';
const lines = (...rows: string[]): string => rows.join('\n');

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
      panic(
        new Error(`bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`),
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
    name: '[no-platform-duplicate] an unused import of a known pair is not reported',
    code: lines("import defer from 'p-defer';", 'export const nothing = 1;'),
  },
  {
    name: '[no-platform-duplicate] valid, `timers/promises` outside an op is not judged',
    code: lines(
      "import { setTimeout as pause } from 'timers/promises';",
      'export const nap = (): Promise<void> => pause(10);',
    ),
  },
  {
    name: '[no-platform-duplicate] valid, the platform function itself and unlisted library functions',
    code: lines(
      "import { get } from 'lodash';",
      "import { v7 } from 'uuid';",
      "export const a2 = (x: { a: number }) => structuredClone(get(x, 'a'));",
      'export const b2 = (): string => v7();',
    ),
  },
  {
    name: '[no-platform-duplicate] exceptional, a local function with the same name and a namespace import are not judged',
    code: lines(
      "import * as _ from 'lodash';",
      'const cloneDeep = (x: unknown): unknown => x;',
      'export const a3 = cloneDeep(1);',
      'export const b3 = _.cloneDeep({ a: 1 });',
    ),
  },
];

const DEFAULT_PAIR = {
  pairs: [{ module: 'lodash', name: 'default', platform: 'structuredClone', fixable: true }],
};

const invalid: InvalidCase[] = [
  invalid1(
    '[NPD-5334-1] @DL-34 default stays when its only named sibling is removed',
    lines("import lib, { cloneDeep } from 'lodash';", 'export const copy = cloneDeep(lib);'),
    [at('platformDuplicate', 2, 21, 'cloneDeep(lib)', undefined)],
    lines("import lib from 'lodash';", 'export const copy = structuredClone(lib);'),
    {},
  ),
  invalid1(
    '[NPD-5334-2] @DL-34 a trailing comma stays valid when the only named sibling is removed',
    lines("import lib, { cloneDeep, } from 'lodash';", 'export const copy = cloneDeep(lib);'),
    [at('platformDuplicate', 2, 21, 'cloneDeep(lib)', undefined)],
    lines("import lib from 'lodash';", 'export const copy = structuredClone(lib);'),
    {},
  ),
  invalid1(
    '[NPD-5334-3] @DL-34 comments with braces stay once and in order around the removed sibling',
    lines(
      "import lib, { /* } */ cloneDeep as dup /* { */ } from /* } */ 'lodash';",
      'export const copy = dup(lib);',
    ),
    [at('platformDuplicate', 2, 21, 'dup(lib)', undefined)],
    lines(
      "import lib /* } */ /* { */ from /* } */ 'lodash';",
      'export const copy = structuredClone(lib);',
    ),
    {},
  ),
  invalid1(
    '[NPD-5334-4] @DL-34 a line comment and CRLF stay around the removed sibling',
    lines(
      "import lib, { cloneDeep, // }\r\n} from 'lodash';",
      'export const copy = cloneDeep(lib);',
    ),
    [at('platformDuplicate', 3, 21, 'cloneDeep(lib)', undefined)],
    lines("import lib // }\r\nfrom 'lodash';", 'export const copy = structuredClone(lib);'),
    {},
  ),
  invalid1(
    '[NPD-5334-5] @DL-34 a compact import keeps its comment and a following parenthesized expression',
    lines("import lib/* keep } */,{cloneDeep}from'lodash'", '(cloneDeep(lib));'),
    [at('platformDuplicate', 2, 2, 'cloneDeep(lib)', undefined)],
    lines("import lib /* keep } */ from'lodash'", '(structuredClone(lib));'),
    {},
  ),
  invalid1(
    '[NPD-5334-6] [regression] @DL-34 a middle named removal keeps the default and other named imports',
    lines(
      "import lib, { get, cloneDeep } from 'lodash';",
      "export const copy = cloneDeep(get(lib, 'a'));",
    ),
    [at('platformDuplicate', 2, 21, "cloneDeep(get(lib, 'a'))", undefined)],
    lines(
      "import lib, { get } from 'lodash';",
      "export const copy = structuredClone(get(lib, 'a'));",
    ),
    {},
  ),
  invalid1(
    '[NPD-5334-7] [regression] @DL-34 a nested reference keeps the mixed import and only the callee changes',
    lines(
      "import lib, { cloneDeep } from 'lodash';",
      'export const copy = cloneDeep([cloneDeep]);',
    ),
    [at('platformDuplicate', 2, 21, 'cloneDeep([cloneDeep])', undefined)],
    lines(
      "import lib, { cloneDeep } from 'lodash';",
      'export const copy = structuredClone([cloneDeep]);',
    ),
    {},
  ),
  invalid1(
    '[NPD-5334-8] [regression] @DL-34 an inner platform parameter shadows the outer binding and prevents a fix',
    lines(
      "import { cloneDeep } from 'lodash';",
      'const structuredClone = (value: unknown): unknown => value;',
      'export const copy = (structuredClone) => cloneDeep(1);',
    ),
    [
      at('platformDuplicate', 3, 42, 'cloneDeep(1)', {
        name: 'cloneDeep',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    null,
    {},
  ),
  invalid1(
    '[NPD-5334-9] [regression] @DL-34 a type-only platform name reports without fixing the import',
    lines(
      "import { cloneDeep } from 'lodash';",
      "import type { structuredClone } from './types.ts';",
      'export const copy = cloneDeep({ value: 1 });',
    ),
    [at('platformDuplicate', 3, 21, 'cloneDeep({ value: 1 })', undefined)],
    null,
    {},
  ),
  invalid1(
    '[NPD-5334-10] @DL-34 two calls are fixed and the removed import appears once before an array line',
    lines("import lib, { cloneDeep } from 'lodash';", '[cloneDeep(lib), cloneDeep(lib)];'),
    [
      at('platformDuplicate', 2, 2, 'cloneDeep(lib)', undefined),
      at('platformDuplicate', 2, 18, 'cloneDeep(lib)', undefined),
    ],
    lines("import lib from 'lodash';", '[structuredClone(lib), structuredClone(lib)];'),
    {},
  ),
  invalid1(
    '[NPD-5334-11] @DL-34 a following template literal with a brace stays separate',
    lines("import lib, { cloneDeep } from 'lodash';", '`{${cloneDeep(lib)}}`;'),
    [at('platformDuplicate', 2, 5, 'cloneDeep(lib)', undefined)],
    lines("import lib from 'lodash';", '`{${structuredClone(lib)}}`;'),
    {},
  ),
  invalid1(
    '[NPD-5334-12] @DL-34 a removed default leaves its only named sibling',
    lines("import clone, { get } from 'lodash';", 'export const copy = clone(get);'),
    [
      at('platformDuplicate', 2, 21, 'clone(get)', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines("import { get } from 'lodash';", 'export const copy = structuredClone(get);'),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-13] @DL-34 a removed default leaves every named sibling',
    lines("import clone, { get, map } from 'lodash';", 'export const copy = clone(get);'),
    [
      at('platformDuplicate', 2, 21, 'clone(get)', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines("import { get, map } from 'lodash';", 'export const copy = structuredClone(get);'),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-14] @DL-34 a removed default leaves a type sibling',
    lines("import clone, { type T } from 'lodash';", 'export const copy = clone({} as T);'),
    [
      at('platformDuplicate', 2, 21, 'clone({} as T)', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines("import { type T } from 'lodash';", 'export const copy = structuredClone({} as T);'),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-15] @DL-34 comments between a removed default and named list stay in order',
    lines(
      "import clone /* { */, /* } */ { get } from 'lodash';",
      'export const copy = clone(get);',
    ),
    [
      at('platformDuplicate', 2, 21, 'clone(get)', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines(
      "import /* { */ /* } */ { get } from 'lodash';",
      'export const copy = structuredClone(get);',
    ),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-16] @DL-34 a line comment before the named list stays with CRLF',
    lines("import clone, // {\r\n{ get } from 'lodash';", 'export const copy = clone(get);'),
    [
      at('platformDuplicate', 3, 21, 'clone(get)', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines("import // {\r\n{ get } from 'lodash';", 'export const copy = structuredClone(get);'),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-17] @DL-34 a compact default removal preserves the named list before an array line',
    lines("import clone,{get}from'lodash'", '[clone(get)];'),
    [
      at('platformDuplicate', 2, 2, 'clone(get)', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines("import {get}from'lodash'", '[structuredClone(get)];'),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-18] [regression] @DL-34 a removed default leaves a namespace import unchanged',
    lines("import clone, * as all from 'lodash';", 'export const copy = clone(all);'),
    [
      at('platformDuplicate', 2, 21, 'clone(all)', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines("import * as all from 'lodash';", 'export const copy = structuredClone(all);'),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-19] [regression] @DL-34 a named removal keeps the default and remaining named sibling',
    lines(
      "import lib, { cloneDeep, get } from 'lodash';",
      "export const copy = cloneDeep(get(lib, 'a'));",
    ),
    [at('platformDuplicate', 2, 21, "cloneDeep(get(lib, 'a'))", undefined)],
    lines(
      "import lib, { get } from 'lodash';",
      "export const copy = structuredClone(get(lib, 'a'));",
    ),
    {},
  ),
  invalid1(
    '[NPD-5334-20] [regression] @DL-34 a nested default reference keeps its import and only the callee changes',
    lines("import clone, { get } from 'lodash';", 'export const copy = clone([clone]);'),
    [
      at('platformDuplicate', 2, 21, 'clone([clone])', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines("import clone, { get } from 'lodash';", 'export const copy = structuredClone([clone]);'),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-21] [regression] @DL-34 a removed default with no sibling removes its import line',
    lines("import clone from 'lodash';", 'export const copy = clone({ value: 1 });'),
    [
      at('platformDuplicate', 2, 21, 'clone({ value: 1 })', {
        name: 'clone',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines('export const copy = structuredClone({ value: 1 });'),
    { options: [DEFAULT_PAIR] },
  ),
  invalid1(
    '[NPD-5334-22] @DL-34 import attributes keep their own braces when a named sibling is removed',
    lines(
      "import lib, { cloneDeep } from 'lodash' with { type: 'json' };",
      'export const copy = cloneDeep(lib);',
    ),
    [at('platformDuplicate', 2, 21, 'cloneDeep(lib)', undefined)],
    lines(
      "import lib from 'lodash' with { type: 'json' };",
      'export const copy = structuredClone(lib);',
    ),
    {},
  ),
  invalid1(
    '`cloneDeep(x)` becomes `structuredClone(x)` and the import disappears',
    lines(
      "import { cloneDeep } from 'lodash';",
      'export const copy = (x: { a: number }) => cloneDeep(x);',
    ),
    [
      at('platformDuplicate', 2, 43, 'cloneDeep(x)', {
        name: 'cloneDeep',
        module: 'lodash',
        platform: 'structuredClone',
      }),
    ],
    lines('export const copy = (x: { a: number }) => structuredClone(x);'),
    {},
  ),
  invalid1(
    'another specifier of the same import stays',
    lines(
      "import { cloneDeep, get } from 'lodash';",
      "export const read = (x: { a: number }) => get(cloneDeep(x), 'a');",
    ),
    [at('platformDuplicate', 2, 47, 'cloneDeep(x)', undefined)],
    lines(
      "import { get } from 'lodash';",
      "export const read = (x: { a: number }) => get(structuredClone(x), 'a');",
    ),
    {},
  ),
  invalid1(
    '`lodash-es` is a known module too, and a renamed import is followed',
    lines(
      "import { cloneDeep as copy } from 'lodash-es';",
      'export const dup = (x: { a: number }) => copy(x);',
    ),
    [
      at('platformDuplicate', 2, 42, 'copy(x)', {
        name: 'copy',
        module: 'lodash-es',
        platform: 'structuredClone',
      }),
    ],
    lines('export const dup = (x: { a: number }) => structuredClone(x);'),
    {},
  ),
  invalid1(
    'two calls of `v4` are both fixed and the import is removed once',
    lines("import { v4 } from 'uuid';", 'export const ids = [v4(), v4()];'),
    [
      at('platformDuplicate', 2, 21, 'v4()', undefined),
      at('platformDuplicate', 2, 27, 'v4()', undefined),
    ],
    lines('export const ids = [crypto.randomUUID(), crypto.randomUUID()];'),
    {},
  ),
  invalid1(
    'a call and a non-call reference: the call is fixed, the import is kept',
    lines(
      "import { cloneDeep } from 'lodash';",
      'export const one = (x: number[]) => cloneDeep(x);',
      'export const many = (xs: number[][]) => xs.map(cloneDeep);',
    ),
    [at('platformDuplicate', 2, 37, 'cloneDeep(x)', undefined)],
    lines(
      "import { cloneDeep } from 'lodash';",
      'export const one = (x: number[]) => structuredClone(x);',
      'export const many = (xs: number[][]) => xs.map(cloneDeep);',
    ),
    {},
  ),
  invalid1(
    '`v4` with arguments has no platform equivalent, so there is no fix',
    lines(
      "import { v4 } from 'uuid';",
      'declare const options: { random: number[] };',
      'export const id = v4(options);',
    ),
    [at('platformDuplicate', 3, 19, 'v4(options)', undefined)],
    null,
    {},
  ),
  invalid1(
    '`cloneDeep` with a second argument is reported without a fix',
    lines(
      "import { cloneDeep } from 'lodash';",
      'declare const extra: unknown;',
      'export const dup2 = (x: { a: number }) => cloneDeep(x, extra);',
    ),
    [at('platformDuplicate', 3, 43, 'cloneDeep(x, extra)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a shadowed `crypto` makes the replacement unsafe, so there is no fix',
    lines(
      "import { v4 } from 'uuid';",
      'export function make(crypto: { randomUUID: () => number }): string {',
      '  void crypto;',
      '  return v4();',
      '}',
    ),
    [at('platformDuplicate', 4, 10, 'v4()', undefined)],
    null,
    {},
  ),
  invalid1(
    '`p-defer` is reported on its import specifier without a fix',
    lines("import defer from 'p-defer';", 'export const gate = defer<number>();'),
    [
      at('platformDuplicate', 1, 8, 'defer', {
        name: 'defer',
        module: 'p-defer',
        platform: 'Promise.withResolvers()',
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'polyfill packages for `AbortController` and `fetch` are reported on their imports',
    lines(
      "import { AbortController } from 'abort-controller';",
      "import nodeFetch from 'node-fetch';",
      "import crossFetch from 'cross-fetch';",
      'export const controller = new AbortController();',
      "export const a = nodeFetch('https://example.test/a');",
      "export const b = crossFetch('https://example.test/b');",
    ),
    [
      at('platformDuplicate', 1, 10, 'AbortController', {
        platform: 'AbortController',
        name: 'AbortController',
        module: 'abort-controller',
      }),
      at('platformDuplicate', 2, 8, 'nodeFetch', {
        platform: 'fetch',
        name: 'nodeFetch',
        module: 'node-fetch',
      }),
      at('platformDuplicate', 3, 8, 'crossFetch', {
        platform: 'fetch',
        name: 'crossFetch',
        module: 'cross-fetch',
      }),
    ],
    null,
    {},
  ),
  invalid1(
    '`setTimeout` of `timers/promises` inside an op points to core `sleep`',
    lines(
      "import { op } from '@better-effect/core';",
      "import { setTimeout as wait } from 'node:timers/promises';",
      'export const slow = op()(async () => {',
      '  await wait(100);',
      '  return 1;',
      '});',
    ),
    [
      at('platformDuplicate', 4, 9, 'wait(100)', {
        name: 'wait',
        module: 'node:timers/promises',
        platform: 'sleep',
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'the option `pairs` adds a fixable pair',
    lines(
      "import { clone } from 'lodash';",
      'export const shallow = (x: { a: number }) => clone(x);',
    ),
    [
      at('platformDuplicate', 2, 46, 'clone(x)', {
        module: 'lodash',
        platform: 'structuredClone',
        name: 'clone',
      }),
    ],
    lines('export const shallow = (x: { a: number }) => structuredClone(x);'),
    {
      options: [
        {
          pairs: [{ module: 'lodash', name: 'clone', platform: 'structuredClone', fixable: true }],
        },
      ],
    },
  ),
  invalid1(
    'the option `pairs` adds a pair that is not fixable',
    lines("import delay from 'delay';", 'export const nap2 = (): Promise<void> => delay(5);'),
    [at('platformDuplicate', 1, 8, 'delay', { module: 'delay', platform: 'sleep', name: 'delay' })],
    null,
    {
      options: [
        { pairs: [{ module: 'delay', name: 'default', platform: 'sleep', fixable: false }] },
      ],
    },
  ),
  invalid1(
    'same output in all hosts',
    lines(
      "import { cloneDeep } from 'lodash';",
      'export const frozen = (snapshot: { items: string[] }) => Object.freeze(cloneDeep(snapshot));',
    ),
    [at('platformDuplicate', 2, 72, 'cloneDeep(snapshot)', undefined)],
    lines(
      'export const frozen = (snapshot: { items: string[] }) => Object.freeze(structuredClone(snapshot));',
    ),
    {},
  ),
];

runRuleCases(NAME, noPlatformDuplicateRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-platform-duplicate options', () => {
  it('[no-platform-duplicate] invalid options are configuration errors', () => {
    for (const accepted of [
      {},
      { pairs: [{ module: 'a', name: 'b', platform: 'c', fixable: false }] },
    ]) {
      expect(acceptsOptions(NAME, noPlatformDuplicateRule, [accepted])).toBe(true);
    }
    for (const rejected of [
      { pairs: [{ module: 'a', name: 'b', platform: 'c' }] },
      { pairs: [{ module: 'a', name: 'b', platform: 'c', fixable: 'yes' }] },
      { pairs: 'lodash' },
    ] satisfies unknown[]) {
      expect(acceptsOptions(NAME, noPlatformDuplicateRule, [rejected])).toBe(false);
    }
  });
});
