import { isRecord } from '@better-effect/kernel/guards';
import { parseJsonSync } from '@better-effect/tools-io/script-io';
import { describe, expect, it } from '@rstest/core';
import { readRepoFile } from './support/ci-workflow-test-support.ts';

const LEDGER = 'docs/specs/behaviour-ledger-all.jsonl';
const BEHAVIOUR = 'docs/specs/behaviour-spec-all.md';
const PERSISTENCE_ID = 'B-Persistence-misc01-01';

interface LedgerRow {
  readonly id: string;
  readonly statement: string;
  readonly differs: string;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function ledgerRows(): ReadonlyMap<string, LedgerRow> {
  const rows = new Map<string, LedgerRow>();
  for (const line of readRepoFile(LEDGER)
    .split('\n')
    .filter((value) => value !== '')) {
    const parsed = parseJsonSync(line, LEDGER);
    const value = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
    const id = text(value['id']);
    if (id === 'B-Cache-coreconc01-15' || id === 'B-Cache-coreconc01-16' || id === PERSISTENCE_ID) {
      rows.set(id, {
        id,
        statement: text(value['statement']),
        differs: text(value['differs']),
      });
    }
  }
  return rows;
}

function behaviourLine(id: string): string {
  const currentRow = new RegExp(`^(?:\\| |- )?\\*\\*${id}\\*\\* \\([^)]*\\)`);
  return (
    readRepoFile(BEHAVIOUR)
      .split('\n')
      .find((line) => currentRow.test(line)) ?? ''
  );
}

function markdownStatement(line: string): string {
  const start = line.indexOf(') ') + 2;
  const end = line.indexOf(' — upstream:');
  return start < 2 || end < start ? '' : line.slice(start, end);
}

function markdownDifference(line: string): string {
  const start = line.indexOf('differs: ') + 'differs: '.length;
  const end = line.indexOf('; Q:', start);
  return start < 'differs: '.length || end < start ? '' : line.slice(start, end);
}

describe('memo invalidation documentation', () => {
  it('[ASE-5174-1] current conversion and generated migration advice uses invalidateAll for all memo entries @DL-230', () => {
    const c08 = readRepoFile('docs/conversion/C08-effect-core-01.md');
    const c25 = readRepoFile('docs/conversion/C25-effect-persistence-01.md');
    const c10 = readRepoFile('docs/conversion/C10-effect-core-03.md');
    const p01 = readRepoFile('docs/conversion/P01-docs-v4.md');
    const p05 = readRepoFile('docs/conversion/P05-docs-v3.md');
    const cache = readRepoFile('docs/migration/exports/effect/Cache.md');
    const persistence = readRepoFile('docs/migration/exports/effect/persistence/PersistedCache.md');
    const guide = readRepoFile('docs/migration/effect-to-better-effect.md');
    const rules = readRepoFile('docs/rules/lint-rules.md');
    const agentGuide = readRepoFile('docs/agent-guide/agent-guide.md');
    expect(c08.split('\n').find((line) => line.startsWith('| `invalidateAll` |'))).toBe(
      '| `invalidateAll` | const | `new-in-be` | N-C08-01: `memoised.invalidateAll()` |  |',
    );
    expect(c08).not.toContain('N-C08-01: `memoised.clear()`');
    for (const page of [c08, cache, p01, c10]) {
      for (const line of page.split('\n').filter((value) => value.includes('N-C08-01'))) {
        expect(line).not.toContain('clear()');
      }
    }
    expect(c25).toContain('(`invalidate`, `invalidateAll`, `refresh`, `peek`, `set`)');
    expect(p01).toContain(
      '`Cache.invalidateAll` | new-in-be | N-C08-01: `memoised.invalidateAll()`',
    );
    expect(p01).toContain('`lengthOf.invalidateAll()`');
    expect(p01).toContain('`cached.invalidateAll()`');
    expect(p05).toContain('Methods: `invalidate`, `invalidateAll`, `refresh`, `peek`, `set`');
    expect(p05).toContain(
      'handle methods from N-C08-01 (`peek`, `refresh`, `invalidate`, `invalidateAll`)',
    );
    expect(cache.split('\n').find((line) => line.startsWith('| <a id="invalidateAll"></a>'))).toBe(
      '| <a id="invalidateAll"></a>`Cache.invalidateAll` | const | new-in-be | N-C08-01: `memoised.invalidateAll()` |  | N-C08-01 | [cache-memo](../../effect-to-better-effect.md#cache-memo) (inferred, medium) |',
    );
    expect(cache).not.toContain('`clear()`');
    expect(p01).toContain(
      '`Cache.invalidateAll` | new-in-be | N-C08-01: `memoised.invalidateAll()`',
    );
    expect(p01).not.toContain('`Cache.invalidateAll` | new-in-be | N-C08-01: `memoised.clear()`');
    expect(p01).not.toContain('`cached.clear()`');
    expect(p01).not.toContain('`lengthOf.clear()`');
    expect(c10).not.toContain('`cached.clear()`');
    expect(c10).not.toContain('`accessToken.clear()`');
    for (const page of [c08, cache, p01, c10]) {
      expect(page).not.toMatch(/\b(?:memoised|cache|cached|lengthOf|accessToken)\.clear\(\)/);
    }
    expect(persistence).toContain(
      'N-C08-01 (`invalidate`, `invalidateAll`, `refresh`, `peek`, `set`)',
    );
    expect(guide).toContain(
      'Call `cache.invalidate(key)` for one entry and `cache.invalidateAll()` for all entries; see `#cache-memo`',
    );
    expect(rules).toContain(
      'Call `cache.invalidate(key)` for one entry and `cache.invalidateAll()` for all entries; see `#cache-memo`',
    );
    expect(agentGuide).toContain(
      'Call `cache.invalidate(key)` for one entry and `cache.invalidateAll()` for all entries; see `#cache-memo`',
    );
  });

  it('[ASE-5174-2] current cache and persistence statements match the ledger and Markdown @DL-230', () => {
    const rows = ledgerRows();
    const expected = new Map([
      [
        'B-Cache-coreconc01-15',
        'The memo handle offers `has(key)` and `size` and no `keys()`, `values()` or `entries()`: `has(key)` is true only for a live (non-expired) completed entry; `size` counts live completed entries (0 when empty, 3 after three loads, 2 after invalidating one, 0 after `invalidateAll()`). Expired entries are never counted, so no read has a pruning side effect.',
      ],
      [
        'B-Cache-coreconc01-16',
        '`memoised.invalidate(key)` removes the entry so the next call runs the loader again (values 1 then 2); invalidating an unknown key is a no-op that does not throw; `memoised.invalidateAll()` removes every entry so `peek` returns `undefined` for all previously loaded keys.',
      ],
      [
        PERSISTENCE_ID,
        "Assumed answer (Q-C11-03, D-23, Q-B-misc01-04): when two memos share one `KeyValueStore` with namespaces such as ('a','bc') and ('ab','c'), ('a','b:c') and ('a:b','c'), or ('a%3Ab','c'), their entries never alias, because the store key is `JSON.stringify([namespace, typeof key, String(key)])`: each memo reads back only its own value for its own key. `invalidate(key)` deletes only that memo's store key, leaving the entries of namespaces that merely extend its name (`cache` and `cacheusers`), contain a colon or a glob character (`c*`); `invalidateAll()` empties memory and deletes the store key of each entry that memory holds, and no other. Store-only entries remain until expiry or `invalidate(key)`.",
      ],
    ]);
    for (const [id, statement] of expected) {
      const row = rows.get(id);
      expect(row?.statement, id).toBe(statement);
      expect(markdownStatement(behaviourLine(id)), id).toBe(statement);
    }
    const persistent = rows.get(PERSISTENCE_ID);
    const differs = persistent?.differs ?? '';
    const currentLine = behaviourLine(PERSISTENCE_ID);
    expect(differs).toContain('deletes only the keys held in memory');
    expect(differs).not.toContain('`clear()` stays in memory');
    expect(markdownDifference(currentLine)).toBe(differs);
  });

  it('[ASE-5174-3] the persistence re-state cell describes held store keys @S-cache-20', () => {
    const row = readRepoFile('docs/specs/api-spec-all.md')
      .split('\n')
      .find((line) => line.startsWith('| B-Persistence-misc01-01 |'));
    const cells = row?.split('|').map((cell) => cell.trim()) ?? [];
    expect(cells[3]).toBe(
      '`invalidateAll()` deletes the store key of each entry that memory holds, and no other. Namespacing as stated',
    );
  });

  it('[ASE-5174-4][regression] clear examples for console, Map, Set and keyed handles stay intact @DL-230', () => {
    expect(readRepoFile('docs/conversion/C08-effect-core-01.md')).toContain('`console.clear(…)`');
    expect(readRepoFile('docs/conversion/C25-effect-persistence-01.md')).toContain('`map.clear()`');
    expect(readRepoFile('docs/conversion/P01-docs-v4.md')).toContain('`s.clear()`');
    const c10 = readRepoFile('docs/conversion/C10-effect-core-03.md');
    expect(c10).toContain('| `clear` | const | `platform` | `m.clear()` | Built-in |');
    expect(c10).not.toContain('`m.invalidateAll()`');
    const scopedCache = readRepoFile('docs/migration/exports/effect/ScopedCache.md');
    expect(scopedCache).toContain('`pools.clear()` to dispose every idle entry');
    expect(scopedCache).not.toContain('`pools.invalidateAll()`');
  });
});
