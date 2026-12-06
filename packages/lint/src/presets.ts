import { eslintCompatPlugin } from '@oxlint/plugins';
import { refuseUnknownPreset } from './airlocks/preset.ts';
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
        refuseUnknownPreset(row.id, String(name));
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

function borrowedLists(): Borrowed {
  return {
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
        id: 'no-unsafe-finally',
        level: 'error',
        options: [],
        note: 'A return or throw in finally replaces the outcome of the try, so a failure or an abort is lost: keep finally for cleanup and return after it.',
      },
      {
        id: 'no-async-promise-executor',
        level: 'error',
        options: [],
        note: 'An async executor turns a throw into a rejection nobody handles and leaves the promise pending: write a plain executor that calls reject, or an async function instead of new Promise.',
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
}

export const borrowed: Borrowed = Object.freeze(borrowedLists());

const base = Object.freeze(eslintCompatPlugin({ meta: { name: PLUGIN_PREFIX }, rules }));

function hostSafe(rule: YagniRule): YagniRule {
  const { create } = rule;
  if (create === undefined) return rule;
  return {
    ...rule,
    create: (context) => {
      const inherited: typeof context = { ...context };
      Reflect.setPrototypeOf(inherited, context);
      return create(inherited);
    },
  };
}

const hostRules: Readonly<Record<string, YagniRule>> = Object.freeze(
  Object.fromEntries(Object.entries(base.rules).map(([name, rule]) => [name, hostSafe(rule)])),
);

function pluginObject(): YagniPlugin {
  return {
    meta: { name: PLUGIN_PREFIX, version: PLUGIN_VERSION },
    rules: hostRules,
    get configs() {
      return configs;
    },
    borrowed,
  };
}

export const plugin: YagniPlugin = Object.freeze(pluginObject());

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

function configsOf(): Readonly<Record<PluginPresetName, readonly FlatConfigEntry[]>> {
  return {
    recommended: flatConfigs('recommended'),
    strict: flatConfigs('strict'),
    'migrate-from-effect': flatConfigs('migrate-from-effect'),
    typed: flatConfigs('typed'),
  };
}

export const configs: Readonly<Record<PluginPresetName, readonly FlatConfigEntry[]>> =
  Object.freeze(configsOf());

function repoConfigsOf(): { readonly internal: readonly FlatConfigEntry[] } {
  return { internal: flatConfigs('internal') };
}

export const repoConfigs: { readonly internal: readonly FlatConfigEntry[] } =
  Object.freeze(repoConfigsOf());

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
