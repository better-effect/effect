import { readFile } from 'node:fs/promises';
import { describe, expect, it } from '@rstest/core';
import plugin from '../src/lint.plugin.ts';
import { MAPPING as TABLE } from '../src/mapping.ts';
import { kernelBoundaryRule } from '../src/rules/kernel-boundary.ts';
import { noIoOutsideOpRule } from '../src/rules/no-io-outside-op.ts';
import { noForeignFailRule } from '../src/rules/no-foreign-fail.ts';
import { noUncheckedPathRule } from '../src/rules/no-unchecked-path.ts';
import { noWeakmapSideTableRule } from '../src/rules/no-weakmap-side-table.ts';
import { rules as registry } from '../src/rules/index.ts';
import { COMPAT_IDS } from './support/preset-members.ts';

const ENTRY = '../src/lint.plugin.ts';
const INTERNAL = '../src/internal/index.ts';
const ENTRY_PATH = new URL(ENTRY, import.meta.url);

async function loadEntry(path = ENTRY): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(path);
  return typeof loaded === 'object' && loaded !== null
    ? Object.fromEntries(Object.entries(loaded))
    : {};
}

const isLookup = (value: unknown): value is (id: string) => unknown => typeof value === 'function';

function asEntries(value: unknown): readonly Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  const rows: Record<string, unknown>[] = [];
  const items: readonly unknown[] = value;
  for (const item of items) {
    if (typeof item === 'object' && item !== null) rows.push({ ...item });
  }
  return rows;
}

const RUNTIME_EXPORTS: readonly string[] = [
  'CHECK_DEFAULTS',
  'DEFAULT_RECOMMENDED_COMPLEXITY',
  'DEFAULT_RECOMMENDED_MAX_DEPTH',
  'DEFAULT_RECOMMENDED_MAX_LINES_PER_FUNCTION',
  'DEFAULT_STRICT_COMPLEXITY',
  'DEFAULT_STRICT_MAX_DEPTH',
  'DEFAULT_STRICT_MAX_LINES_PER_FUNCTION',
  'FIX_MESSAGE_MISSING',
  'KNOWN_NAMES',
  'callSpecOf',
  'default',
  'filterByCompilerFlags',
  'rowOf',
];

const MOVED: readonly string[] = [
  'PLUGIN_PREFIX',
  'borrowed',
  'presets',
  'checkFixMessages',
  'GENERATED_NAMES',
  'MAPPING',
  'MAPPING_HASH',
  'MESSAGE_KEYS',
  'MESSAGE_KEY_WINS',
];

const DROPPED: readonly string[] = [
  'configs',
  'buildPresets',
  'presetRowIds',
  'renderOxlintPreset',
  'OXLINT_PRESET_FILES',
  'BORROWED_TYPESCRIPT_FILES',
];

const REGISTERED: Readonly<Record<string, true>> = {
  'no-unsafe-transient': true,
  'core-mcwa-only': true,
  'explicit-return-type': true,
  'explicit-scope-exit': true,
  'fallible-returns-result': true,
  'forward-signal': true,
  'check-signal-in-loops': true,
  'max-wrapper-depth': true,
  'migrate-cache': true,
  'migrate-combinators': true,
  'migrate-concurrency': true,
  'migrate-error-handling': true,
  'migrate-gen': true,
  'migrate-imports': true,
  'migrate-logging': true,
  'migrate-option': true,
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
  'no-comments': true,
  'no-wildcard-module-syntax': true,
  'no-detached-work': true,
  'no-duration-string': true,
  'no-dynamic-span-name': true,
  'no-traced-single-op': true,
  'no-effect-data-shape': true,
  'no-effect-import': true,
  'no-escaping-lease-value': true,
  'no-fail-without-return': true,
  'no-floating-op': true,
  'no-foreign-fail': true,
  'no-floating-spawn': true,
  'no-generator-ops': true,
  'no-generic-error': true,
  'no-hand-rolled-cache': true,
  'no-handle-in-op-body': true,
  'no-ignored-outcome': true,
  'no-instanceof-failure': true,
  'no-instant-network-retry': true,
  'no-leaked-secret': true,
  'no-leaky-failure-body': true,
  'no-magic-option-values': true,
  'no-manual-release': true,
  'no-mixed-breakers': true,
  'no-mixed-rate-limiters': true,
  'no-nested-run': true,
  'no-nonexhaustive-switch': true,
  'no-ok-flag-union': true,
  'no-orphan-promise': true,
  'no-pipe-chains': true,
  'no-platform-duplicate': true,
  'no-promise-all-in-op': true,
  'no-raw-library-call': true,
  'no-raw-throw': true,
  'no-renamed-api': true,
  'no-result-in-factory': true,
  'no-retry-if': true,
  'no-runtime-sniffing': true,
  'kernel-boundary': true,
  'no-io-outside-op': true,
  'no-repo-paths': true,
  'no-weakmap-side-table': true,
  'airlock-at-edges': true,
  'airlock-needs-library-call': true,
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
  'no-unchecked-path': true,
  'no-unbounded-repeat': true,
  'no-underscore-tag': true,
  'no-unfiltered-retry': true,
  'no-unlisted-secret': true,
  'no-undeclared-use': true,
  'no-unmapped-failure': true,
  'no-untyped-failure': true,
  'no-unused-deps': true,
  'no-unwrap-as-throw': true,
  'no-use-in-stream-callback': true,
  'no-wire-deps': true,
  'race-semantics': true,
  'bound-hard-deadlines': true,
  'no-undisposed-handle': true,
  'see-link-resolves': true,
  'suggest-extract': true,
  'no-duplicate-error-name': true,
  'unwrap-at-edges': true,
  'transient-flag': true,
  ...Object.fromEntries(COMPAT_IDS.map((id): readonly [string, true] => [id, true])),
};

describe('lint public entry', () => {
  it('[exports] the internal entry exports the mapping table', async () => {
    const entry = await loadEntry(INTERNAL);
    const rows = asEntries(entry['MAPPING']);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((row) => row['key'])).toStrictEqual(TABLE.map((row) => row.key));
  });

  it('[exports] every exported entry carries what a report row needs', async () => {
    const rows = asEntries((await loadEntry(INTERNAL))['MAPPING']);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(typeof row['key']).toBe('string');
      expect(typeof row['group']).toBe('string');
      expect(typeof row['outcome']).toBe('string');
      expect(typeof row['confidence']).toBe('string');
    }
    expect(rows.map((row) => row['key'])).toContain('Effect.runPromise');
  });

  it('[exports] the internal entry exports a stable hash of the table', async () => {
    const first = (await loadEntry(INTERNAL))['MAPPING_HASH'];
    const second = (await loadEntry(INTERNAL))['MAPPING_HASH'];
    expect(typeof first).toBe('string');
    expect(first).toMatch(/^[0-9a-f]{8,}$/);
    expect(second).toBe(first);
  });

  it('[exports] the root entry keeps default and moves or drops the repository-only names', async () => {
    const entry = await loadEntry();
    const internal = await loadEntry(INTERNAL);
    expect(entry['default']).toBeDefined();
    expect(entry['plugin']).toBeUndefined();
    for (const name of MOVED) {
      expect(entry[name], `root ${name}`).toBeUndefined();
      expect(internal[name], `internal ${name}`).toBeDefined();
    }
    for (const name of DROPPED) {
      expect(entry[name], `root ${name}`).toBeUndefined();
      expect(internal[name], `internal ${name}`).toBeUndefined();
    }
  });

  it('[exports] the entry exports the named defaults of check', async () => {
    const defaults = (await loadEntry())['CHECK_DEFAULTS'];
    expect(typeof defaults === 'object' && defaults !== null ? { ...defaults } : {}).toStrictEqual({
      agentBatchSize: 10,
      duplicateMinTokens: 50,
      duplicateMinLines: 5,
    });
  });

  it('[CS-11c] rowOf finds a row and answers undefined for an unknown id', async () => {
    const found = (await loadEntry())['rowOf'];
    const rowOf = isLookup(found) ? found : undefined;
    expect(typeof rowOf).toBe('function');
    expect(rowOf?.('no-effect-import')).toMatchObject({ id: 'no-effect-import' });
    expect(rowOf?.('made-up')).toBeUndefined();
  });

  it('[exports] no wildcard re-exports', async () => {
    const source = await readFile(ENTRY_PATH, 'utf8');
    expect(source).not.toMatch(/export\s*\*/);
  });

  it('[surface] the public types add no runtime export', async () => {
    expect(Object.keys(await loadEntry()).toSorted()).toStrictEqual(
      [...RUNTIME_EXPORTS].toSorted(),
    );
  });

  it('[names] RuleName is the union of the registered rule names', () => {
    expect(Object.keys(plugin.rules).toSorted()).toStrictEqual(Object.keys(REGISTERED).toSorted());
  });

  it('[names] [regression] the RuleName union in the type source lists exactly the registered names', async () => {
    const [typesSource, generatedSource] = await Promise.all([
      readFile(new URL('../src/types.ts', import.meta.url), 'utf8'),
      readFile(new URL('../src/compat/generated.ts', import.meta.url), 'utf8'),
    ]);
    const typesStart = typesSource.indexOf('export type RuleName =');
    const generatedStart = generatedSource.indexOf('export type CompatRuleName =');
    const union = [
      typesSource.slice(typesStart, typesSource.indexOf(';', typesStart)),
      generatedSource.slice(generatedStart, generatedSource.indexOf(';', generatedStart)),
    ].join('\n');
    const names = [...union.matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1] ?? '');
    expect(names.length).toBeGreaterThan(0);
    expect(names.toSorted()).toStrictEqual(Object.keys(REGISTERED).toSorted());
  });

  it('[registry] kernel-boundary is registered as the kernel-boundary rule module', () => {
    expect(registry['kernel-boundary']).toBe(kernelBoundaryRule);
  });

  it('[registry] no-io-outside-op is registered as the no-io-outside-op rule module', () => {
    expect(registry['no-io-outside-op']).toBe(noIoOutsideOpRule);
  });

  it('[NUP-21] no-unchecked-path is registered as the no-unchecked-path rule module', () => {
    expect(registry['no-unchecked-path']).toBe(noUncheckedPathRule);
  });

  it('[registry] no-foreign-fail is registered as the no-foreign-fail rule module', () => {
    expect(registry['no-foreign-fail']).toBe(noForeignFailRule);
  });

  it('[registry] no-weakmap-side-table is registered as the no-weakmap-side-table rule module', () => {
    expect(registry['no-weakmap-side-table']).toBe(noWeakmapSideTableRule);
  });
});
