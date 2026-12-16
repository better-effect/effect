import { fail } from 'node:assert/strict';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { NamedError } from '@better-effect/core';
import type {
  loadGeneratedNames,
  loadMappingTable,
  loadMessageKeys,
  loadMessageKeyWins,
} from '../src/mapping-table.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

interface Loaders {
  readonly loadMappingTable: typeof loadMappingTable;
  readonly loadMessageKeys: typeof loadMessageKeys;
  readonly loadMessageKeyWins: typeof loadMessageKeyWins;
  readonly loadGeneratedNames: typeof loadGeneratedNames;
}

class LintGone extends NamedError('LintGone')<{ readonly message: string }> {}

const NOTHING = {
  table: { hash: 'unavailable', rows: new Map() },
  keys: new Map(),
  wins: new Set(),
  names: [],
};

async function loadersWith(lint: () => Readonly<Record<string, unknown>>): Promise<Loaders> {
  rs.doMock('@better-effect/lint', lint);
  rs.resetModules();
  return await import('../src/mapping-table.ts');
}

async function everyValueOf(loaders: Loaders): Promise<unknown> {
  return {
    table: await promiseOfOp(loaders.loadMappingTable()),
    keys: await promiseOfOp(loaders.loadMessageKeys()),
    wins: await promiseOfOp(loaders.loadMessageKeyWins()),
    names: await promiseOfOp(loaders.loadGeneratedNames()),
  };
}

afterEach(() => {
  rs.doUnmock('@better-effect/lint');
  rs.resetModules();
});

describe('[mapping-table] fallbacks', () => {
  it('[MT-05] [regression] a lint package with no table gives every empty value', async () => {
    const loaders = await loadersWith(() => ({}));
    expect(await everyValueOf(loaders)).toStrictEqual(NOTHING);
  });

  it('[MT-06] [regression] a malformed entry is skipped and a mixed list keeps its strings', async () => {
    const valid = { key: 'kept', group: 'g', outcome: 'exact', confidence: 'high' };
    const loaders = await loadersWith(() => ({
      MAPPING_HASH: 'h1',
      MAPPING: [
        7,
        null,
        'text',
        { ...valid, key: 4 },
        { ...valid, key: 'odd-outcome', outcome: 'other' },
        { key: 'no-confidence', group: 'g', outcome: 'exact' },
        {
          ...valid,
          semantics: ['a', 1],
          decisions: [2, 'DL-1'],
          introduces: ['n', null],
          target: 5,
        },
      ],
    }));
    const { rows } = await promiseOfOp(loaders.loadMappingTable());
    expect([...rows]).toStrictEqual([
      [
        'kept',
        {
          group: 'g',
          outcome: 'exact',
          confidence: 'high',
          semantics: ['a'],
          decisions: ['DL-1'],
          introduces: ['n'],
          row: { id: 'kept', ref: '' },
        },
      ],
    ]);
  });

  it('[MT-07] [regression] a lint package that fails on import gives every empty value', async () => {
    const loaders = await loadersWith(() => fail(new LintGone({ message: 'not installed' })));
    expect(await everyValueOf(loaders)).toStrictEqual(NOTHING);
  });

  it('[MT-08] [regression] a hash or type-only flag of the wrong type falls back', async () => {
    const loaders = await loadersWith(() => ({
      MAPPING_HASH: 42,
      GENERATED_NAMES: [
        { name: 'a', module: 'm', typeOnly: 'yes' },
        { name: 'b', module: 'm', typeOnly: true },
      ],
    }));
    expect((await promiseOfOp(loaders.loadMappingTable())).hash).toBe('unavailable');
    expect(await promiseOfOp(loaders.loadGeneratedNames())).toStrictEqual([
      { name: 'a', module: 'm', typeOnly: false },
      { name: 'b', module: 'm', typeOnly: true },
    ]);
  });
});
