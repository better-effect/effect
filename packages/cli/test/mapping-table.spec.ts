import { describe, expect, it } from '@rstest/core';
import {
  MAPPINGS_HASH_UNAVAILABLE,
  loadGeneratedNames,
  loadMappingTable,
  loadMessageKeys,
  loadMessageKeyWins,
} from '../src/mapping-table.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  GENERATED_NAMES,
  MAPPING,
  MAPPING_HASH,
  MESSAGE_KEYS,
  MESSAGE_KEY_WINS,
} from '@better-effect/lint/internal';

const OUTCOMES: readonly string[] = ['exact', 'inferred', 'defaulted', 'fallback'];
const CONFIDENCES: readonly string[] = ['high', 'medium', 'low'];

describe('[mapping-table]', () => {
  it('[MT-01] the installed lint package gives a hashed table of complete rows', async () => {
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

  it('[MT-02] the message keys are a filled map of strings', async () => {
    const keys = await valueOfOp(loadMessageKeys());
    expect(keys.size).toBeGreaterThan(0);
    for (const value of keys.values()) expect(typeof value).toBe('string');
  });

  it('[MT-03] the winning message keys are a filled set of strings', async () => {
    const wins = await valueOfOp(loadMessageKeyWins());
    expect(wins.size).toBeGreaterThan(0);
    for (const id of wins) expect(typeof id).toBe('string');
  });

  it('[MT-04] every generated name has a name, a module and a type-only flag', async () => {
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

  it('[MT-23] the table of the installed lint package has the rows and the hash of its internal entry', async () => {
    const { hash, rows } = await valueOfOp(loadMappingTable());
    expect(hash).toBe(MAPPING_HASH);
    expect(
      [...rows].map(([key, row]) => ({
        key,
        group: row.group,
        outcome: row.outcome,
        confidence: row.confidence,
      })),
    ).toStrictEqual(
      MAPPING.map((row) => ({
        key: row.key,
        group: row.group,
        outcome: row.outcome,
        confidence: row.confidence,
      })),
    );
  });

  it('[MT-24] the message keys of the installed lint package are those of its internal entry', async () => {
    const keys = await valueOfOp(loadMessageKeys());
    expect(keys).toStrictEqual(new Map(Object.entries(MESSAGE_KEYS)));
  });

  it('[MT-25] the winning message keys of the installed lint package are those of its internal entry', async () => {
    const wins = await valueOfOp(loadMessageKeyWins());
    expect(wins).toStrictEqual(new Set(MESSAGE_KEY_WINS));
  });

  it('[MT-26] the generated names of the installed lint package are those of its internal entry', async () => {
    const names = await valueOfOp(loadGeneratedNames());
    expect(names).toStrictEqual([...GENERATED_NAMES]);
  });
});
