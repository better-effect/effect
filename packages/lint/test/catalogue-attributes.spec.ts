import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, presetMembers, rowOf } from '../src/catalogue.ts';
import { HOSTS, PRESETS, REPO_ONLY_IDS, membersOf } from './support/catalogue-constants.ts';
import { ATTRIBUTES, CK05_IDS, RENAMES } from './support/catalogue-attributes.ts';

const fieldOf = (found: object | undefined, key: string): unknown =>
  found === undefined ? undefined : Reflect.get(found, key);

const listOf = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

describe('catalogue row attributes', () => {
  for (const [id, expected] of Object.entries(ATTRIBUTES)) {
    it(`[catalogue] row ${id} has the attributes the plan lists`, () => {
      const found = rowOf(id);
      expect(found, id).toBeDefined();
      const actual: Readonly<Record<string, unknown>> = { ...found };
      for (const [key, value] of Object.entries(expected))
        expect(actual[key], `${id}.${key}`).toStrictEqual(value);
    });
  }

  it('[catalogue] repo-only rows are in no user preset and carry no repository settings', () => {
    for (const id of REPO_ONLY_IDS) {
      const found = rowOf(id);
      expect(found?.presets, id).toStrictEqual([]);
      expect(fieldOf(found, 'internal'), id).toBeUndefined();
    }
  });

  it('[catalogue] every row lists known hosts and no repository settings; an L3 row lists no host', () => {
    for (const found of CATALOGUE) {
      const hosts = listOf(fieldOf(found, 'host'));
      expect({ id: found.id, hosts: hosts.length > 0 }).toStrictEqual({
        id: found.id,
        hosts: found.engine !== 'l3',
      });
      for (const host of hosts) {
        expect(HOSTS, found.id).toContain(host);
      }
      expect(fieldOf(found, 'internal'), found.id).toBeUndefined();
    }
  });

  it('[catalogue][regression] a type-aware row uses ESLint and every other plugin row names one tool', () => {
    const pluginRows = CATALOGUE.filter(
      (row) => row.kind !== 'borrowed' && row.status === 'built' && row.engine !== 'l3',
    );
    expect(pluginRows).not.toHaveLength(0);
    for (const found of pluginRows) {
      const hosts = listOf(fieldOf(found, 'host'));
      expect({ id: found.id, count: hosts.length }).toStrictEqual({ id: found.id, count: 1 });
      if (found.needs === 'types')
        expect({ id: found.id, hosts }).toStrictEqual({ id: found.id, hosts: ['eslint'] });
    }
  });

  it('[T-1139] the promoted H7 rows carry the preset letters of the plan', () => {
    const recommended = ['recommended', 'strict', 'migrate-from-effect'];
    expect(rowOf('race-semantics')?.presets).toStrictEqual(['migrate-from-effect']);
    expect(rowOf('unwrap-at-edges')?.presets).toStrictEqual(recommended);
    expect(rowOf('no-underscore-tag')?.presets).toStrictEqual(recommended);
    expect(rowOf('no-unused-deps')?.presets).toStrictEqual(recommended);
    expect(rowOf('no-conflicting-dep-names')?.presets).toStrictEqual([]);
  });

  it('[catalogue] borrowed rows are built config-only rows and keep their kind', () => {
    for (const id of [
      'consistent-type-assertions',
      'consistent-type-imports',
      'no-floating-promises',
      'no-misused-promises',
      'no-namespace',
    ]) {
      expect(rowOf(id)?.kind, id).toBe('borrowed');
      expect(rowOf(id)?.status, id).toBe('built');
    }
  });
});

describe('catalogue presets', () => {
  it('[catalogue] every preset member exists as a built row', () => {
    for (const preset of PRESETS) {
      for (const id of membersOf(preset)) {
        const row = rowOf(id);
        expect(row?.status).toBe('built');
        expect(row?.presets).toContain(preset);
      }
    }
    expect(presetMembers('recommended').length).toBeGreaterThan(0);
  });

  it('[catalogue] migrate-from-effect contains every built migrate row, no-effect-import and the CK-05 rules', () => {
    const members = presetMembers('migrate-from-effect');
    const builtMigrate = CATALOGUE.filter(
      (row) => row.kind === 'migrate' && row.status === 'built',
    );
    expect(builtMigrate.length).toBeGreaterThan(0);
    for (const row of builtMigrate) expect(members).toContain(row.id);
    for (const id of ['no-effect-import', ...CK05_IDS]) {
      const row = rowOf(id);
      expect(row?.presets).toContain('migrate-from-effect');
      if (row?.status === 'built') expect(members).toContain(id);
    }
  });

  it('[catalogue] recommended contains no migrate row', () => {
    for (const id of presetMembers('recommended')) {
      expect(rowOf(id)?.kind).not.toBe('migrate');
    }
    for (const row of CATALOGUE) {
      if (row.kind === 'migrate') expect(row.presets).not.toContain('recommended');
    }
    expect(presetMembers('recommended').length).toBeGreaterThan(0);
  });

  it('[catalogue] backlog rows have status backlog and are in no generated preset; an L3 row is built and in no preset (exceptional)', () => {
    const l3 = rowOf('no-conflicting-dep-names');
    expect({ engine: l3?.engine, status: l3?.status }).toStrictEqual({
      engine: 'l3',
      status: 'built',
    });
    const backlog = CATALOGUE.filter((row) => row.status === 'backlog');
    for (const preset of PRESETS) {
      const members = membersOf(preset);
      for (const row of backlog) expect(members).not.toContain(row.id);
    }
  });
});

describe('catalogue renames', () => {
  for (const [id, oldName] of RENAMES) {
    it(`[catalogue] records ${oldName} as renamedFrom of ${id}`, () => {
      expect(rowOf(id)?.renamedFrom).toBe(oldName);
    });
  }
});
