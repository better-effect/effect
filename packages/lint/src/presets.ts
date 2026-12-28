import { eslintCompatPlugin } from '@oxlint/plugins';
import { CATALOGUE, presetMembers } from './catalogue.ts';
import type { CatalogueRow, PresetName } from './catalogue/row-types.ts';
import { BORDER_FOLDER } from './kit/airlock-border.ts';
import type { YagniRule } from './kit/create-rule.ts';
import { hostSafe } from './kit/host-safe.ts';
import { tierOf } from './limits.ts';
import { borrowed } from './presets/borrowed.ts';
import type { Borrowed, BorrowedRule } from './presets/borrowed.ts';
import type { Severity } from './types.ts';
import { rules } from './rules/index.ts';
import { COMPAT_RULE_MARKERS } from './compat/generated.ts';

export { borrowed } from './presets/borrowed.ts';
export type { Borrowed, BorrowedRule } from './presets/borrowed.ts';

/**
 * The rules of one preset with their severity.
 * @see https://better-effect.dev/api/lint/PresetRules
 */
export type PresetRules = Readonly<Record<string, Severity>>;

export type RuleEntry = Severity | readonly [Severity, ...unknown[]];

export type Presets = Readonly<Record<PresetName, PresetRules>>;

/**
 * One entry of an ESLint flat config.
 * @see https://better-effect.dev/api/lint/FlatConfigEntry
 */
export interface FlatConfigEntry {
  readonly name: string;
  readonly files?: readonly string[];
  readonly plugins: Readonly<Record<string, YagniPlugin>>;
  readonly rules: Readonly<Record<string, RuleEntry>>;
}

/**
 * The lint plugin object that the package exports.
 * @see https://better-effect.dev/api/lint/YagniPlugin
 */
export interface YagniPlugin {
  readonly meta: { readonly name: string; readonly version: string };
  readonly rules: Readonly<Record<string, YagniRule>>;
  readonly configs: Readonly<Record<PresetName, readonly FlatConfigEntry[]>>;
  readonly borrowed: Borrowed;
}

/**
 * The prefix of every rule name of the plugin.
 * @see https://better-effect.dev/api/lint/PLUGIN_PREFIX
 */
export const PLUGIN_PREFIX = '@better-effect';

const PLUGIN_VERSION = '0.1.0-alpha.0';
const AIRLOCK_RULE = `${PLUGIN_PREFIX}/airlock-at-edges`;
const RECIPE_FOLDER_OPTIONS = Object.freeze({ airlockDirs: Object.freeze([BORDER_FOLDER]) });
const PRESET_NAMES: readonly PresetName[] = Object.freeze<PresetName[]>([
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'migrate-from-effect',
  'adopt',
]);

const BASE_TIER: Readonly<Record<PresetName, PresetName | undefined>> = Object.freeze({
  recommended: undefined,
  'recommended-type-checked': 'recommended',
  strict: undefined,
  'strict-type-checked': 'strict',
  'migrate-from-effect': undefined,
  adopt: undefined,
});

const TYPE_CHECKED_TIERS: readonly PresetName[] = Object.freeze<PresetName[]>([
  'recommended-type-checked',
  'strict-type-checked',
]);

function isPresetName(value: string): value is PresetName {
  return PRESET_NAMES.some((name) => name === value);
}

function levelIn(
  preset: PresetName,
  { id, severity }: Pick<CatalogueRow, 'id' | 'severity'>,
): Severity {
  if (preset === 'adopt') return 'warn';
  if (preset === 'migrate-from-effect' && Object.hasOwn(COMPAT_RULE_MARKERS, id)) return severity;
  return preset === 'strict' || preset === 'strict-type-checked' || preset === 'migrate-from-effect'
    ? 'error'
    : row.severity;
}

/**
 * Builds the rules of each preset from catalogue rows.
 * @see https://better-effect.dev/api/lint/buildPresets
 */
export function buildPresets(catalogue: readonly CatalogueRow[]): Presets {
  const out: Record<PresetName, Record<string, Severity>> = {
    recommended: {},
    'recommended-type-checked': {},
    strict: {},
    'strict-type-checked': {},
    'migrate-from-effect': {},
    adopt: {},
  };
  for (const row of catalogue) {
    const { id, severity, presets: names, status, kind } = row;
    if (status !== 'built' || kind === 'borrowed') continue;
    for (const name of names.filter(isPresetName)) {
      out[name][`${PLUGIN_PREFIX}/${id}`] = levelIn(name, { id, severity });
    }
  }
  for (const id of Object.keys(out.strict)) out.adopt[id] = 'warn';
  return Object.freeze({
    recommended: Object.freeze(out.recommended),
    'recommended-type-checked': Object.freeze(out['recommended-type-checked']),
    strict: Object.freeze(out.strict),
    'strict-type-checked': Object.freeze(out['strict-type-checked']),
    'migrate-from-effect': Object.freeze(out['migrate-from-effect']),
    adopt: Object.freeze(out.adopt),
  });
}

/**
 * The plugin rules of every preset, by preset name; a type-checked tier leaves out those that only its base tier lists.
 * @see https://better-effect.dev/api/lint/presets
 */
export const presets: Presets = Object.freeze(buildPresets(CATALOGUE));

/**
 * The file patterns that the borrowed TypeScript rules apply to.
 * @see https://better-effect.dev/api/lint/BORROWED_TYPESCRIPT_FILES
 */
export const BORROWED_TYPESCRIPT_FILES: readonly string[] = Object.freeze(['**/*.ts']);

const USER_TYPESCRIPT_RULE_IDS: readonly string[] = Object.freeze([
  '@typescript-eslint/consistent-type-imports',
  '@typescript-eslint/no-namespace',
]);

const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';

const OXLINT_TYPESCRIPT_SCOPE = 'typescript';

const base = Object.freeze(eslintCompatPlugin({ meta: { name: PLUGIN_PREFIX }, rules }));

const hostRules: Readonly<Record<string, YagniRule>> = Object.freeze(
  Object.fromEntries(Object.entries(base.rules).map(([name, rule]) => [name, hostSafe(rule)])),
);

/**
 * The lint plugin with its rules, presets and borrowed rules.
 * @see https://better-effect.dev/api/lint/default
 */
export const plugin: YagniPlugin = Object.freeze({
  meta: Object.freeze({ name: PLUGIN_PREFIX, version: PLUGIN_VERSION }),
  rules: hostRules,
  get configs() {
    return configs;
  },
  borrowed,
});

function borrowedLevel(
  name: PresetName,
  rule: Pick<BorrowedRule, 'level'>,
  row: CatalogueRow,
  levelFromRow: boolean,
): Severity {
  if (levelFromRow) return levelIn(name, row);
  return name === 'adopt' ? 'warn' : rule.level;
}

function switchedOn(
  name: PresetName,
  candidates: readonly BorrowedRule[],
  levelFromRow = false,
): Readonly<Record<string, RuleEntry>> {
  const out: Record<string, RuleEntry> = {};
  for (const rule of candidates) {
    const rowId = rule.id.replace(TYPESCRIPT_ESLINT_PREFIX, '');
    const row = CATALOGUE.find((candidate) => candidate.id === rowId);
    if (row?.kind !== 'borrowed' || row.status !== 'built') {
      continue;
    }
    const enabled =
      row.presets.includes(name) || (name === 'adopt' && row.presets.includes('strict'));
    if (!enabled) continue;
    const tier = tierOf(name, rule);
    const level = borrowedLevel(name, tier, row, levelFromRow);
    out[rule.id] =
      tier.options.length === 0
        ? level
        : Object.freeze<[Severity, ...unknown[]]>([level, ...tier.options]);
  }
  return Object.freeze(out);
}

function coreBorrowedRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  const core = [...borrowed.recommended, ...borrowed.typed].filter(
    (rule) => !rule.id.includes('/'),
  );
  return switchedOn(name, core);
}

function typescriptBorrowedRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  const chosen = borrowed.recommended.filter((rule) => USER_TYPESCRIPT_RULE_IDS.includes(rule.id));
  return switchedOn(name, chosen, true);
}

function typedBorrowedRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  return TYPE_CHECKED_TIERS.includes(name) ? switchedOn(name, borrowed.typed) : Object.freeze({});
}

function typescriptEntries(name: PresetName): readonly FlatConfigEntry[] {
  const typescriptRules = {
    ...typescriptBorrowedRules(name),
    ...typedBorrowedRules(name),
  };
  if (Object.keys(typescriptRules).length === 0) return [];
  return [
    Object.freeze({
      name: `${PLUGIN_PREFIX}/${name}/typescript`,
      files: BORROWED_TYPESCRIPT_FILES,
      plugins: Object.freeze({ [PLUGIN_PREFIX]: plugin }),
      rules: Object.freeze(typescriptRules),
    }),
  ];
}

function withRecipeFolder(rulesOfPreset: PresetRules): Readonly<Record<string, RuleEntry>> {
  const level = rulesOfPreset[AIRLOCK_RULE];
  if (level === undefined) return rulesOfPreset;
  const entry = Object.freeze<[Severity, ...unknown[]]>([level, RECIPE_FOLDER_OPTIONS]);
  return { ...rulesOfPreset, [AIRLOCK_RULE]: entry };
}

function flatConfigs(name: PresetName): readonly FlatConfigEntry[] {
  const baseTier = BASE_TIER[name];
  return [
    ...(baseTier === undefined ? [] : flatConfigs(baseTier)),
    Object.freeze({
      name: `${PLUGIN_PREFIX}/${name}`,
      plugins: Object.freeze({ [PLUGIN_PREFIX]: plugin }),
      rules: Object.freeze({ ...withRecipeFolder(presets[name]), ...coreBorrowedRules(name) }),
    }),
    ...typescriptEntries(name),
  ];
}

/**
 * The ESLint flat config of every preset, by preset name.
 * @see https://better-effect.dev/api/lint/configs
 */
export const configs: Readonly<Record<PresetName, readonly FlatConfigEntry[]>> = Object.freeze({
  recommended: Object.freeze(flatConfigs('recommended')),
  'recommended-type-checked': Object.freeze(flatConfigs('recommended-type-checked')),
  strict: Object.freeze(flatConfigs('strict')),
  'strict-type-checked': Object.freeze(flatConfigs('strict-type-checked')),
  'migrate-from-effect': Object.freeze(flatConfigs('migrate-from-effect')),
  adopt: Object.freeze(flatConfigs('adopt')),
});

function oxlintRules(name: PresetName): PresetRules {
  const typed = new Set(
    CATALOGUE.filter((row) => row.needs === 'types').map((row) => `${PLUGIN_PREFIX}/${row.id}`),
  );
  return Object.fromEntries(Object.entries(presets[name]).filter(([id]) => !typed.has(id)));
}

function oxlintTypescriptRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  return Object.fromEntries(
    Object.entries(typescriptBorrowedRules(name)).map(([id, entry]) => [
      id.replace(TYPESCRIPT_ESLINT_PREFIX, `${OXLINT_TYPESCRIPT_SCOPE}/`),
      entry,
    ]),
  );
}

function withShortEntriesOnOneLine(text: string): string {
  return text.replaceAll(/\[\n\s+("\w+"),\n\s+([\w"-]+)\n\s+\]/g, '[$1, $2]');
}

/**
 * Writes the oxlint config file of a preset as JSON text.
 * @see https://better-effect.dev/api/lint/renderOxlintPreset
 */
export function renderOxlintPreset(name: PresetName): string {
  const json = {
    jsPlugins: [{ name: PLUGIN_PREFIX, specifier: '@better-effect/lint' }],
    rules: {
      ...withRecipeFolder(oxlintRules(name)),
      ...coreBorrowedRules(name),
      ...oxlintTypescriptRules(name),
    },
  };
  return `${withShortEntriesOnOneLine(JSON.stringify(json, null, 2))}\n`;
}

/**
 * The presets that ship as an oxlint config file.
 * @see https://better-effect.dev/api/lint/OXLINT_PRESET_FILES
 */
export const OXLINT_PRESET_FILES: readonly PresetName[] = Object.freeze<PresetName[]>([
  'recommended',
  'migrate-from-effect',
]);

/**
 * Lists the ids of the plugin rules that name the preset; a type-checked tier leaves out those that only its base tier lists.
 * @see https://better-effect.dev/api/lint/presetRowIds
 */
export function presetRowIds(name: PresetName): readonly string[] {
  return presetMembers(name);
}
