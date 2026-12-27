import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { configs } from '../src/presets.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const OXLINT_PRESETS = ['recommended', 'migrate-from-effect'] as const;
const TYPE_CHECKED_ONLY = ['recommended-type-checked', 'strict-type-checked'];
const PROMISE_ROWS = ['no-floating-promises', 'no-misused-promises'];
const ID_PREFIXES = ['', '@typescript-eslint/', 'unicorn/', 'promise/'];
const ESLINT_PLUGIN_ROWS = ['no-thenable', 'no-multiple-resolved'];

const builtBorrowed = CATALOGUE.filter((row) => row.kind === 'borrowed' && row.status === 'built');

function isPreset(name: string): name is keyof typeof configs {
  return Object.keys(configs).includes(name);
}

function configRuleIds(name: string): readonly string[] {
  return isPreset(name) ? configs[name].flatMap((entry) => Object.keys(entry.rules)) : [];
}

function oxlintRuleIds(name: string): readonly string[] {
  const text = readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
  const parsed: unknown = JSON.parse(text);
  const found = isRecord(parsed) ? parsed['rules'] : undefined;
  expect(isRecord(found), name).toBe(true);
  return isRecord(found) ? Object.keys(found) : [];
}

describe('borrowed rows agree with the generated presets', () => {
  it('[BPA-01] the catalogue has built borrowed rows to walk', () => {
    expect(builtBorrowed.length).toBeGreaterThan(0);
  });

  it('[BPA-01][regression] every preset that a built borrowed row lists carries the third-party rule', () => {
    for (const row of builtBorrowed) {
      for (const preset of row.presets) {
        expect(isPreset(preset), `${row.id} lists the unknown preset ${preset}`).toBe(true);
        const ids = configRuleIds(preset);
        const held = ID_PREFIXES.some((prefix) => ids.includes(`${prefix}${row.id}`));
        expect(held, `${row.id} in ${preset}`).toBe(true);
      }
    }
  });

  it('[BPA-02][regression] every untyped built borrowed row that lists an oxlint preset is in its shipped file, except the two rules of an ESLint plugin', () => {
    const untyped = builtBorrowed.filter(
      (row) => row.needs !== 'types' && !ESLINT_PLUGIN_ROWS.includes(row.id),
    );
    expect(untyped.length).toBeGreaterThan(0);
    for (const name of OXLINT_PRESETS) {
      const ids = oxlintRuleIds(name);
      for (const row of untyped.filter((candidate) => candidate.presets.includes(name))) {
        const held = ids.includes(row.id) || ids.includes(`typescript/${row.id}`);
        expect(held, `${row.id} in the oxlint preset ${name}`).toBe(true);
      }
    }
  });

  it('[BPA-03] the two promise rows list only the type-checked tiers', () => {
    for (const id of PROMISE_ROWS) {
      expect(rowOf(id)?.presets, id).toStrictEqual(TYPE_CHECKED_ONLY);
    }
  });

  it('[BPA-03] [regression] the two promise rows still need type information', () => {
    for (const id of PROMISE_ROWS) {
      expect(rowOf(id), id).toMatchObject({ kind: 'borrowed', status: 'built', needs: 'types' });
    }
  });
});
