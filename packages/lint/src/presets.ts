import { eslintCompatPlugin } from '@oxlint/plugins';
import { CATALOGUE, presetMembers } from './catalogue.ts';
import type { CatalogueRow, PresetName } from './catalogue.ts';
import type { YagniRule } from './kit/create-rule.ts';
import { rules } from './rules/index.ts';

/** Severity of one rule inside a preset. */
export type RuleLevel = 'error' | 'warn' | 'off';

/** Rule settings of a preset keyed by the full rule id (`@better-effect/<name>`). */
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

/** Prefix of our rule ids in configs. */
export const PLUGIN_PREFIX = '@better-effect';

const PLUGIN_VERSION = '0.1.0';
const PRESET_NAMES: readonly PresetName[] = [
  'recommended',
  'strict',
  'migrate-from-effect',
  'typed',
];

/** Rows kept out of every preset until PT-15 decides how return types are enforced. */
const EXCLUDED_ROWS: ReadonlySet<string> = new Set(['explicit-return-type']);

function isPresetName(value: string): value is PresetName {
  return PRESET_NAMES.some((name) => name === value);
}

function levelIn(preset: PresetName, row: CatalogueRow): RuleLevel {
  return preset === 'strict' || preset === 'migrate-from-effect' ? 'error' : row.severity;
}

/** Builds the four presets from catalogue rows (built rows only); throws naming a row whose preset is unknown. */
export function buildPresets(catalogue: readonly CatalogueRow[]): Presets {
  const out: Record<PresetName, Record<string, RuleLevel>> = {
    recommended: {},
    strict: {},
    'migrate-from-effect': {},
    typed: {},
  };
  for (const row of catalogue) {
    for (const name of row.presets) {
      if (!isPresetName(name)) {
        throw new Error(`catalogue row "${row.id}" names unknown preset "${String(name)}"`);
      }
      if (row.status !== 'built' || EXCLUDED_ROWS.has(row.id)) continue;
      out[name][`${PLUGIN_PREFIX}/${row.id}`] = levelIn(name, row);
    }
  }
  return out;
}

/** The presets generated from the shipped catalogue. */
export const presets: Presets = buildPresets(CATALOGUE);

/** Borrowed third-party rule lists. */
export const borrowed: Borrowed = {
  repo: [
    {
      id: 'no-restricted-syntax',
      level: 'error',
      options: [
        {
          selector: 'ExportAllDeclaration',
          message: 'Use named re-exports instead of "export *".',
        },
        {
          selector: 'ImportNamespaceSpecifier',
          message: 'Use named imports instead of "import * as".',
        },
        {
          selector: 'TSEnumDeclaration',
          message: 'Use a literal union or a const object instead of an enum.',
        },
        {
          selector: 'TSModuleDeclaration:not([declare=true])',
          message: 'Use ES modules instead of non-ambient namespaces.',
        },
        {
          selector: 'TSParameterProperty',
          message: 'Declare the field and assign it in the constructor body.',
        },
      ],
      note: 'Hard repo rules: no wildcard exports or imports, enums, namespaces or parameter properties (erasable syntax only).',
    },
    {
      id: '@typescript-eslint/consistent-type-imports',
      level: 'error',
      options: [{ prefer: 'type-imports', fixStyle: 'separate-type-imports' }],
      note: 'Type-only names come from a top-level "import type" statement.',
    },
    {
      id: '@typescript-eslint/no-import-type-side-effects',
      level: 'error',
      options: [],
      note: 'Keeps "import type" statements free of inline type specifiers so they stay erasable.',
    },
    {
      id: 'no-restricted-imports',
      level: 'error',
      options: [
        {
          patterns: [
            {
              group: ['effect', 'effect/*', '@effect/*'],
              message: 'Library code must not import effect or @effect/*.',
            },
          ],
        },
      ],
      note: 'Library sources never depend on effect or @effect/* packages.',
    },
  ],
};

const base = eslintCompatPlugin({ meta: { name: PLUGIN_PREFIX }, rules });

/**
 * `eslintCompatPlugin` reads the per-file properties (`filename`, `sourceCode`, `cwd`) from the prototype of the
 * context a host passes to `create`. ESLint builds its context that way, rslint 0.10.1 passes a plain object that
 * carries them as own properties. A one-level `Object.create` makes both shapes work.
 */
function hostSafe(rule: YagniRule): YagniRule {
  const { create } = rule;
  if (create === undefined) return rule;
  return { ...rule, create: (context) => create(Object.create(context) as typeof context) };
}

const hostRules: Readonly<Record<string, YagniRule>> = Object.fromEntries(
  Object.entries(base.rules).map(([name, rule]) => [name, hostSafe(rule)]),
);

/** The plugin object. */
export const plugin: YagniPlugin = {
  meta: { name: PLUGIN_PREFIX, version: PLUGIN_VERSION },
  rules: hostRules,
  get configs() {
    return configs;
  },
  borrowed,
};

function flatConfigs(name: PresetName): readonly FlatConfigEntry[] {
  return [
    {
      name: `${PLUGIN_PREFIX}/${name}`,
      plugins: { [PLUGIN_PREFIX]: plugin },
      rules: presets[name],
    },
  ];
}

/** Flat-config arrays per preset, usable in ESLint and rslint. */
export const configs: Readonly<Record<PresetName, readonly FlatConfigEntry[]>> = {
  recommended: flatConfigs('recommended'),
  strict: flatConfigs('strict'),
  'migrate-from-effect': flatConfigs('migrate-from-effect'),
  typed: flatConfigs('typed'),
};

/** Renders the oxlint JSON preset text of a preset: our plugin as a jsPlugin plus the rule levels. */
export function renderOxlintPreset(name: PresetName): string {
  const json = {
    jsPlugins: [{ name: PLUGIN_PREFIX, specifier: '@better-effect/lint' }],
    rules: presets[name],
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** Names of the presets that ship as oxlint JSON files. */
export const OXLINT_PRESET_FILES: readonly PresetName[] = ['recommended', 'migrate-from-effect'];

/** Ids of the built rows of a preset (catalogue order), for diagnostics. */
export function presetRowIds(name: PresetName): readonly string[] {
  return presetMembers(name);
}
