import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { loopChecksSignalRule } from '../../src/rules/loop-checks-signal.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] valid: loops that await, read the signal or yield',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(i: number): number;',
      'declare function yieldNow(): Promise<void>;',
      'declare const more: () => boolean;',
      'export const awaits = op()(async ({ use, signal }) => {',
      '  let i = 0;',
      '  while (more()) {',
      '    await use(op()(async () => work(i++)));',
      '  }',
      '  while (more()) {',
      '    signal.throwIfAborted();',
      '    work(i++);',
      '  }',
      '  while (!signal.aborted) {',
      '    work(i++);',
      '  }',
      '  do {',
      '    work(i++);',
      '    await yieldNow();',
      '  } while (more());',
      '  for (;;) {',
      '    work(i++);',
      '    await yieldNow();',
      '  }',
      '});',
    ),
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] valid: loops outside an op body and inside nested functions of one',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(i: number): number;',
      'declare const more: () => boolean;',
      'export function plain(): number {',
      '  let i = 0;',
      '  while (more()) {',
      '    work(i++);',
      '  }',
      '  return i;',
      '}',
      'export const main = op()(async () => {',
      '  const spin = (): number => {',
      '    let i = 0;',
      '    while (more()) {',
      '      work(i++);',
      '    }',
      '    return i;',
      '  };',
      '  return [1, 2].map(spin);',
      '});',
    ),
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] valid: `for...of` and `for...in` are not checked by default',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(x: number): number;',
      'declare const xs: readonly number[];',
      'declare const bag: Record<string, number>;',
      'export const main = op()(async ({ signal }) => {',
      '  let total = 0;',
      '  for (const x of xs) {',
      '    total += work(x);',
      '  }',
      '  for (const key in bag) {',
      '    total += work(bag[key] ?? 0);',
      '  }',
      '  return total;',
      '});',
    ),
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] option `includeForOf: true` still accepts `for await` and loops that await',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(x: number): number;',
      'declare const stream: AsyncIterable<number>;',
      'declare const items: readonly Promise<number>[];',
      'export const main = op()(async ({ signal }) => {',
      '  for await (const x of stream) {',
      '    work(x);',
      '  }',
      '  for (const p of items) {',
      '    work(await p);',
      '  }',
      '});',
    ),
    options: [{ includeForOf: true }],
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] idempotent: the code produced by the suggestion is clean',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function tick(): void;',
      'export const pump = op()(async ({ signal }) => {',
      '  while (true) {',
      '    signal.throwIfAborted();',
      '    tick();',
      '  }',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a `while` loop with no await and no signal read is reported and offered the check',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(i: number): number;',
      'export const sum = op()(async ({ signal }) => {',
      '  let total = 0;',
      '  let i = 0;',
      '  while (i < 1000000) {',
      '    total += work(i++);',
      '  }',
      '  return total;',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 6, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function work(i: number): number;',
            'export const sum = op()(async ({ signal }) => {',
            '  let total = 0;',
            '  let i = 0;',
            '  while (i < 1000000) {',
            '    signal.throwIfAborted();',
            '    total += work(i++);',
            '  }',
            '  return total;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a body on one line gets the check inline after the brace',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(i: number): number;',
      'export const sum = op()(async ({ signal }) => {',
      '  let total = 0, i = 0, n = 10;',
      '  while (i < n) { total += work(i++); }',
      '  return total;',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 5, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function work(i: number): number;',
            'export const sum = op()(async ({ signal }) => {',
            '  let total = 0, i = 0, n = 10;',
            '  while (i < n) { signal.throwIfAborted(); total += work(i++); }',
            '  return total;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a braceless `for (;;)` body becomes a block holding the check',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function step(): void;',
      'export const spin = op()(async ({ signal }) => {',
      '  for (;;) step();',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 4, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function step(): void;',
            'export const spin = op()(async ({ signal }) => {',
            '  for (;;) {',
            '    signal.throwIfAborted();',
            '    step();',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a `do...while` loop with the signal under an alias uses the alias',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function poll(): boolean;',
      'export const waitReady = op()(async ({ signal: stop }) => {',
      '  let ready = false;',
      '  do {',
      '    ready = poll();',
      '  } while (!ready);',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 5, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function poll(): boolean;',
            'export const waitReady = op()(async ({ signal: stop }) => {',
            '  let ready = false;',
            '  do {',
            '    stop.throwIfAborted();',
            '    ready = poll();',
            '  } while (!ready);',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a C-style `for` loop through the context identifier gives `ctx.signal`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function crunch(i: number): void;',
      'export const heavy = op()(async (ctx) => {',
      '  for (let i = 0; i < 1e9; i++) {',
      '    crunch(i);',
      '  }',
      '  return ctx.deps;',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 4, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function crunch(i: number): void;',
            'export const heavy = op()(async (ctx) => {',
            '  for (let i = 0; i < 1e9; i++) {',
            '    ctx.signal.throwIfAborted();',
            '    crunch(i);',
            '  }',
            '  return ctx.deps;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] exceptional: an op body without a signal binding is reported, no suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function next(q: number[]): void;',
      'export const drain = op()(async ({ deps }) => {',
      '  const queue = [1, 2, 3];',
      '  while (queue.length > 0) {',
      '    next(queue);',
      '  }',
      '  return deps;',
      '});',
    ),
    errors: [suggest(reportAt('loopIgnoresSignal', 5, 3), [])],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] exceptional: two nested unchecked loops give two reports',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function cell(a: number, b: number): void;',
      'export const grid = op()(async ({ signal }) => {',
      '  let a = 0, b = 0;',
      '  while (a < 10) {',
      '    b = 0;',
      '    while (b < 10) {',
      '      cell(a, b++);',
      '    }',
      '    a++;',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 5, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function cell(a: number, b: number): void;',
            'export const grid = op()(async ({ signal }) => {',
            '  let a = 0, b = 0;',
            '  while (a < 10) {',
            '    signal.throwIfAborted();',
            '    b = 0;',
            '    while (b < 10) {',
            '      cell(a, b++);',
            '    }',
            '    a++;',
            '  }',
            '});',
          ),
        },
      ]),
      suggest(reportAt('loopIgnoresSignal', 7, 5), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function cell(a: number, b: number): void;',
            'export const grid = op()(async ({ signal }) => {',
            '  let a = 0, b = 0;',
            '  while (a < 10) {',
            '    b = 0;',
            '    while (b < 10) {',
            '      signal.throwIfAborted();',
            '      cell(a, b++);',
            '    }',
            '    a++;',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] option `includeForOf: true` reports `for...of` and `for...in` loops',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(x: number): number;',
      'declare const items: readonly number[];',
      'declare const table: Record<string, number>;',
      'export const main = op()(async ({ signal }) => {',
      '  for (const x of items) {',
      '    work(x);',
      '  }',
      '  for (const key in table) {',
      '    work(table[key] ?? 0);',
      '  }',
      '});',
    ),
    options: [{ includeForOf: true }],
    errors: [
      suggest(reportAt('loopIgnoresSignal', 6, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function work(x: number): number;',
            'declare const items: readonly number[];',
            'declare const table: Record<string, number>;',
            'export const main = op()(async ({ signal }) => {',
            '  for (const x of items) {',
            '    signal.throwIfAborted();',
            '    work(x);',
            '  }',
            '  for (const key in table) {',
            '    work(table[key] ?? 0);',
            '  }',
            '});',
          ),
        },
      ]),
      suggest(reportAt('loopIgnoresSignal', 9, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function work(x: number): number;',
            'declare const items: readonly number[];',
            'declare const table: Record<string, number>;',
            'export const main = op()(async ({ signal }) => {',
            '  for (const x of items) {',
            '    work(x);',
            '  }',
            '  for (const key in table) {',
            '    signal.throwIfAborted();',
            '    work(table[key] ?? 0);',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function bump(): number;',
      'export const counter = op()(async ({ signal }) => {',
      '  let count = 0, limit = 99;',
      '  while (count < limit) {',
      '    count = bump();',
      '  }',
      '  return count;',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 5, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function bump(): number;',
            'export const counter = op()(async ({ signal }) => {',
            '  let count = 0, limit = 99;',
            '  while (count < limit) {',
            '    signal.throwIfAborted();',
            '    count = bump();',
            '  }',
            '  return count;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'loop-checks-signal',
  loopChecksSignalRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('loop-checks-signal options', () => {
  const accepts = (...options: unknown[]): boolean =>
    acceptsOptions('loop-checks-signal', loopChecksSignalRule, options);
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  it('[loop-checks-signal] invalid options are rejected by the schema', () => {
    expect(accepts({ includeForOf: 'yes' })).toBe(false);
    expect(accepts({ includeForOf: 1 })).toBe(false);
    expect(accepts({ strict: true })).toBe(false);
    expect(accepts({}, {})).toBe(false);
    expect(accepts()).toBe(true);
    expect(accepts({})).toBe(true);
    expect(accepts({ includeForOf: true })).toBe(true);
    expect(accepts({ includeForOf: false })).toBe(true);
  });
});
