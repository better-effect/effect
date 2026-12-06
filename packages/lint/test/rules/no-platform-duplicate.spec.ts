import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noPlatformDuplicateRule } from '../../src/rules/no-platform-duplicate.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-platform-duplicate';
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

const invalid: InvalidCase[] = [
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
    const rejections: readonly unknown[] = [
      { pairs: [{ module: 'a', name: 'b', platform: 'c' }] },
      { pairs: [{ module: 'a', name: 'b', platform: 'c', fixable: 'yes' }] },
      { pairs: 'lodash' },
    ];
    for (const rejected of rejections) {
      expect(acceptsOptions(NAME, noPlatformDuplicateRule, [rejected])).toBe(false);
    }
  });
});
