import { eslintCompatPlugin } from '@oxlint/plugins';
import { CATALOGUE, presetMembers } from './catalogue.ts';
import type { CatalogueRow, PresetName } from './catalogue.ts';
import type { YagniRule } from './kit/create-rule.ts';
import { rules } from './rules/index.ts';

/** Severity of one rule inside a preset. */
export type RuleLevel = 'error' | 'warn' | 'off';

/** Rule settings of a preset keyed by the full rule id (`@better-effect/<name>`). */
export type PresetRules = Readonly<Record<string, RuleLevel>>;

/** One entry of a flat config or an oxlint file: a level alone, or a level with the options of the rule. */
export type RuleEntry = RuleLevel | readonly [RuleLevel, ...unknown[]];

/** The generated presets (the four plugin presets plus the repository-only `internal`), each a rule map. */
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
  /** Third-party rules the recommended set relies on (rows of kind borrowed). */
  readonly recommended: readonly BorrowedRule[];
  /** Third-party rules that need a type program (rows of kind borrowed). */
  readonly typed: readonly BorrowedRule[];
}

/** Presets that ship in the plugin `configs`; `internal` is exported separately as `repoConfigs`. */
export type PluginPresetName = Exclude<PresetName, 'internal'>;

/** One flat-config object that ESLint and rslint accept. */
export interface FlatConfigEntry {
  readonly name: string;
  /** File globs an entry is limited to; unset means every file. */
  readonly files?: readonly string[];
  readonly plugins: Readonly<Record<string, YagniPlugin>>;
  readonly rules: Readonly<Record<string, RuleEntry>>;
}

/** The plugin object: meta, rules, flat configs and borrowed lists. */
export interface YagniPlugin {
  readonly meta: { readonly name: string; readonly version: string };
  readonly rules: Readonly<Record<string, YagniRule>>;
  readonly configs: Readonly<Record<PluginPresetName, readonly FlatConfigEntry[]>>;
  readonly borrowed: Borrowed;
}

/** Prefix of our rule ids in configs. */
export const PLUGIN_PREFIX = '@better-effect';

const PLUGIN_VERSION = '0.1.0-alpha.0';
const PRESET_NAMES: readonly PresetName[] = [
  'recommended',
  'strict',
  'migrate-from-effect',
  'typed',
  'internal',
];

/** Rows kept out of every preset until PT-15 decides how return types are enforced. */
const EXCLUDED_ROWS: ReadonlySet<string> = new Set(['explicit-return-type']);

function isPresetName(value: string): value is PresetName {
  return PRESET_NAMES.some((name) => name === value);
}

function levelIn(preset: PresetName, row: CatalogueRow): RuleLevel {
  return preset === 'strict' || preset === 'migrate-from-effect' || preset === 'internal'
    ? 'error'
    : row.severity;
}

/**
 * Builds the presets from catalogue rows (built plugin rows only; borrowed rows are config-only and never get a
 * `@better-effect/` id). `internal` holds every `strict` row plus the rows that name `internal`. Throws naming a
 * row whose preset is unknown.
 */
export function buildPresets(catalogue: readonly CatalogueRow[]): Presets {
  const out: Record<PresetName, Record<string, RuleLevel>> = {
    recommended: {},
    strict: {},
    'migrate-from-effect': {},
    typed: {},
    internal: {},
  };
  for (const row of catalogue) {
    for (const name of row.presets) {
      if (!isPresetName(name)) {
        throw new Error(`catalogue row "${row.id}" names unknown preset "${String(name)}"`);
      }
      if (row.status !== 'built' || row.kind === 'borrowed' || EXCLUDED_ROWS.has(row.id)) continue;
      out[name][`${PLUGIN_PREFIX}/${row.id}`] = levelIn(name, row);
      if (name === 'strict') out.internal[`${PLUGIN_PREFIX}/${row.id}`] = levelIn('internal', row);
    }
  }
  return out;
}

/** The presets generated from the shipped catalogue. */
export const presets: Presets = buildPresets(CATALOGUE);

/**
 * The files of the second flat-config entry, which holds the borrowed TypeScript rules (DL-166). ESLint lints every
 * file that a `files` pattern matches, so only plain TypeScript sources are listed; a project with more kinds of file
 * extends this list.
 */
export const BORROWED_TYPESCRIPT_FILES: readonly string[] = ['**/*.ts'];

/** The namespaced borrowed rules that an owner decision puts into the user presets (Q83, DL-166). */
const USER_TYPESCRIPT_RULE_IDS: readonly string[] = ['@typescript-eslint/consistent-type-imports'];

/** The prefix of the typescript-eslint rule ids; a catalogue row carries the id without it. */
const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';

/** The name under which oxlint holds its built-in versions of the typescript-eslint rules. */
const OXLINT_TYPESCRIPT_SCOPE = 'typescript';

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
  recommended: [
    {
      id: 'no-empty',
      level: 'error',
      options: [{ allowEmptyCatch: false }],
      note: 'A catch block is never empty: handle the error (convert it with `recover`, keyed by error name), rethrow it, or say why in a comment.',
    },
    {
      id: 'no-eval',
      level: 'error',
      options: [],
      note: 'A string is never run as code: pass a function, and read data with `JSON.parse` or a schema.',
    },
    {
      id: 'no-new-func',
      level: 'error',
      options: [],
      note: 'A string is never turned into a function: write the function in the source and pass it, or pick one from a map.',
    },
    {
      id: '@typescript-eslint/no-namespace',
      level: 'warn',
      options: [],
      note: 'Only erasable syntax is allowed, so declare a module or a plain object instead of a namespace.',
    },
    {
      id: '@typescript-eslint/consistent-type-imports',
      level: 'error',
      options: [{ prefer: 'type-imports', fixStyle: 'separate-type-imports' }],
      note: 'A type is imported as a value; use a top-level "import type" statement so the import is erased.',
    },
  ],
  typed: [
    {
      id: '@typescript-eslint/no-floating-promises',
      level: 'error',
      options: [{ ignoreVoid: false, ignoreIIFE: false }],
      note: 'Await, return or hand every promise to a scope; "void p" and an unawaited IIFE do not count as handled.',
    },
    {
      id: '@typescript-eslint/no-misused-promises',
      level: 'error',
      options: [],
      note: 'Await a promise before using it where a plain value or a synchronous callback is expected.',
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
  return {
    ...rule,
    create: (context) => create(Object.create(context) as typeof context),
  };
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

/**
 * The given borrowed rules that a preset switches on, keyed by rule id with their options: those whose catalogue row
 * is a built borrowed row that lists the preset (`internal` follows `strict`).
 */
function switchedOn(
  name: PresetName,
  rules: readonly BorrowedRule[],
): Readonly<Record<string, RuleEntry>> {
  const listed = name === 'internal' ? 'strict' : name;
  const out: Record<string, RuleEntry> = {};
  for (const rule of rules) {
    const rowId = rule.id.replace(TYPESCRIPT_ESLINT_PREFIX, '');
    const row = CATALOGUE.find((candidate) => candidate.id === rowId);
    if (row?.kind !== 'borrowed' || row.status !== 'built' || !row.presets.includes(listed)) {
      continue;
    }
    out[rule.id] = rule.options.length === 0 ? rule.level : [rule.level, ...rule.options];
  }
  return out;
}

/**
 * Core rules of the borrowed lists that need no extra plugin (an id without a namespace, such as `no-empty`), for the
 * rows of a preset (DL-85). The plugin rows of `presets` do not hold them.
 */
function coreBorrowedRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  const core = [...borrowed.recommended, ...borrowed.typed].filter(
    (rule) => !rule.id.includes('/'),
  );
  return switchedOn(name, core);
}

/** The typescript-eslint rules of a preset that need no type program (DL-166). */
function typescriptBorrowedRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  const chosen = borrowed.recommended.filter((rule) => USER_TYPESCRIPT_RULE_IDS.includes(rule.id));
  return switchedOn(name, chosen);
}

/** The second entry of a preset: its borrowed TypeScript rules, for TypeScript files only; none when it has none. */
function typescriptEntries(name: PresetName): readonly FlatConfigEntry[] {
  const typescriptRules = typescriptBorrowedRules(name);
  if (Object.keys(typescriptRules).length === 0) return [];
  return [
    {
      name: `${PLUGIN_PREFIX}/${name}/typescript`,
      files: BORROWED_TYPESCRIPT_FILES,
      plugins: { [PLUGIN_PREFIX]: plugin },
      rules: typescriptRules,
    },
  ];
}

function flatConfigs(name: PresetName): readonly FlatConfigEntry[] {
  return [
    {
      name: `${PLUGIN_PREFIX}/${name}`,
      plugins: { [PLUGIN_PREFIX]: plugin },
      rules: { ...presets[name], ...coreBorrowedRules(name) },
    },
    ...typescriptEntries(name),
  ];
}

/** Flat-config arrays per preset, usable in ESLint and rslint. */
export const configs: Readonly<Record<PluginPresetName, readonly FlatConfigEntry[]>> = {
  recommended: flatConfigs('recommended'),
  strict: flatConfigs('strict'),
  'migrate-from-effect': flatConfigs('migrate-from-effect'),
  typed: flatConfigs('typed'),
};

/** Repository-only flat configs (plan BP 18): not part of `plugin.configs`. */
export const repoConfigs: { readonly internal: readonly FlatConfigEntry[] } = {
  internal: flatConfigs('internal'),
};

/** Rule levels of a preset without the rows that need a type program (oxlint jsPlugins have none). */
function oxlintRules(name: PresetName): PresetRules {
  const typed = new Set(
    CATALOGUE.filter((row) => row.needs === 'types').map((row) => `${PLUGIN_PREFIX}/${row.id}`),
  );
  return Object.fromEntries(Object.entries(presets[name]).filter(([id]) => !typed.has(id)));
}

/** The borrowed TypeScript rules of a preset under the ids of oxlint's built-in versions. */
function oxlintTypescriptRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  return Object.fromEntries(
    Object.entries(typescriptBorrowedRules(name)).map(([id, entry]) => [
      id.replace(TYPESCRIPT_ESLINT_PREFIX, `${OXLINT_TYPESCRIPT_SCOPE}/`),
      entry,
    ]),
  );
}

/** Renders the oxlint JSON preset text of a preset: our plugin as a jsPlugin plus the rule levels (no `needs: types` rows). */
export function renderOxlintPreset(name: PresetName): string {
  const json = {
    jsPlugins: [{ name: PLUGIN_PREFIX, specifier: '@better-effect/lint' }],
    rules: { ...oxlintRules(name), ...coreBorrowedRules(name), ...oxlintTypescriptRules(name) },
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** Names of the presets that ship as oxlint JSON files. */
export const OXLINT_PRESET_FILES: readonly PresetName[] = ['recommended', 'migrate-from-effect'];

/** Ids of the built rows of a preset (catalogue order), for diagnostics. */
export function presetRowIds(name: PresetName): readonly string[] {
  return presetMembers(name);
}
