import { describe, expect, it } from '@rstest/core';
import type { CatalogueRow } from '../src/catalogue/row-types.ts';
import { isRecord } from '../src/kit/ast.ts';
import { buildPresets, configs, plugin, presets, renderOxlintPreset } from '../src/presets.ts';
import type { PresetRules } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import type { BorrowedRule } from '../src/presets/borrowed.ts';
import { PRESET_NAMES, fullId, oxlintJSON, row } from './support/preset-rows.ts';
import { BASE_ROW, presetOf } from './support/preset-test-rows.ts';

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
      'adopt',
      'migrate-from-effect',
      'recommended',
      'recommended-type-checked',
      'strict',
      'strict-type-checked',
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
      syntheticRow(
        'third-party-rule',
        ['recommended', 'strict', 'recommended-type-checked'],
        'borrowed',
      ),
    ]);
    const built = Object.entries(result);
    expect(built).not.toHaveLength(0);
    for (const [name, rulesOfPreset] of built) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toStrictEqual([]);
    }
  });

  it('[presets] a flagged row (no presets) is in no preset', () => {
    const result: NamedPresets = buildPresets([syntheticRow('flagged-rule', [])]);
    const built = Object.entries(result);
    expect(built).not.toHaveLength(0);
    for (const [name, rulesOfPreset] of built) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toStrictEqual([]);
    }
  });

  it('[presets] plugin.configs has no internal key and the package exports no repoConfigs', async () => {
    expect('internal' in plugin.configs).toBe(false);
    expect('internal' in presets).toBe(false);
    const loadedPresets: Readonly<Record<string, unknown>> = await import('../src/presets.ts');
    const loadedEntry: Readonly<Record<string, unknown>> = await import('../src/lint.plugin.ts');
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
    const ids = PRESET_NAMES.flatMap((name) => Object.keys(presetOf(name)));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(id).toMatch(/^@better-effect\/[a-z0-9-]+$/u);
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
  it('[FX-01] recommended and strict switch on no-unsafe-finally and no-async-promise-executor, migrate-from-effect does not', () => {
    for (const id of FINALLY_RULE_IDS) {
      for (const entries of [configs.recommended, configs.strict]) {
        expect(entries[0]?.rules[id], id).toBe('error');
      }
      expect(Object.keys(configs['migrate-from-effect'][0]?.rules ?? {}), id).not.toContain(id);
    }
  });

  it('[FX-02] the oxlint recommended file and its render name both rules at error and migrate-from-effect names neither', () => {
    for (const id of FINALLY_RULE_IDS) {
      expect(oxlintJSON('recommended').rules[id], id).toBe('error');
      expect(renderedRules('recommended')[id], id).toBe('error');
      expect(Object.keys(oxlintJSON('migrate-from-effect').rules), id).not.toContain(id);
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
