import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUseInStreamCallbackRule } from '../../src/rules/no-use-in-stream-callback.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-use-in-stream-callback';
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
    name: '[no-use-in-stream-callback] valid, the callback returns the op',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "import { forEach, mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'declare function enrich(x: number): Op<string>;',
      'export const a9 = forEach(src, (x) => save(x));',
      'export const b9 = mapOp(src, async (x) => enrich(x));',
    ),
  },
  {
    name: '[no-use-in-stream-callback] valid, `forEach` of an array or of another module is not judged',
    code: lines(
      "import { use } from '@better-effect/core';",
      "import { forEach } from 'rxjs-like-lib';",
      'declare const list: number[];',
      'declare const src: Iterable<number>;',
      'list.forEach((x) => use(x as never));',
      'forEach(src, (x) => use(x as never));',
    ),
  },
  {
    name: '[no-use-in-stream-callback] valid, a `use` that is not the core `use` is not judged',
    code: lines(
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'const use = (value: number): number => value + 1;',
      'export const a10 = forEach(src, (x) => use(x));',
    ),
  },
  {
    name: '[no-use-in-stream-callback] exceptional, a callback held in an identifier and a `use` nested deeper are not judged',
    code: lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'const handler = (x: number) => use(save(x));',
      'export const a11 = forEach(src, handler);',
      'export const b11 = forEach(src, (x) => [use(save(x))]);',
    ),
  },
  {
    name: '[no-use-in-stream-callback] valid, a callback that already returns the op in block form is stable',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<string>;',
      'declare function archive(x: string): Op<void>;',
      'export const all12 = forEach(src, (x) => {',
      '  return archive(x);',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    '`forEach(src, (x) => use(save(x)))` is fixed to return the op',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all = forEach(src, (x) => use(save(x)));',
    ),
    [at('useInStreamCallback', 6, 40, 'use(save(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all = forEach(src, (x) => save(x));',
    ),
    {},
  ),
  invalid1(
    '`mapOp` with an async callback and `await use(...)` loses `async` and `await`',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function enrich(x: number): Op<string>;',
      'export const rows = mapOp(src, async (x) => await use(enrich(x)));',
    ),
    [at('useInStreamCallback', 6, 51, 'use(enrich(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function enrich(x: number): Op<string>;',
      'export const rows = mapOp(src, (x) => enrich(x));',
    ),
    {},
  ),
  invalid1(
    '`async` stays when the op expression itself awaits',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function prepare(x: number): Promise<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all2 = forEach(src, async (x) => await use(save(await prepare(x))));',
    ),
    [at('useInStreamCallback', 7, 53, 'use(save(await prepare(x)))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function prepare(x: number): Promise<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all2 = forEach(src, async (x) => save(await prepare(x)));',
    ),
    {},
  ),
  invalid1(
    'a block body with a single `return await use(...)` keeps its block',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all3 = forEach(src, async (x) => {',
      '  return await use(save(x));',
      '});',
    ),
    [at('useInStreamCallback', 7, 16, 'use(save(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all3 = forEach(src, (x) => {',
      '  return save(x);',
      '});',
    ),
    {},
  ),
  invalid1(
    'a function expression with a single `return use(...)` is fixed',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all4 = forEach(src, function (x) {',
      '  return use(save(x));',
      '});',
    ),
    [at('useInStreamCallback', 7, 10, 'use(save(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all4 = forEach(src, function (x) {',
      '  return save(x);',
      '});',
    ),
    {},
  ),
  invalid1(
    'the `use` of an op context is recognised and the options argument of `mapOp` is kept',
    lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const main = op()(async ({ use }) => {',
      '  return await use(mapOp(src, (x) => use(save(x)), { concurrency: 4 }));',
      '});',
    ),
    [at('useInStreamCallback', 7, 38, 'use(save(x))', undefined)],
    lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const main = op()(async ({ use }) => {',
      '  return await use(mapOp(src, (x) => save(x), { concurrency: 4 }));',
      '});',
    ),
    {},
  ),
  invalid1(
    'a renamed import of `forEach` is recognised',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach as each } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all5 = each(src, (x) => use(save(x)));',
    ),
    [at('useInStreamCallback', 6, 38, 'use(save(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach as each } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all5 = each(src, (x) => save(x));',
    ),
    {},
  ),
  invalid1(
    'an object-literal op expression is wrapped in parentheses in an expression body',
    lines(
      "import { use } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare const build: () => Promise<number>;',
      'export const all6 = forEach(src, () => use({ run: build }));',
    ),
    [at('useInStreamCallback', 5, 40, 'use({ run: build })', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare const build: () => Promise<number>;',
      'export const all6 = forEach(src, () => ({ run: build }));',
    ),
    {},
  ),
  invalid1(
    'a block body with other statements is reported without a fix',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all7 = forEach(src, async (x) => {',
      "  console.log('saving', x);",
      '  return await use(save(x));',
      '});',
    ),
    [at('useInStreamCallback', 8, 16, 'use(save(x))', undefined)],
    null,
    {},
  ),
  invalid1(
    'same output in all hosts',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const feed: AsyncIterable<string>;',
      'declare function publish(item: string): Op<void>;',
      'export const pump = forEach(feed, (item) => use(publish(item)));',
    ),
    [at('useInStreamCallback', 6, 45, 'use(publish(item))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const feed: AsyncIterable<string>;',
      'declare function publish(item: string): Op<void>;',
      'export const pump = forEach(feed, (item) => publish(item));',
    ),
    {},
  ),
];

runRuleCases(NAME, noUseInStreamCallbackRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-use-in-stream-callback options', () => {
  it('[no-use-in-stream-callback] the rule has no options: none is accepted, any object is rejected', () => {
    expect(acceptsOptions(NAME, noUseInStreamCallbackRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUseInStreamCallbackRule, [{ unknown: true }])).toBe(false);
  });
});
