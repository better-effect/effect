import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

type SetsNoneOf = (call: NodeRecord, index: number, keys: readonly string[]) => boolean;

const isSetsNoneOf = (value: unknown): value is SetsNoneOf => typeof value === 'function';

async function loadSetsNoneOf(): Promise<SetsNoneOf> {
  const specifier = new URL('../../src/kit/options.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'setsNoneOf');
  if (!isSetsNoneOf(found)) throw new Error('src/kit/options.ts exports no setsNoneOf');
  return found;
}

function callOf(source: string): NodeRecord {
  return asRecord(nodeOf(parse(source), 'CallExpression'));
}

describe('setsNoneOf', () => {
  it('[SN-01] an absent argument and an object without the key set none', async () => {
    const setsNoneOf = await loadSetsNoneOf();
    expect(setsNoneOf(callOf('f(x);'), 1, ['key'])).toBe(true);
    expect(setsNoneOf(callOf('f(x, { other: 1 });'), 1, ['key'])).toBe(true);
  });

  it('[SN-02] an object that names a key sets it', async () => {
    const setsNoneOf = await loadSetsNoneOf();
    expect(setsNoneOf(callOf('f(x, { key: 1 });'), 1, ['key'])).toBe(false);
    expect(setsNoneOf(callOf("f(x, { 'key': 1 });"), 1, ['key'])).toBe(false);
    expect(setsNoneOf(callOf('f(x, { second: 1 });'), 1, ['key', 'second'])).toBe(false);
  });

  it('[SN-03] an argument that may set any key is not known to set none', async () => {
    const setsNoneOf = await loadSetsNoneOf();
    expect(setsNoneOf(callOf('f(x, options);'), 1, ['key'])).toBe(false);
    expect(setsNoneOf(callOf('f(x, { ...rest });'), 1, ['key'])).toBe(false);
    expect(setsNoneOf(callOf('f(x, { [name]: 1 });'), 1, ['key'])).toBe(false);
  });

  it('[SN-04] a call record without arguments sets none', async () => {
    const setsNoneOf = await loadSetsNoneOf();
    expect(setsNoneOf({ type: 'CallExpression' }, 1, ['key'])).toBe(true);
  });
});
