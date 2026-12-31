import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { rules } from '../src/rules/index.ts';
import { configs, presets, renderOxlintPreset } from '../src/presets.ts';
import type { PresetRules } from '../src/presets.ts';
import {
  BACKLOG_IDS,
  INTERNAL_EXTRA,
  MIGRATE_EXTRA,
  RECOMMENDED_IDS,
  RECOMMENDED_NOT_MIGRATE,
  RECOMMENDED_TYPES_ROWS,
  RECOMMENDED_WARN,
  STRICT_EXTRA,
  TYPES_ROWS,
  plainIDs,
  sorted,
} from './support/preset-members.ts';
import { TYPE_CHECKED_TIERS } from './support/catalogue-constants.ts';
import { PRESET_NAMES, fullId, row } from './support/preset-rows.ts';

const presetMap: Readonly<Record<string, PresetRules | undefined>> = presets;

describe('[presets] literal member lists (T-990 drift test)', () => {
  it('[presets] recommended holds exactly the listed rules (63) with the listed warnings', () => {
    expect(RECOMMENDED_IDS).toHaveLength(63);
    expect(plainIDs(presets.recommended)).toStrictEqual(sorted(RECOMMENDED_IDS));
    for (const id of RECOMMENDED_IDS) {
      expect(presets.recommended[fullId(id)], id).toBe(
        RECOMMENDED_WARN.includes(id) ? 'warn' : 'error',
      );
    }
  });

  it('[presets] strict holds recommended plus the eleven strict rows, all at error', () => {
    expect(plainIDs(presets.strict)).toStrictEqual(sorted([...RECOMMENDED_IDS, ...STRICT_EXTRA]));
    expect(Object.keys(presets.strict)).toHaveLength(74);
    expect(new Set(Object.values(presets.strict))).toStrictEqual(new Set(['error']));
  });

  it('[presets] migrate-from-effect holds recommended plus race-semantics, no-effect-import, no-wire-deps and the 17 migrate rules', () => {
    expect(MIGRATE_EXTRA).toHaveLength(20);
    expect(plainIDs(presets['migrate-from-effect'])).toStrictEqual(
      sorted([
        ...RECOMMENDED_IDS.filter((id) => !RECOMMENDED_NOT_MIGRATE.includes(id)),
        ...MIGRATE_EXTRA,
      ]),
    );
    expect(Object.keys(presets['migrate-from-effect'])).toHaveLength(82);
    expect(new Set(Object.values(presets['migrate-from-effect']))).toStrictEqual(
      new Set(['error']),
    );
  });

  it('[presets] strict-type-checked holds the seven needs-types rows and recommended-type-checked the four of letter R', () => {
    expect(plainIDs(presetMap['strict-type-checked'] ?? {})).toStrictEqual(sorted(TYPES_ROWS));
    expect(plainIDs(presetMap['recommended-type-checked'] ?? {})).toStrictEqual(
      sorted(RECOMMENDED_TYPES_ROWS),
    );
  });

  it('[presets] race-semantics is in migrate-from-effect only', () => {
    expect(row('race-semantics')?.status).toBe('built');
    expect(Object.keys(rules)).toContain('race-semantics');
    expect(presets['migrate-from-effect'][fullId('race-semantics')]).toBe('error');
    for (const name of ['recommended', 'strict', ...TYPE_CHECKED_TIERS]) {
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain(fullId('race-semantics'));
    }
  });

  it('[NUF-25] no-untyped-failure is in strict at error and in strict-type-checked, and in neither recommended nor migrate-from-effect', () => {
    expect(presets.strict[fullId('no-untyped-failure')]).toBe('error');
    expect(Object.keys(presetMap['strict-type-checked'] ?? {})).toContain(
      fullId('no-untyped-failure'),
    );
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(Object.keys(presets[name]), name).not.toContain(fullId('no-untyped-failure'));
    }
  });

  it('[presets] no-unused-deps is registered, built, and in recommended (warn), strict and migrate-from-effect', () => {
    expect(row('no-unused-deps')?.status).toBe('built');
    expect(Object.keys(rules)).toContain('no-unused-deps');
    expect(presets.recommended[fullId('no-unused-deps')]).toBe('warn');
    expect(presets.strict[fullId('no-unused-deps')]).toBe('error');
    expect(presets['migrate-from-effect'][fullId('no-unused-deps')]).toBe('error');
    expect(Object.keys(presetMap['recommended-type-checked'] ?? {})).not.toContain(
      fullId('no-unused-deps'),
    );
  });

  it('[presets] no built plugin row is left out of every preset except the flagged no-comments (until #1158), the flagged see-link-resolves and the repository-only rows', () => {
    const inSome = new Set(PRESET_NAMES.flatMap((name) => Object.keys(presetMap[name] ?? {})));
    const left = CATALOGUE.filter(
      (r) =>
        r.status === 'built' &&
        r.kind !== 'borrowed' &&
        r.engine !== 'l3' &&
        !inSome.has(fullId(r.id)),
    ).map((r) => r.id);
    expect(sorted(left)).toStrictEqual(
      sorted(['no-comments', 'see-link-resolves', ...INTERNAL_EXTRA]),
    );
  });

  it('[presets] the dropped explicit-concurrency (DL-59) is not registered and in no preset (exceptional)', () => {
    expect(Object.keys(rules)).not.toContain('explicit-concurrency');
    expect(row('explicit-concurrency')).toBeUndefined();
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetMap[name] ?? {})).not.toContain(fullId('explicit-concurrency'));
    }
  });

  it('[Q22] the dropped no-effect-construct is not registered, has no row and is in no preset (exceptional)', () => {
    expect(Object.keys(rules)).not.toContain('no-effect-construct');
    expect(row('no-effect-construct')).toBeUndefined();
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain(fullId('no-effect-construct'));
    }
  });

  it('[presets] no-conflicting-dep-names is a built L3 row, so it is registered nowhere and in no preset (exceptional)', () => {
    expect(row('no-conflicting-dep-names')?.presets).toStrictEqual([]);
    expect(row('no-conflicting-dep-names')?.engine).toBe('l3');
    expect(row('no-conflicting-dep-names')?.status).toBe('built');
    expect(row('no-conflicting-dep-names')?.severity).toBe('error');
    expect(Object.keys(rules)).not.toContain('no-conflicting-dep-names');
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain(
        fullId('no-conflicting-dep-names'),
      );
    }
  });

  it('[presets] the backlog rows are not registered and in no preset (exceptional)', () => {
    for (const id of BACKLOG_IDS) {
      expect(Object.keys(rules), id).not.toContain(id);
      expect(row(id)?.status, id).toBe('backlog');
      for (const name of PRESET_NAMES) {
        expect(Object.keys(presetMap[name] ?? {}), `${name}: ${id}`).not.toContain(fullId(id));
      }
    }
  });

  it('[presets] explicit-return-type is registered and in strict and adopt only (DL-338)', () => {
    expect(Object.keys(rules)).toContain('explicit-return-type');
    expect(presets.strict[fullId('explicit-return-type')]).toBe('error');
    expect(presets.adopt[fullId('explicit-return-type')]).toBe('warn');
    for (const name of PRESET_NAMES.filter((tier) => tier !== 'strict' && tier !== 'adopt')) {
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain(
        fullId('explicit-return-type'),
      );
    }
  });

  it('[NR-26] no-race-with-sleep is in strict at error and in adopt at warn only', () => {
    expect(Object.keys(rules)).toContain('no-race-with-sleep');
    expect(presets.strict[fullId('no-race-with-sleep')]).toBe('error');
    expect(presets.adopt[fullId('no-race-with-sleep')]).toBe('warn');
    for (const name of PRESET_NAMES.filter((tier) => tier !== 'strict' && tier !== 'adopt')) {
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain(fullId('no-race-with-sleep'));
    }
  });

  it('[presets] every built plugin row is registered and every registered rule has a built row', () => {
    const built = CATALOGUE.filter(
      (r) => r.status === 'built' && r.kind !== 'borrowed' && r.engine !== 'l3',
    ).map((r) => r.id);
    expect(Object.keys(rules)).not.toContain('no-empty-catch');
    expect(sorted(Object.keys(rules))).toStrictEqual(sorted(built));
    expect(built).toHaveLength(Object.keys(rules).length);
  });

  it('[PZM-20] recommended warns prefer-zod-mini with the mini option in the flat configs', () => {
    const prefer = fullId('prefer-zod-mini');
    const option = { validator: 'zod/mini' };
    expect(presets.recommended[fullId('no-zod-classic-in-mini')]).toBe('error');
    expect(presets.recommended[prefer]).toBe('warn');
    expect(configs.recommended[0]?.rules[prefer]).toStrictEqual(['warn', option]);
    expect(configs.strict[0]?.rules[prefer]).toStrictEqual(['error', option]);
  });

  it('[PZM-23] adopt, migrate-from-effect and the type-checked presets hold the zod rules as criterion 8 says', () => {
    const beside = fullId('no-zod-classic-in-mini');
    const prefer = fullId('prefer-zod-mini');
    const option = { validator: 'zod/mini' };
    expect(presets.adopt[beside]).toBe('warn');
    expect(presets.adopt[prefer]).toBe('warn');
    expect(configs.adopt[0]?.rules[prefer]).toStrictEqual(['warn', option]);
    expect(presets['migrate-from-effect'][beside]).toBe('error');
    expect(Object.keys(presets['migrate-from-effect'])).not.toContain(prefer);
    for (const [name, level] of [
      ['recommended-type-checked', 'warn'],
      ['strict-type-checked', 'error'],
    ] as const) {
      expect(Object.keys(presets[name]), name).not.toContain(beside);
      expect(Object.keys(presets[name]), name).not.toContain(prefer);
      expect(configs[name][0]?.rules[beside], name).toBe('error');
      expect(configs[name][0]?.rules[prefer], name).toStrictEqual([level, option]);
    }
  });

  it('[PZM-32] the strict and adopt oxlint renders give prefer-zod-mini the mini option and keep the airlock folder', () => {
    const rendered = (name: 'strict' | 'adopt'): unknown => JSON.parse(renderOxlintPreset(name));
    const entries = (level: 'error' | 'warn') => ({
      rules: {
        [fullId('prefer-zod-mini')]: [level, { validator: 'zod/mini' }],
        [fullId('airlock-at-edges')]: [level, { airlockDirs: ['airlocks'] }],
      },
    });
    expect(rendered('strict')).toMatchObject(entries('error'));
    expect(rendered('adopt')).toMatchObject(entries('warn'));
  });
});
