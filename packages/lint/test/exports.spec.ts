/*
Feature: public entry of @better-effect/lint
  As the be CLI (and any tool that reads the migration table)
  I want the package entry to export the mapping table and its helpers
  So that a migration report can name the real group, outcome and confidence of every rewritten row and hash the table

  Scenario: the entry exports the mapping table
    When the package entry is loaded
    Then MAPPING is exported as a non-empty array of entries that equals the table of the mapping module

  Scenario: every exported entry carries what a report row needs
    Given the exported MAPPING
    Then each entry has a key, a group, an outcome and a confidence
    And `Effect.runPromise` is among the keys

  Scenario: the entry exports a stable hash of the table
    When the entry is loaded twice
    Then MAPPING_HASH is a lowercase hex string of at least 8 characters and is identical both times

  Scenario: the entry keeps its existing exports
    When the package entry is loaded
    Then plugin, presets and configs are still exported

  Scenario: the entry exports the named defaults of check
    When the package entry is loaded
    Then CHECK_DEFAULTS.agentBatchSize is 10, duplicateMinTokens is 50 and duplicateMinLines is 5

  Scenario: no wildcard re-exports
    When the source of the entry is read
    Then it contains no `export *`

Unit tests are generated from this BDD description.
*/
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from '@rstest/core';
import { MAPPING as TABLE } from '../src/mapping.ts';

const ENTRY = '../src/index.ts';
const ENTRY_PATH = new URL(ENTRY, import.meta.url);

async function loadEntry(): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(ENTRY);
  return typeof loaded === 'object' && loaded !== null
    ? Object.fromEntries(Object.entries(loaded))
    : {};
}

function asEntries(value: unknown): readonly Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  const rows: Record<string, unknown>[] = [];
  for (const item of value as unknown[]) {
    if (typeof item === 'object' && item !== null) rows.push({ ...item });
  }
  return rows;
}

describe('lint public entry', () => {
  it('[exports] the entry exports the mapping table', async () => {
    const entry = await loadEntry();
    const rows = asEntries(entry['MAPPING']);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((row) => row['key'])).toEqual(TABLE.map((row) => row.key));
  });

  it('[exports] every exported entry carries what a report row needs', async () => {
    const rows = asEntries((await loadEntry())['MAPPING']);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(typeof row['key']).toBe('string');
      expect(typeof row['group']).toBe('string');
      expect(typeof row['outcome']).toBe('string');
      expect(typeof row['confidence']).toBe('string');
    }
    expect(rows.map((row) => row['key'])).toContain('Effect.runPromise');
  });

  it('[exports] the entry exports a stable hash of the table', async () => {
    const first = (await loadEntry())['MAPPING_HASH'];
    const second = (await loadEntry())['MAPPING_HASH'];
    expect(typeof first).toBe('string');
    expect(first).toMatch(/^[0-9a-f]{8,}$/);
    expect(second).toBe(first);
  });

  it('[exports] the entry keeps its existing exports', async () => {
    const entry = await loadEntry();
    expect(entry['plugin']).toBeDefined();
    expect(entry['presets']).toBeDefined();
    expect(entry['configs']).toBeDefined();
  });

  it('[exports] the entry exports the named defaults of check', async () => {
    const defaults = (await loadEntry())['CHECK_DEFAULTS'];
    expect(typeof defaults === 'object' && defaults !== null ? { ...defaults } : {}).toEqual({
      agentBatchSize: 10,
      duplicateMinTokens: 50,
      duplicateMinLines: 5,
    });
  });

  it('[exports] no wildcard re-exports', async () => {
    const source = await readFile(ENTRY_PATH, 'utf8');
    expect(source).not.toMatch(/export\s*\*/);
  });
});
