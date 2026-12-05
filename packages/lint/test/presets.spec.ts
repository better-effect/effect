import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue.ts';
import {
  PLUGIN_PREFIX,
  borrowed,
  buildPresets,
  configs,
  plugin,
  presets,
  repoConfigs,
} from '../src/presets.ts';
import type { BorrowedRule, PresetRules } from '../src/presets.ts';
import { rules } from '../src/rules/index.ts';
import { PRESET_NAMES, fullId, row } from './support/preset-rows.ts';

function borrowedIds(): ReadonlySet<string> {
  return new Set(borrowed.repo.map((rule) => rule.id));
}

const CORE_BORROWED: ReadonlySet<string> = new Set(
  borrowed.recommended.filter((rule) => !rule.id.includes('/')).map((rule) => rule.id),
);

describe('[presets] generated presets', () => {
  it('[presets] every preset member is a registered rule or a borrowed rule id; no backlog row is present', () => {
    const backlog = new Set(
      CATALOGUE.filter((candidate) => candidate.status === 'backlog').map((r) => fullId(r.id)),
    );
    const registered = new Set(Object.keys(rules).map(fullId));
    const borrowedSet = borrowedIds();
    for (const name of PRESET_NAMES) {
      for (const id of Object.keys(presets[name])) {
        expect(registered.has(id) || borrowedSet.has(id), `${name}: ${id}`).toBe(true);
        expect(backlog.has(id), `${name}: backlog ${id}`).toBe(false);
      }
    }
    expect(Object.keys(presets.recommended).length).toBeGreaterThan(0);
  });

  it('[presets] migrate-from-effect contains every migrate rule and no-effect-import at error', () => {
    const migrate = presets['migrate-from-effect'];
    const expected = CATALOGUE.filter(
      (r) => r.status === 'built' && (r.kind === 'migrate' || r.id === 'no-effect-import'),
    );
    expect(expected.length).toBeGreaterThanOrEqual(15);
    for (const r of expected) expect(migrate[fullId(r.id)], r.id).toBe('error');
  });

  it('[presets] recommended contains no migrate rule and no explicit-return-type', () => {
    const recommended = presets.recommended;
    for (const r of CATALOGUE.filter((candidate) => candidate.kind === 'migrate')) {
      expect(recommended[fullId(r.id)], r.id).toBeUndefined();
    }
    expect(recommended[fullId('explicit-return-type')]).toBeUndefined();
    expect(recommended[fullId('no-pipe-chains')]).toBe(row('no-pipe-chains').severity);
  });

  it('[presets] strict raises every warn to error', () => {
    const { recommended, strict } = presets;
    expect(Object.keys(recommended).length).toBeGreaterThan(0);
    for (const id of Object.keys(recommended)) expect(Object.keys(strict), id).toContain(id);
    for (const [id, level] of Object.entries(recommended)) {
      expect(strict[id], id).toBe(level === 'warn' ? 'error' : level);
    }
    expect(Object.values(strict).includes('warn')).toBe(false);
  });

  it('[presets] typed contains only needs:types rows', () => {
    const typedRows = CATALOGUE.filter(
      (r) => r.status === 'built' && r.needs === 'types' && r.kind !== 'borrowed',
    );
    expect(Object.keys(presets.typed).sort()).toEqual(typedRows.map((r) => fullId(r.id)).sort());
    expect(typedRows).toHaveLength(5);
  });

  it('[presets] borrowed.repo contains the wildcard and type-import rules with their agent notes', () => {
    const ids = borrowed.repo.map((rule) => rule.id);
    for (const id of [
      'no-restricted-syntax',
      '@typescript-eslint/consistent-type-imports',
      '@typescript-eslint/no-import-type-side-effects',
      'no-restricted-imports',
    ]) {
      expect(ids, id).toContain(id);
    }
    for (const rule of borrowed.repo) {
      expect(rule.note.trim().length, rule.id).toBeGreaterThan(0);
      expect(rule.level, rule.id).toBe('error');
    }
    const syntax = borrowed.repo.find((rule) => rule.id === 'no-restricted-syntax');
    const selectors = JSON.stringify(syntax?.options ?? []);
    for (const node of [
      'ExportAllDeclaration',
      'ImportNamespaceSpecifier',
      'TSEnumDeclaration',
      'TSModuleDeclaration',
      'TSParameterProperty',
    ]) {
      expect(selectors, node).toContain(node);
    }
    const imports = JSON.stringify(
      borrowed.repo.find((rule) => rule.id === 'no-restricted-imports')?.options ?? [],
    );
    expect(imports).toContain('effect');
    expect(imports).toContain('@effect/*');
  });

  it('[presets] exceptional: a catalogue row naming an unknown preset fails buildPresets with a message naming the row', () => {
    const broken: CatalogueRow = { ...row('no-pipe-chains'), id: 'broken-row' };
    Reflect.set(broken, 'presets', ['nope']);
    expect(() => buildPresets([broken])).toThrow(/broken-row/);
  });

  it('[presets] presets are generated from the rows given to buildPresets', () => {
    const built = row('no-pipe-chains');
    const migrate = row('migrate-gen');
    const backlog: CatalogueRow = {
      ...row('no-throw-in-op'),
      id: 'future-rule',
      status: 'backlog',
    };
    const result = buildPresets([built, migrate, backlog]);
    expect(Object.keys(result.recommended)).toEqual([fullId('no-pipe-chains')]);
    expect(result.recommended[fullId('no-pipe-chains')]).toBe(built.severity);
    expect(result['migrate-from-effect'][fullId('migrate-gen')]).toBe('error');
    expect(JSON.stringify(result)).not.toContain('future-rule');
  });

  it('[presets] the plugin object carries meta, rules, flat configs and the borrowed lists', () => {
    expect(plugin.meta.name.length).toBeGreaterThan(0);
    expect(plugin.meta.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(Object.keys(plugin.rules).sort()).toEqual(Object.keys(rules).sort());
    expect(plugin.borrowed).toBe(borrowed);
    for (const name of PRESET_NAMES) {
      const entries = configs[name];
      expect(plugin.configs[name]).toBe(entries);
      if (name === 'typed') continue;
      expect(entries, name).toHaveLength(2);
      expect(entries[1]?.files, name).toEqual(['**/*.ts']);
      for (const entry of entries) {
        expect(entry.plugins[PLUGIN_PREFIX], name).toBe(plugin);
        for (const id of Object.keys(entry.rules)) {
          expect(
            id.startsWith(`${PLUGIN_PREFIX}/`) || borrowedIds().has(id) || CORE_BORROWED.has(id),
            id,
          ).toBe(true);
        }
      }
    }
  });
});

function syntheticRow(
  id: string,
  presetNames: readonly string[],
  kind: CatalogueRow['kind'] = 'enforce',
): CatalogueRow {
  const made: CatalogueRow = { ...row('no-pipe-chains'), id, kind, status: 'built' };
  Reflect.set(made, 'presets', presetNames);
  return made;
}

type NamedPresets = Readonly<Record<string, PresetRules | undefined>>;

describe('[presets] strict, internal, borrowed and flagged rows', () => {
  it('[presets] a letter-S row is in strict only', () => {
    const result: NamedPresets = buildPresets([syntheticRow('s-only', ['strict'])]);
    expect(Object.keys(result['strict'] ?? {})).toEqual([fullId('s-only')]);
    expect(result['recommended']).toEqual({});
    expect(result['migrate-from-effect']).toEqual({});
  });

  it('[presets] a letter-I row is in internal only, and internal holds every strict row', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow('i-only', ['internal']),
      syntheticRow('s-only', ['strict']),
    ]);
    expect(Object.keys(result['internal'] ?? {}).sort()).toEqual(
      [fullId('i-only'), fullId('s-only')].sort(),
    );
    for (const name of ['recommended', 'strict', 'migrate-from-effect', 'typed']) {
      expect(Object.keys(result[name] ?? {}), name).not.toContain(fullId('i-only'));
    }
  });

  it('[presets] a borrowed row produces no @better-effect key in any preset (exceptional)', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow('third-party-rule', ['recommended', 'strict', 'typed'], 'borrowed'),
    ]);
    for (const [name, rulesOfPreset] of Object.entries(result)) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toEqual([]);
    }
  });

  it('[presets] a flagged row (no presets) is in no preset', () => {
    const result: NamedPresets = buildPresets([syntheticRow('flagged-rule', [])]);
    for (const [name, rulesOfPreset] of Object.entries(result)) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toEqual([]);
    }
  });

  it('[presets] plugin.configs has no internal key while repoConfigs.internal exists', () => {
    expect('internal' in plugin.configs).toBe(false);
    const entries = repoConfigs.internal;
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(entry.plugins[PLUGIN_PREFIX]).toBe(plugin);
    const id = `${PLUGIN_PREFIX}/no-magic-option-values`;
    expect(entries.map((entry) => entry.rules[id]).findLast((level) => level !== undefined)).toBe(
      'error',
    );
  });
});

describe('[presets] borrowed lists', () => {
  const lists: Readonly<Record<string, readonly BorrowedRule[] | undefined>> = {
    ...borrowed,
  };

  it('[presets] borrowed.typed holds the two typescript-eslint promise rules with their options', () => {
    const typed = lists['typed'] ?? [];
    const floating = typed.find((rule) => rule.id === '@typescript-eslint/no-floating-promises');
    expect(floating?.options).toEqual([{ ignoreVoid: false, ignoreIIFE: false }]);
    expect(typed.map((rule) => rule.id)).toContain('@typescript-eslint/no-misused-promises');
  });

  it('[presets] borrowed.recommended holds @typescript-eslint/no-namespace', () => {
    const recommended = lists['recommended'] ?? [];
    expect(recommended.map((rule) => rule.id)).toContain('@typescript-eslint/no-namespace');
  });

  it('[presets] every borrowed rule carries a non-empty agent note (invalid when blank)', () => {
    const all = Object.values(lists).flatMap((list) => list ?? []);
    expect(all.length).toBeGreaterThanOrEqual(7);
    for (const rule of all) expect(rule.note.trim().length, rule.id).toBeGreaterThan(0);
  });
});

describe('[presets] plugin prefix (user decision 2026-11-30: @better-effect/lint)', () => {
  it('[presets] rule ids use the @better-effect prefix', () => {
    expect(PLUGIN_PREFIX).toBe('@better-effect');
  });
});
