import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import type { RepoConfigs } from '../src/internal/index.ts';
import { plugin } from '../src/presets.ts';
import { buildHostBlocks } from '../src/repo/rule-blocks.ts';
import type { InternalSetting, RuleRow } from '../src/repo/rule-blocks.ts';
import { REPO_ROOT, rulesFromBlocks } from './support/effective-rules.ts';
import type { EffectiveRules } from './support/effective-rules.ts';
import { repoConfigsFor } from '../src/internal/index.ts';
import { FIXTURE_SCOPES } from './support/fixture-scopes.ts';

const repoConfigs = repoConfigsFor(FIXTURE_SCOPES);

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const SOURCE_ENTRY = './src/internal/index.ts';
const DIST_ENTRY = './dist/internal/index.js';
const DIST_TYPES = './dist/internal/index.d.ts';
const PLUGIN_PREFIX = '@better-effect';
const INTERNAL_SPECIFIER = '@better-effect/lint/internal';
const GENERATOR_SCRIPT = 'gen:lint-config';
const OLD_GENERATOR_SCRIPT = 'gen:repo-config';
const BLOCKS_FILE = 'tools/scripts/lint-config/blocks.ts';
const BLOCKS_SPECIFIER = './tools/scripts/lint-config/blocks.ts';
const HOSTS: readonly (keyof RepoConfigs)[] = ['eslint'];
const SAMPLE_FILES: readonly string[] = [
  'packages/core/src/index.ts',
  'packages/core/test/named-error.spec.ts',
  'packages/lint/src/rules/index.ts',
  'tools/scripts/changed-lint.ts',
];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readJson = (file: string): Readonly<Record<string, unknown>> => {
  const parsed: unknown = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, file), 'utf8'));
  return isRecord(parsed) ? parsed : {};
};

const exportsOf = (holder: unknown): unknown => (isRecord(holder) ? holder['exports'] : undefined);

const loadEntry = async (file: string): Promise<Readonly<Record<string, unknown>>> => {
  const loaded: unknown = await import(file);
  return isRecord(loaded) ? Object.fromEntries(Object.entries(loaded)) : {};
};

const subpathOf = (map: unknown, subpath: string): Readonly<Record<string, unknown>> => {
  const found = isRecord(map) ? map[subpath] : undefined;
  return isRecord(found) ? found : {};
};

const textOf = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');

const isSetting = (value: unknown): value is InternalSetting =>
  isRecord(value) && typeof value['gate'] === 'string' && typeof value['level'] === 'string';

const ownRows = (): readonly RuleRow[] =>
  CATALOGUE.filter((row) => row.kind !== 'borrowed').flatMap((row): RuleRow[] => {
    const settings: unknown = Reflect.get(row, 'internal');
    const hosts: unknown = Reflect.get(row, 'host');
    return Array.isArray(settings) && Array.isArray(hosts)
      ? [{ id: row.id, host: hosts.map(String), internal: settings.filter(isSetting) }]
      : [];
  });

const ownKeysOnly = (rules: EffectiveRules): EffectiveRules =>
  Object.fromEntries(
    Object.entries(rules).filter(([name]) => name.startsWith(`${PLUGIN_PREFIX}/`)),
  );

const mustBeFrozen = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && value !== plugin;

const frozenProblems = (value: unknown, label: string): readonly string[] => {
  if (!mustBeFrozen(value)) {
    return [];
  }
  return [
    ...(Object.isFrozen(value) ? [] : [label]),
    ...Object.entries(value).flatMap(([key, child]) => frozenProblems(child, `${label}.${key}`)),
  ];
};

describe('[internal-entry][DL-304] repository-only configs live under @better-effect/lint/internal', () => {
  it('[IE-01] the manifest maps ./internal to src/internal/index.ts with the conditions and order of exports["."], and publishConfig.exports mirrors it without the source condition', () => {
    const manifest = readJson('package.json');
    const root = subpathOf(exportsOf(manifest), '.');
    const internal = subpathOf(exportsOf(manifest), './internal');
    expect(Object.keys(internal)).toStrictEqual(Object.keys(root));
    expect(Object.values(internal)).toStrictEqual(Object.keys(root).map(() => SOURCE_ENTRY));
    const published = subpathOf(exportsOf(manifest['publishConfig']), './internal');
    expect(Object.keys(published)).toStrictEqual(['types', 'import', 'default']);
    expect(published).toStrictEqual({ types: DIST_TYPES, import: DIST_ENTRY, default: DIST_ENTRY });
  });

  it('[IE-02] the root entry exports no repoConfigs', async () => {
    const loaded = await loadEntry('../src/index.ts');
    expect(Object.keys(loaded)).not.toContain('repoConfigs');
  });

  it('[IE-03][regression] ./internal exports the scope-taking config builders, the scope names, defineRow, findConflictingDepNames and findUndeclaredUses and nothing else at run time', async () => {
    const loaded = await loadEntry('../src/internal/index.ts');
    expect(Object.keys(loaded)).toStrictEqual([
      'SCOPE_NAMES',
      'changedHints',
      'defineRow',
      'findConflictingDepNames',
      'findUndeclaredUses',
      'gateBlocks',
      'repoConfigsFor',
      'rootBlocks',
    ]);
  });

  it('[IE-08][regression] the root entry exports no findUndeclaredUses', async () => {
    const loaded = await loadEntry('../src/index.ts');
    expect(Object.keys(loaded)).not.toContain('findUndeclaredUses');
  });

  it('[IE-04] repoConfigs has one eslint key whose root-gate blocks carry the named plugin config', () => {
    expect(Object.keys(repoConfigs).toSorted()).toStrictEqual(['eslint']);
    for (const host of HOSTS) {
      const entries = repoConfigs[host];
      expect(entries.length, host).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.name.length, host).toBeGreaterThan(0);
        expect(entry.plugins[PLUGIN_PREFIX], host).toBe(plugin);
      }
      const names = new Set(entries.flatMap((entry) => Object.keys(entry.rules)));
      expect(names.has('@typescript-eslint/consistent-type-imports'), host).toBe(true);
      expect(names.has('no-empty'), host).toBe(true);
      expect(names.has('consistent-type-imports'), host).toBe(false);
      expect(names.has('@typescript-eslint/no-empty'), host).toBe(false);
      const blocks = buildHostBlocks(host, ownRows(), [], 'root', FIXTURE_SCOPES);
      for (const file of SAMPLE_FILES) {
        expect(ownKeysOnly(rulesFromBlocks(entries, file)), `${host} ${file}`).toStrictEqual(
          rulesFromBlocks(blocks, file),
        );
      }
    }
  });

  it('[IE-05][regression] repoConfigs has no internal key: the old shape is gone', () => {
    expect('internal' in repoConfigs).toBe(false);
  });

  it('[IE-06] repoConfigs and its entries are deeply frozen, so a caller cannot change them', () => {
    expect(frozenProblems(repoConfigs, 'repoConfigs')).toStrictEqual([]);
    for (const host of HOSTS) {
      const [first] = repoConfigs[host];
      expect(first, host).toBeDefined();
      expect(() => Object.assign(first?.rules ?? {}, { extra: 'error' }), host).toThrow(TypeError);
    }
  });

  it('[IE-07] eslint.config.ts takes the repository config that joins the internal builders with the repository scopes, and the root has the generator script', () => {
    expect(textOf(BLOCKS_FILE)).toContain(`'${INTERNAL_SPECIFIER}'`);
    const text = textOf('eslint.config.ts');
    expect(text).toContain(`'${BLOCKS_SPECIFIER}'`);
    expect(text).not.toContain('configs.recommended');
    expect(text).not.toContain("from '@better-effect/lint';");
    const rootManifest: unknown = JSON.parse(textOf('package.json'));
    const rootScripts = isRecord(rootManifest) ? rootManifest['scripts'] : undefined;
    expect(isRecord(rootScripts) ? Object.keys(rootScripts) : []).toContain(GENERATOR_SCRIPT);
    const scripts = readJson('package.json')['scripts'];
    expect(isRecord(scripts) ? Object.keys(scripts) : []).not.toContain(OLD_GENERATOR_SCRIPT);
  });
});
