import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { ValidCase } from '../harness.ts';
import { acceptsOptions } from '../support/options.ts';
import { rules } from '../../src/rules/index.ts';
import { presets } from '../../src/presets.ts';
import { rowOf } from '../../src/catalogue.ts';
import type { PresetName } from '../../src/catalogue/row-types.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';

const RULE_ID = 'check-signal-in-loops';
const registered: YagniRule | undefined = rules[RULE_ID];
if (registered === undefined) {
  panic(new Error(`${RULE_ID} is not registered under its new name`));
}

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[check-signal-in-loops] valid: loops that await, read the signal or yield',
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
    name: '[check-signal-in-loops] valid: loops outside an op body and inside nested functions of one',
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
    name: '[check-signal-in-loops] valid: `for...of` and `for...in` are not checked by default',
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
    name: '[check-signal-in-loops] option `includeForOf: true` still accepts `for await` and loops that await',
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
    name: '[check-signal-in-loops] idempotent: the code produced by the suggestion is clean',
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

runRuleCases(RULE_ID, registered, { valid, invalid: [] }, { hosts: ['eslint', 'oxlint'] });

describe('check-signal-in-loops options', () => {
  const accepts = (...options: unknown[]): boolean => acceptsOptions(RULE_ID, registered, options);
  it('[check-signal-in-loops] invalid options are rejected by the schema', () => {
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

describe('check-signal-in-loops registration', () => {
  const OLD_ID = 'loop-checks-signal';
  const warned: readonly PresetName[] = ['recommended', 'adopt'];
  const errored: readonly PresetName[] = ['strict', 'migrate-from-effect'];
  it('[Q23] registers check-signal-in-loops only under its new name, at warn in recommended and adopt and at error in strict and migrate-from-effect', () => {
    expect(registered).toBeDefined();
    expect(Object.keys(rules)).not.toContain(OLD_ID);
    for (const name of warned) {
      expect(presets[name][`@better-effect/${RULE_ID}`]).toBe('warn');
    }
    for (const name of errored) {
      expect(presets[name][`@better-effect/${RULE_ID}`]).toBe('error');
    }
    for (const name of [...warned, ...errored]) {
      expect(presets[name][`@better-effect/${OLD_ID}`]).toBeUndefined();
    }
    expect(rowOf(RULE_ID)).toMatchObject({ status: 'built', renamedFrom: OLD_ID });
    expect(rowOf(OLD_ID)).toBeUndefined();
  });
});
