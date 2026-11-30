/*
Feature: Generated presets and borrowed rule lists (packages/lint, src/presets.ts)
  As a user of the lint package (ESLint, rslint, oxlint) and of the CLI codemod
  I want presets that are generated from the catalogue rows and a plugin object that carries them
  So that the rule set I turn on never drifts from the catalogue and general lint is borrowed, not reinvented

  Task T-819 (phase 3 re-plan, tooling). Presets: `migrate-from-effect` (every migrate rule plus no-effect-import, all at error),
  `recommended` (built enforcer rows with their severity; explicit-return-type excluded), `strict` (warnings raised to errors),
  `typed` (rows with needs types; empty today). Borrowed `repo` list: no-restricted-syntax, typescript-eslint type-import rules,
  no-restricted-imports. Oxlint JSON presets live in presets/oxlint/.

  Scenario: every preset member is a registered rule or a borrowed rule id; no backlog row is present
  Scenario: migrate-from-effect contains every migrate rule and no-effect-import at error
  Scenario: recommended contains no migrate rule and no explicit-return-type
  Scenario: strict raises every warn to error
  Scenario: typed contains only needs:types rows (empty today)
  Scenario: borrowed.repo contains the wildcard and type-import rules with their agent notes (catalogue kind borrowed)
  Scenario: oxlint JSON presets parse and reference only rule ids that oxlint or the plugin provides (integration: `oxlint --print-config` style check through tools:lint-hosts fixtures)
  Scenario: exceptional: a catalogue row naming an unknown preset fails buildPresets with a message naming the row

  Added scenarios (same feature, our words):
  Scenario: the plugin object carries meta, rules, flat configs and the borrowed lists
    Given the exported plugin
    Then meta has a name and a version, rules equal the registered rules
    And configs has the four presets, each a non-empty array of flat-config objects for the non-typed presets, registering the plugin under its prefix
  Scenario: presets are generated from the rows given to buildPresets
    Given a catalogue of two built rows and one backlog row
    Then only the built rows appear, with the severity of their row

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import type { CatalogueRow, PresetName } from '../src/catalogue.ts';
import { rules } from '../src/rules/index.ts';
import { PLUGIN_PREFIX, borrowed, buildPresets, configs, plugin, presets } from '../src/presets.ts';
import type { PresetRules } from '../src/presets.ts';

const PRESET_NAMES: readonly PresetName[] = [
  'recommended',
  'strict',
  'migrate-from-effect',
  'typed',
];
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');

function fullId(id: string): string {
  return `${PLUGIN_PREFIX}/${id}`;
}

function borrowedIds(): ReadonlySet<string> {
  return new Set(borrowed.repo.map((rule) => rule.id));
}

function row(id: string): CatalogueRow {
  const found = CATALOGUE.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no row ${id}`);
  return found;
}

function oxlintJson(name: string): { jsPlugins: unknown; rules: Record<string, unknown> } {
  const text = readFileSync(path.join(PACKAGE_ROOT, 'presets/oxlint', `${name}.json`), 'utf8');
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null)
    throw new Error('oxlint preset is not an object');
  const { jsPlugins, rules: ruleMap } = parsed as Record<string, unknown>;
  if (typeof ruleMap !== 'object' || ruleMap === null)
    throw new Error('oxlint preset has no rules');
  return { jsPlugins, rules: { ...ruleMap } };
}

function oxlintBuiltinIds(): ReadonlySet<string> {
  const run = spawnSync('pnpm', ['oxlint', '--rules'], { cwd: REPO_ROOT, encoding: 'utf8' });
  const ids = new Set<string>();
  for (const line of run.stdout.split('\n')) {
    const match = /^\S+\s+(\S+)\s+(\S+)$/.exec(line.trim());
    if (match === null) continue;
    const [, scope, name] = match;
    ids.add(scope === 'eslint' ? String(name) : `${String(scope)}/${String(name)}`);
  }
  return ids;
}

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
    expect(Object.keys(strict).sort()).toEqual(Object.keys(recommended).sort());
    for (const [id, level] of Object.entries(recommended)) {
      expect(strict[id], id).toBe(level === 'warn' ? 'error' : level);
    }
    expect(Object.values(strict).includes('warn')).toBe(false);
  });

  it('[presets] typed contains only needs:types rows (empty today)', () => {
    const typedRows = CATALOGUE.filter((r) => r.status === 'built' && r.needs === 'types');
    expect(Object.keys(presets.typed).sort()).toEqual(typedRows.map((r) => fullId(r.id)).sort());
    expect(typedRows).toHaveLength(0);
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

  it('[presets] oxlint JSON presets parse and reference only rule ids that oxlint or the plugin provides', () => {
    const builtins = oxlintBuiltinIds();
    const ours = new Set(Object.keys(rules).map(fullId));
    for (const name of ['recommended', 'migrate-from-effect']) {
      const json = oxlintJson(name);
      expect(Array.isArray(json.jsPlugins), `${name} jsPlugins`).toBe(true);
      const ruleIds = Object.keys(json.rules);
      expect(ruleIds.length, name).toBeGreaterThan(0);
      for (const id of ruleIds)
        expect(ours.has(id) || builtins.has(id), `${name}: ${id}`).toBe(true);
    }
  });

  it('[presets] oxlint JSON presets equal the generated presets (no drift)', () => {
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      const generated: PresetRules = presets[name];
      const json = oxlintJson(name).rules;
      for (const [id, level] of Object.entries(generated))
        expect(json[id], `${name}: ${id}`).toBe(level);
    }
  });

  it('[presets] exceptional: a catalogue row naming an unknown preset fails buildPresets with a message naming the row', () => {
    const base = row('no-pipe-chains');
    const broken = { ...base, id: 'broken-row', presets: ['nope'] } as unknown as CatalogueRow;
    expect(() => buildPresets([broken])).toThrow(/broken-row/);
  });

  it('[presets] presets are generated from the rows given to buildPresets', () => {
    const built = row('no-pipe-chains');
    const migrate = row('migrate-gen');
    const backlog: CatalogueRow = {
      ...row('no-throw-failure'),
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
      expect(entries.length, name).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.plugins[PLUGIN_PREFIX], name).toBe(plugin);
        for (const id of Object.keys(entry.rules)) {
          expect(id.startsWith(`${PLUGIN_PREFIX}/`) || borrowedIds().has(id), id).toBe(true);
        }
      }
    }
  });
});

describe('[presets] plugin prefix (user decision 2026-11-30: @better-effect/lint)', () => {
  it('[presets] rule ids use the @better-effect prefix', () => {
    expect(PLUGIN_PREFIX).toBe('@better-effect');
  });
});
