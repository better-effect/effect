import { describe, expect, it } from '@rstest/core';
import {
  MAPPINGS_HASH_UNAVAILABLE,
  loadGeneratedNames,
  loadMappingTable,
  loadMessageKeys,
  loadMessageKeyWins,
} from '../src/mapping-table.ts';
import { valueOfOp } from './support/op-value.ts';

const OUTCOMES: readonly string[] = ['exact', 'inferred', 'defaulted', 'fallback'];
const CONFIDENCES: readonly string[] = ['high', 'medium', 'low'];

describe('[mapping-table]', () => {
  it('[MT-01] [regression] the installed lint package gives a hashed table of complete rows', async () => {
    const { hash, rows } = await valueOfOp(loadMappingTable());
    expect(hash).not.toBe(MAPPINGS_HASH_UNAVAILABLE);
    expect(hash).not.toBe('');
    expect(rows.size).toBeGreaterThan(0);
    for (const row of rows.values()) {
      expect(typeof row.group).toBe('string');
      expect(OUTCOMES).toContain(row.outcome);
      expect(CONFIDENCES).toContain(row.confidence);
    }
  });

  it('[MT-02] [regression] the message keys are a filled map of strings', async () => {
    const keys = await valueOfOp(loadMessageKeys());
    expect(keys.size).toBeGreaterThan(0);
    for (const value of keys.values()) expect(typeof value).toBe('string');
  });

  it('[MT-03] [regression] the winning message keys are a filled set of strings', async () => {
    const wins = await valueOfOp(loadMessageKeyWins());
    expect(wins.size).toBeGreaterThan(0);
    for (const id of wins) expect(typeof id).toBe('string');
  });

  it('[MT-04] [regression] every generated name has a name, a module and a type-only flag', async () => {
    const names = await valueOfOp(loadGeneratedNames());
    expect(names.length).toBeGreaterThan(0);
    for (const row of names) {
      expect([typeof row.name, typeof row.module, typeof row.typeOnly]).toStrictEqual([
        'string',
        'string',
        'boolean',
      ]);
    }
  });
});
