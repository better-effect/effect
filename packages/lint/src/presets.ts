import { eslintCompatPlugin } from '@oxlint/plugins';
import { CATALOGUE, presetMembers } from './catalogue.ts';
import type { CatalogueRow, PresetName } from './catalogue.ts';
import type { YagniRule } from './kit/create-rule.ts';
import { rules } from './rules/index.ts';

export type RuleLevel = 'error' | 'warn' | 'off';

export type PresetRules = Readonly<Record<string, RuleLevel>>;

export type RuleEntry = RuleLevel | readonly [RuleLevel, ...unknown[]];

export type Presets = Readonly<Record<PresetName, PresetRules>>;

export interface BorrowedRule {
  readonly id: string;
  readonly level: RuleLevel;
  readonly options: readonly unknown[];
  readonly note: string;
}

export interface Borrowed {
  readonly repo: readonly BorrowedRule[];
  readonly recommended: readonly BorrowedRule[];
  readonly typed: readonly BorrowedRule[];
}

export type PluginPresetName = Exclude<PresetName, 'internal'>;

export interface FlatConfigEntry {
  readonly name: string;
  readonly files?: readonly string[];
  readonly plugins: Readonly<Record<string, YagniPlugin>>;
  readonly rules: Readonly<Record<string, RuleEntry>>;
}

export interface YagniPlugin {
  readonly meta: { readonly name: string; readonly version: string };
  readonly rules: Readonly<Record<string, YagniRule>>;
  readonly configs: Readonly<Record<PluginPresetName, readonly FlatConfigEntry[]>>;
  readonly borrowed: Borrowed;
}

export const PLUGIN_PREFIX = '@better-effect';

const PLUGIN_VERSION = '0.1.0-alpha.0';
const PRESET_NAMES: readonly PresetName[] = Object.freeze([
  'recommended',
  'strict',
  'migrate-from-effect',
  'typed',
  'internal',
]);

const EXCLUDED_ROWS: ReadonlySet<string> = new Set(['explicit-return-type']);

function isPresetName(value: string): value is PresetName {
  return PRESET_NAMES.some((name) => name === value);
}

function levelIn(preset: PresetName, row: CatalogueRow): RuleLevel {
  return preset === 'strict' || preset === 'migrate-from-effect' || preset === 'internal'
    ? 'error'
    : row.severity;
}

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

export const presets: Presets = Object.freeze(buildPresets(CATALOGUE));

export const BORROWED_TYPESCRIPT_FILES: readonly string[] = Object.freeze(['**/*.ts']);

const USER_TYPESCRIPT_RULE_IDS: readonly string[] = Object.freeze([
  '@typescript-eslint/consistent-type-imports',
]);

const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';

const OXLINT_TYPESCRIPT_SCOPE = 'typescript';

export const borrowed: Borrowed = Object.freeze({
  repo: Object.freeze([
    Object.freeze({
      id: 'no-restricted-syntax',
      level: 'error',
      options: Object.freeze([
        Object.freeze({
          selector: 'ExportAllDeclaration',
          message: 'Use named re-exports instead of "export *".',
        }),
        Object.freeze({
          selector: 'ImportNamespaceSpecifier',
          message: 'Use named imports instead of "import * as".',
        }),
        Object.freeze({
          selector: 'TSEnumDeclaration',
          message: 'Use a literal union or a const object instead of an enum.',
        }),
        Object.freeze({
          selector: 'TSModuleDeclaration:not([declare=true])',
          message: 'Use ES modules instead of non-ambient namespaces.',
        }),
        Object.freeze({
          selector: 'TSParameterProperty',
          message: 'Declare the field and assign it in the constructor body.',
        }),
      ]),
      note: 'Hard repo rules: no wildcard exports or imports, enums, namespaces or parameter properties (erasable syntax only).',
    }),
    Object.freeze({
      id: '@typescript-eslint/consistent-type-imports',
      level: 'error',
      options: Object.freeze([
        Object.freeze({ prefer: 'type-imports', fixStyle: 'separate-type-imports' }),
      ]),
      note: 'Type-only names come from a top-level "import type" statement.',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-import-type-side-effects',
      level: 'error',
      options: Object.freeze([]),
      note: 'Keeps "import type" statements free of inline type specifiers so they stay erasable.',
    }),
    Object.freeze({
      id: 'no-restricted-imports',
      level: 'error',
      options: Object.freeze([
        Object.freeze({
          patterns: Object.freeze([
            Object.freeze({
              group: Object.freeze(['effect', 'effect/*', '@effect/*']),
              message: 'Library code must not import effect or @effect/*.',
            }),
          ]),
        }),
      ]),
      note: 'Library sources never depend on effect or @effect/* packages.',
    }),
  ]),
  recommended: Object.freeze([
    Object.freeze({
      id: 'no-empty',
      level: 'error',
      options: Object.freeze([Object.freeze({ allowEmptyCatch: false })]),
      note: 'A catch block is never empty: handle the error (convert it with `recover`, keyed by error name), rethrow it, or say why in a comment.',
    }),
    Object.freeze({
      id: 'no-eval',
      level: 'error',
      options: Object.freeze([]),
      note: 'A string is never run as code: pass a function, and read data with `JSON.parse` or a schema.',
    }),
    Object.freeze({
      id: 'no-new-func',
      level: 'error',
      options: Object.freeze([]),
      note: 'A string is never turned into a function: write the function in the source and pass it, or pick one from a map.',
    }),
    Object.freeze({
      id: 'no-promise-executor-return',
      level: 'error',
      options: Object.freeze([]),
      note: 'A value returned from the executor is lost: call resolve(value) in a block body and return nothing.',
    }),
    Object.freeze({
      id: 'preserve-caught-error',
      level: 'warn',
      options: Object.freeze([]),
      note: 'A throw in catch drops the caught error: pass it as { cause: error }. A NamedError carries its cause in its own way, so this rule only warns.',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-namespace',
      level: 'warn',
      options: Object.freeze([]),
      note: 'Only erasable syntax is allowed, so declare a module or a plain object instead of a namespace.',
    }),
    Object.freeze({
      id: '@typescript-eslint/consistent-type-imports',
      level: 'error',
      options: Object.freeze([
        Object.freeze({ prefer: 'type-imports', fixStyle: 'separate-type-imports' }),
      ]),
      note: 'A type is imported as a value; use a top-level "import type" statement so the import is erased.',
    }),
  ]),
  typed: Object.freeze([
    Object.freeze({
      id: '@typescript-eslint/no-floating-promises',
      level: 'error',
      options: Object.freeze([Object.freeze({ ignoreVoid: false, ignoreIIFE: false })]),
      note: 'Await, return or hand every promise to a scope; "void p" and an unawaited IIFE do not count as handled.',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-misused-promises',
      level: 'error',
      options: Object.freeze([]),
      note: 'Await a promise before using it where a plain value or a synchronous callback is expected.',
    }),
  ]),
});

const base = Object.freeze(
  eslintCompatPlugin(Object.freeze({ meta: Object.freeze({ name: PLUGIN_PREFIX }), rules })),
);

function hostSafe(rule: YagniRule): YagniRule {
  const { create } = rule;
  if (create === undefined) return rule;
  return {
    ...rule,
    create: (context) => create(Object.create(context) as typeof context),
  };
}

const hostRules: Readonly<Record<string, YagniRule>> = Object.freeze(
  Object.fromEntries(
    Object.entries(base.rules).map(([name, rule]) => Object.freeze([name, hostSafe(rule)])),
  ),
);

export const plugin: YagniPlugin = Object.freeze({
  meta: Object.freeze({ name: PLUGIN_PREFIX, version: PLUGIN_VERSION }),
  rules: hostRules,
  get configs() {
    return configs;
  },
  borrowed,
});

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

function coreBorrowedRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  const core = [...borrowed.recommended, ...borrowed.typed].filter(
    (rule) => !rule.id.includes('/'),
  );
  return switchedOn(name, core);
}

function typescriptBorrowedRules(name: PresetName): Readonly<Record<string, RuleEntry>> {
  const chosen = borrowed.recommended.filter((rule) => USER_TYPESCRIPT_RULE_IDS.includes(rule.id));
  return switchedOn(name, chosen);
}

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

export const configs: Readonly<Record<PluginPresetName, readonly FlatConfigEntry[]>> =
  Object.freeze({
    recommended: Object.freeze(flatConfigs('recommended')),
    strict: Object.freeze(flatConfigs('strict')),
    'migrate-from-effect': Object.freeze(flatConfigs('migrate-from-effect')),
    typed: Object.freeze(flatConfigs('typed')),
  });

export const repoConfigs: { readonly internal: readonly FlatConfigEntry[] } = Object.freeze({
  internal: Object.freeze(flatConfigs('internal')),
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

export function renderOxlintPreset(name: PresetName): string {
  const json = {
    jsPlugins: [{ name: PLUGIN_PREFIX, specifier: '@better-effect/lint' }],
    rules: { ...oxlintRules(name), ...coreBorrowedRules(name), ...oxlintTypescriptRules(name) },
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

export const OXLINT_PRESET_FILES: readonly PresetName[] = Object.freeze([
  'recommended',
  'migrate-from-effect',
]);

export function presetRowIds(name: PresetName): readonly string[] {
  return presetMembers(name);
}
