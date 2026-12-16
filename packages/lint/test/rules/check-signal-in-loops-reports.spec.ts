import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { rules } from '../../src/rules/index.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';

const RULE_ID = 'check-signal-in-loops';
const registered: YagniRule | undefined = rules[RULE_ID];
if (registered === undefined) {
  panic(new Error(`${RULE_ID} is not registered under its new name`));
}

const lines = (...rows: string[]): string => rows.join('\n');

const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const invalid: InvalidCase[] = [
  {
    name: '[check-signal-in-loops] a `while` loop with no await and no signal read is reported and offered the check',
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
  {
    name: '[check-signal-in-loops] a body on one line gets the check inline after the brace',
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
  {
    name: '[check-signal-in-loops] a braceless `for (;;)` body becomes a block holding the check',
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
  {
    name: '[check-signal-in-loops] a `do...while` loop with the signal under an alias uses the alias',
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
  {
    name: '[check-signal-in-loops] a C-style `for` loop through the context identifier gives `ctx.signal`',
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
  {
    name: '[check-signal-in-loops] exceptional: an op body without a signal binding is reported, no suggestion',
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
  {
    name: '[check-signal-in-loops] exceptional: two nested unchecked loops give two reports',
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
  {
    name: '[check-signal-in-loops] option `includeForOf: true` reports `for...of` and `for...in` loops',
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
  {
    name: '[check-signal-in-loops] same output in all hosts',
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

runRuleCases(RULE_ID, registered, { valid: [], invalid }, { hosts: ['eslint', 'oxlint'] });
