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

  Scenario: the public types add no runtime export
    When the package entry is loaded
    Then its runtime export names are exactly the ones listed in the spec, and RULE_ALIASES is not one of them

  Scenario: RuleName is the union of the registered rule names
    Given the rule names listed in the spec as a record keyed by RuleName
    Then the registered rules of the plugin have exactly those names, with no alias (owner decision Q23)

Unit tests are generated from this BDD description.
*/
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from '@rstest/core';
import type { RuleName } from '../src/index.ts';
import plugin from '../src/index.ts';
import { MAPPING as TABLE } from '../src/mapping.ts';
import { kernelBoundaryRule } from '../src/rules/kernel-boundary.ts';
import { rules as registry } from '../src/rules/index.ts';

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

/** The runtime export names before the public types were added; the types must not change this list. */
const RUNTIME_EXPORTS: readonly string[] = [
  'BORROWED_TYPESCRIPT_FILES',
  'CHECK_DEFAULTS',
  'FIX_MESSAGE_MISSING',
  'GENERATED_NAMES',
  'KNOWN_NAMES',
  'MAPPING',
  'MAPPING_HASH',
  'MESSAGE_KEYS',
  'MESSAGE_KEY_WINS',
  'OXLINT_PRESET_FILES',
  'PLUGIN_PREFIX',
  'borrowed',
  'buildPresets',
  'callSpecOf',
  'checkFixMessages',
  'configs',
  'default',
  'plugin',
  'presetRowIds',
  'presets',
  'renderOxlintPreset',
  'repoConfigs',
  'rowOf',
];

/** Every registered rule name; the exhaustive record type makes a missing or extra name a compile error. */
const REGISTERED: Readonly<Record<RuleName, true>> = {
  'no-unsafe-transient': true,
  'core-mcwa-only': true,
  'explicit-return-type': true,
  'explicit-scope-exit': true,
  'forward-signal': true,
  'loop-checks-signal': true,
  'max-wrapper-depth': true,
  'migrate-cache': true,
  'migrate-combinators': true,
  'migrate-concurrency': true,
  'migrate-error-handling': true,
  'migrate-gen': true,
  'migrate-imports': true,
  'migrate-logging': true,
  'migrate-pipe': true,
  'migrate-promise-interop': true,
  'migrate-resources': true,
  'migrate-run': true,
  'migrate-schedule': true,
  'migrate-schema': true,
  'migrate-services': true,
  'migrate-tagged-error': true,
  'migrate-time': true,
  'name-your-ops': true,
  'no-ambient-clock': true,
  'no-ambient-deps': true,
  'no-catch-all-in-op': true,
  'no-detached-work': true,
  'no-duration-string': true,
  'no-dynamic-span-name': true,
  'no-effect-data-shape': true,
  'no-effect-import': true,
  'no-escaping-lease-value': true,
  'no-fail-without-return': true,
  'no-floating-op': true,
  'no-floating-spawn': true,
  'no-generator-ops': true,
  'no-generic-error': true,
  'no-handle-in-op-body': true,
  'no-ignored-outcome': true,
  'no-instanceof-failure': true,
  'no-instant-network-retry': true,
  'no-leaked-secret': true,
  'no-leaky-failure-body': true,
  'no-manual-release': true,
  'no-nested-run': true,
  'no-nonexhaustive-switch': true,
  'no-orphan-promise': true,
  'no-pipe-chains': true,
  'no-platform-duplicate': true,
  'no-promise-all-in-op': true,
  'no-raw-throwing-call': true,
  'no-renamed-api': true,
  'no-result-in-factory': true,
  'no-retry-if': true,
  'no-runtime-sniffing': true,
  'kernel-boundary': true,
  'airlock-at-edges': true,
  'no-shared-op-state': true,
  'no-signal-swallow': true,
  'no-suspicious-duration': true,
  'no-name-class-mismatch': true,
  'no-tag-on-data': true,
  'no-throw-in-op': true,
  'no-throwing-parse': true,
  'no-top-level-await': true,
  'no-unannotated-factory': true,
  'no-unbounded-capacity': true,
  'no-unbounded-repeat': true,
  'no-underscore-tag': true,
  'no-unfiltered-retry': true,
  'no-unlisted-secret': true,
  'no-unmapped-failure': true,
  'no-unused-deps': true,
  'no-use-in-stream-callback': true,
  'race-semantics': true,
  'require-abandon-after': true,
  'require-using': true,
  'suggest-extract': true,
  'no-duplicate-error-name': true,
  'unwrap-at-edges': true,
};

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

  it('[CS-11c] rowOf finds a row and answers undefined for an unknown id', async () => {
    const rowOf = (await loadEntry())['rowOf'] as ((id: string) => unknown) | undefined;
    expect(typeof rowOf).toBe('function');
    expect(rowOf?.('no-effect-import')).toMatchObject({ id: 'no-effect-import' });
    expect(rowOf?.('made-up')).toBeUndefined();
  });

  it('[exports] no wildcard re-exports', async () => {
    const source = await readFile(ENTRY_PATH, 'utf8');
    expect(source).not.toMatch(/export\s*\*/);
  });

  it('[surface] the public types add no runtime export', async () => {
    expect(Object.keys(await loadEntry()).sort()).toEqual([...RUNTIME_EXPORTS].sort());
  });

  it('[names] RuleName is the union of the registered rule names', () => {
    expect(Object.keys(plugin.rules).sort()).toEqual(Object.keys(REGISTERED).sort());
  });

  it('[registry] kernel-boundary is registered as the kernel-boundary rule module', () => {
    expect(registry['kernel-boundary']).toBe(kernelBoundaryRule);
  });
});
