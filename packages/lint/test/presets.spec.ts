import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { rules } from '../src/rules/index.ts';
import {
  PLUGIN_PREFIX,
  borrowed,
  buildPresets,
  configs,
  plugin,
  presets,
  renderOxlintPreset,
} from '../src/presets.ts';
import type { BorrowedRule, PresetRules } from '../src/presets.ts';
import { PRESET_NAMES, fullId, oxlintJson, row } from './support/preset-rows.ts';

function borrowedIds(): ReadonlySet<string> {
  return new Set([...borrowed.recommended, ...borrowed.typed].map((rule) => rule.id));
}

const CORE_BORROWED: ReadonlySet<string> = new Set(
  borrowed.recommended.filter((rule) => !rule.id.includes('/')).map((rule) => rule.id),
);

const BASE_ROW: CatalogueRow = {
  id: 'no-pipe-chains',
  kind: 'enforce',
  goal: 'a synthetic row for preset generation cases',
  severity: 'warn',
  needs: 'syntax',
  fix: 'none',
  engine: 'L1',
  presets: ['recommended', 'strict'],
  messages: {},
  status: 'built',
  docRow: 'test',
  host: ['eslint', 'oxlint'],
  internal: [],
};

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
    expect(recommended[fullId('no-pipe-chains')]).toBe(row('no-pipe-chains')?.severity);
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
    expect(Object.keys(presets.typed).toSorted()).toStrictEqual(
      typedRows.map((r) => fullId(r.id)).toSorted(),
    );
    expect(typedRows).toHaveLength(7);
  });

  it('[presets] borrowed holds the recommended and typed lists only: the repository rules live in the catalogue rows', () => {
    expect(Object.keys(borrowed).toSorted()).toStrictEqual(['recommended', 'typed']);
  });

  it('[presets] presets are generated from the rows given to buildPresets', () => {
    const built = { ...BASE_ROW, id: 'no-pipe-chains' };
    const migrate = {
      ...BASE_ROW,
      id: 'migrate-gen',
      kind: 'migrate' as const,
      presets: ['migrate-from-effect' as const],
    };
    const backlog: CatalogueRow = { ...BASE_ROW, id: 'future-rule', status: 'backlog' };
    const result = buildPresets([built, migrate, backlog]);
    expect(Object.keys(result.recommended)).toStrictEqual([fullId('no-pipe-chains')]);
    expect(result.recommended[fullId('no-pipe-chains')]).toBe(built.severity);
    expect(result['migrate-from-effect'][fullId('migrate-gen')]).toBe('error');
    expect(JSON.stringify(result)).not.toContain('future-rule');
  });

  it('[presets] the plugin object carries meta, rules, flat configs and the borrowed lists', () => {
    expect(plugin.meta.name.length).toBeGreaterThan(0);
    expect(plugin.meta.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(Object.keys(plugin.rules).toSorted()).toStrictEqual(Object.keys(rules).toSorted());
    expect(plugin.borrowed).toBe(borrowed);
    for (const name of PRESET_NAMES) {
      const entries = configs[name];
      expect(plugin.configs[name]).toBe(entries);
      if (name === 'typed') continue;
      expect(entries, name).toHaveLength(2);
      expect(entries[1]?.files, name).toStrictEqual(['**/*.ts']);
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

const isCatalogueRow = (value: unknown): value is CatalogueRow => isRecord(value);

function syntheticRow(id: string, presetNames: readonly string[], kind = 'enforce'): CatalogueRow {
  const candidate: unknown = {
    ...BASE_ROW,
    id,
    kind,
    presets: presetNames,
    status: 'built',
  };
  return isCatalogueRow(candidate) ? candidate : BASE_ROW;
}

type NamedPresets = Readonly<Record<string, PresetRules | undefined>>;

describe('[presets] strict, borrowed and flagged rows', () => {
  it('[presets] a letter-S row is in strict only', () => {
    const result: NamedPresets = buildPresets([syntheticRow('s-only', ['strict'])]);
    expect(Object.keys(result['strict'] ?? {})).toStrictEqual([fullId('s-only')]);
    expect(result['recommended']).toStrictEqual({});
    expect(result['migrate-from-effect']).toStrictEqual({});
  });

  it('[presets] a row naming a preset the catalogue does not know is left out of every preset', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow('i-only', ['internal']),
      syntheticRow('nope-only', ['nope']),
      syntheticRow('s-only', ['strict']),
    ]);
    expect(Object.keys(result).toSorted()).toStrictEqual([
      'migrate-from-effect',
      'recommended',
      'strict',
      'typed',
    ]);
    for (const [name, rows] of Object.entries(result)) {
      const ids = Object.keys(rows ?? {});
      expect(ids, name).not.toContain(fullId('i-only'));
      expect(ids, name).not.toContain(fullId('nope-only'));
    }
    expect(Object.keys(result['strict'] ?? {})).toStrictEqual([fullId('s-only')]);
  });

  it('[presets] a borrowed row produces no @better-effect key in any preset (exceptional)', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow('third-party-rule', ['recommended', 'strict', 'typed'], 'borrowed'),
    ]);
    for (const [name, rulesOfPreset] of Object.entries(result)) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toStrictEqual([]);
    }
  });

  it('[presets] a flagged row (no presets) is in no preset', () => {
    const result: NamedPresets = buildPresets([syntheticRow('flagged-rule', [])]);
    for (const [name, rulesOfPreset] of Object.entries(result)) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toStrictEqual([]);
    }
  });

  it('[presets] plugin.configs has no internal key and the package exports no repoConfigs', async () => {
    expect('internal' in plugin.configs).toBe(false);
    expect('internal' in presets).toBe(false);
    const loadedPresets: Readonly<Record<string, unknown>> = await import('../src/presets.ts');
    const loadedEntry: Readonly<Record<string, unknown>> = await import('../src/index.ts');
    expect('repoConfigs' in loadedPresets).toBe(false);
    expect('repoConfigs' in loadedEntry).toBe(false);
  });
});

describe('[presets] borrowed lists', () => {
  const lists: Readonly<Record<string, readonly BorrowedRule[] | undefined>> = {
    ...borrowed,
  };

  it('[presets] borrowed.typed holds the two typescript-eslint promise rules with their options', () => {
    const typed = lists['typed'] ?? [];
    const floating = typed.find((rule) => rule.id === '@typescript-eslint/no-floating-promises');
    expect(floating?.options).toStrictEqual([{ ignoreVoid: false, ignoreIIFE: false }]);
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

const FINALLY_RULE_IDS: readonly string[] = ['no-unsafe-finally', 'no-async-promise-executor'];

function renderedRules(name: 'recommended' | 'migrate-from-effect'): Record<string, unknown> {
  const parsed: unknown = JSON.parse(renderOxlintPreset(name));
  const found = isRecord(parsed) ? parsed['rules'] : undefined;
  return isRecord(found) ? { ...found } : {};
}

function isFinallyRow(candidate: CatalogueRow | undefined): boolean {
  return (
    candidate?.kind === 'borrowed' &&
    candidate.status === 'built' &&
    candidate.needs === 'syntax' &&
    candidate.severity === 'error' &&
    candidate.presets.join() === 'recommended,strict'
  );
}

describe('[FX] recommended core rules for finally and promise executors', () => {
  it('[FX-01] recommended and strict switch on no-unsafe-finally and no-async-promise-executor, migrate-from-effect and typed do not', () => {
    for (const id of FINALLY_RULE_IDS) {
      for (const entries of [configs.recommended, configs.strict]) {
        expect(entries[0]?.rules[id], id).toBe('error');
      }
      for (const entries of [configs['migrate-from-effect'], configs.typed]) {
        expect(Object.keys(entries[0]?.rules ?? {}), id).not.toContain(id);
      }
    }
  });

  it('[FX-02] the oxlint recommended file and its render name both rules at error and migrate-from-effect names neither', () => {
    for (const id of FINALLY_RULE_IDS) {
      expect(oxlintJson('recommended').rules[id], id).toBe('error');
      expect(renderedRules('recommended')[id], id).toBe('error');
      expect(Object.keys(oxlintJson('migrate-from-effect').rules), id).not.toContain(id);
      expect(Object.keys(renderedRules('migrate-from-effect')), id).not.toContain(id);
    }
  });

  it('[FX-03] both rules have a built borrowed row with needs syntax and presets recommended and strict, and a note in borrowed.recommended', () => {
    for (const id of FINALLY_RULE_IDS) {
      expect(isFinallyRow(row(id)), id).toBe(true);
      const entry = borrowed.recommended.find((rule) => rule.id === id);
      expect(entry, id).toBeDefined();
      expect(entry?.note.trim() ?? '', id).not.toBe('');
    }
  });

  it('[FX-03][regression] a row that also lists migrate-from-effect does not match (invalid)', () => {
    const listed = { ...BASE_ROW, kind: 'borrowed' as const, severity: 'error' as const };
    expect(isFinallyRow({ ...listed, presets: ['recommended', 'strict'] })).toBe(true);
    expect(
      isFinallyRow({ ...listed, presets: ['recommended', 'strict', 'migrate-from-effect'] }),
    ).toBe(false);
    expect(isFinallyRow(undefined)).toBe(false);
  });
});
