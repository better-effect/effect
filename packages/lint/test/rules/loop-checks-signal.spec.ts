import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { ValidCase } from '../harness.ts';
import { acceptsOptions } from '../support/options.ts';
import { loopChecksSignalRule } from '../../src/rules/loop-checks-signal.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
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

runRuleCases(
  'loop-checks-signal',
  loopChecksSignalRule,
  { valid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('loop-checks-signal options', () => {
  const accepts = (...options: unknown[]): boolean =>
    acceptsOptions('loop-checks-signal', loopChecksSignalRule, options);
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
