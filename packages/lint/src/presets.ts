import type { CatalogueRow, PresetName } from './catalogue.ts';
import type { YagniRule } from './kit/create-rule.ts';

/** Severity of one rule inside a preset. */
export type RuleLevel = 'error' | 'warn' | 'off';

/** Rule settings of a preset keyed by the full rule id (`yagni-effect/<name>`). */
export type PresetRules = Readonly<Record<string, RuleLevel>>;

/** The four generated presets, each a rule map. */
export type Presets = Readonly<Record<PresetName, PresetRules>>;

/** One configured third-party rule of a borrowed list, with the agent-facing note that says why it is on. */
export interface BorrowedRule {
  readonly id: string;
  readonly level: RuleLevel;
  readonly options: readonly unknown[];
  readonly note: string;
}

/** Borrowed rule lists by name (`repo` = the repository hard rules). */
export interface Borrowed {
  readonly repo: readonly BorrowedRule[];
}

/** One flat-config object that ESLint and rslint accept. */
export interface FlatConfigEntry {
  readonly name: string;
  readonly plugins: Readonly<Record<string, YagniPlugin>>;
  readonly rules: PresetRules;
}

/** The plugin object: meta, rules, flat configs and borrowed lists. */
export interface YagniPlugin {
  readonly meta: { readonly name: string; readonly version: string };
  readonly rules: Readonly<Record<string, YagniRule>>;
  readonly configs: Readonly<Record<PresetName, readonly FlatConfigEntry[]>>;
  readonly borrowed: Borrowed;
}

/** Prefix of our rule ids in configs until the package rename. */
export const PLUGIN_PREFIX = 'yagni-effect';

/** Builds the four presets from catalogue rows (built rows only); throws naming a row whose preset is unknown. */
export function buildPresets(catalogue: readonly CatalogueRow[]): Presets {
  throw new Error(`not implemented (${String(catalogue.length)} rows)`);
}

const EMPTY_RULES: PresetRules = {};

/** The presets generated from the shipped catalogue. */
export const presets: Presets = {
  recommended: EMPTY_RULES,
  strict: EMPTY_RULES,
  'migrate-from-effect': EMPTY_RULES,
  typed: EMPTY_RULES,
};

/** Flat-config arrays per preset, usable in ESLint and rslint. */
export const configs: Readonly<Record<PresetName, readonly FlatConfigEntry[]>> = {
  recommended: [],
  strict: [],
  'migrate-from-effect': [],
  typed: [],
};

/** Borrowed third-party rule lists. */
export const borrowed: Borrowed = { repo: [] };

/** The plugin object. */
export const plugin: YagniPlugin = {
  meta: { name: PLUGIN_PREFIX, version: '0.0.0' },
  rules: {},
  configs,
  borrowed,
};
