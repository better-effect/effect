import { eslintCompatPlugin } from '@oxlint/plugins';
import { CATALOGUE, presetMembers } from './catalogue.ts';
import type { CatalogueRow, PresetName } from './catalogue/row-types.ts';
import { STRICT_BOOLEAN_OPTIONS } from './catalogue/strict-boolean.ts';
import { NAMING_OPTIONS } from './catalogue/rows/naming.ts';
import type { YagniRule } from './kit/create-rule.ts';
import { hostSafe } from './kit/host-safe.ts';
import type { Severity } from './types.ts';
import { rules } from './rules/index.ts';

/**
 * The rules of one preset with their severity.
 * @see https://better-effect.dev/api/lint/PresetRules
 */
export type PresetRules = Readonly<Record<string, Severity>>;

export type RuleEntry = Severity | readonly [Severity, ...unknown[]];

export type Presets = Readonly<Record<PresetName, PresetRules>>;

/**
 * A rule of ESLint or typescript-eslint that a preset switches on.
 * @see https://better-effect.dev/api/lint/BorrowedRule
 */
export interface BorrowedRule {
  readonly id: string;
  readonly level: Severity;
  readonly options: readonly unknown[];
  readonly note: string;
}

export interface Borrowed {
  readonly recommended: readonly BorrowedRule[];
  readonly typed: readonly BorrowedRule[];
}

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

function levelIn(preset: PresetName, row: CatalogueRow): Severity {
  if (preset === 'adopt') return 'warn';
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
  const shipped = catalogue.filter((row) => row.status === 'built' && row.kind !== 'borrowed');
  for (const row of shipped) {
    for (const name of row.presets.filter(isPresetName)) {
      out[name][`${PLUGIN_PREFIX}/${row.id}`] = levelIn(name, row);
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
 * The rules of every preset, by preset name.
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

const SWITCH_EXHAUSTIVENESS_OPTIONS = Object.freeze({
  considerDefaultExhaustiveForUnions: false,
  requireDefaultForNonUnion: false,
});

const OXLINT_TYPESCRIPT_SCOPE = 'typescript';

/**
 * The rules that the presets borrow from ESLint and typescript-eslint.
 * @see https://better-effect.dev/api/lint/borrowed
 */
export const borrowed: Borrowed = Object.freeze({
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
      id: 'no-unsafe-finally',
      level: 'error',
      options: Object.freeze([]),
      note: 'A `return` or `throw` in `finally` replaces the outcome of the `try`: move it out and keep `finally` for cleanup.',
    }),
    Object.freeze({
      id: 'no-async-promise-executor',
      level: 'error',
      options: Object.freeze([]),
      note: 'A throw in an `async` promise executor is not a rejection and the promise stays pending: remove `async` from the executor.',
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
    Object.freeze({
      id: '@typescript-eslint/await-thenable',
      level: 'error',
      options: Object.freeze([]),
      note: 'An op is a function, so `await op` waits for nothing: inside an op write `await use(op)`, at the edge `await run(op, deps)`; await only promises.',
    }),
    Object.freeze({
      id: '@typescript-eslint/return-await',
      level: 'error',
      options: Object.freeze(['error-handling-correctness-only']),
      note: 'Inside `try`, `return await p` so the `catch` sees the rejection; everywhere else return the promise without `await`.',
    }),
    Object.freeze({
      id: '@typescript-eslint/only-throw-error',
      level: 'error',
      options: Object.freeze([]),
      note: '`recover` matches a thrown value by `name`, so a string or plain object cannot be handled: throw an `Error` for a defect, or return `fail(...)` of a named failure for an expected one.',
    }),
    Object.freeze({
      id: '@typescript-eslint/prefer-promise-reject-errors',
      level: 'error',
      options: Object.freeze([]),
      note: 'Reject with an `Error` so `recover` can match it by `name`.',
    }),
    Object.freeze({
      id: '@typescript-eslint/use-unknown-in-catch-callback-variable',
      level: 'error',
      options: Object.freeze([]),
      note: 'A `.catch` callback parameter is `any` by default: write `(error: unknown)` and narrow by `name` before use.',
    }),
    Object.freeze({
      id: '@typescript-eslint/switch-exhaustiveness-check',
      level: 'error',
      options: Object.freeze([SWITCH_EXHAUSTIVENESS_OPTIONS]),
      note: 'A `switch` over a union misses a case, so a new failure falls through, and a `default` does not hide it: add the case, or end with `default: return x satisfies never;`.',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-implied-eval',
      level: 'error',
      options: Object.freeze([]),
      note: 'A string handler given to `setTimeout`, `setInterval` or `new Function` is run as code: pass a function.',
    }),
    Object.freeze({
      id: '@typescript-eslint/naming-convention',
      level: 'error',
      options: NAMING_OPTIONS,
      note: 'A boolean property carries no `is` prefix (`closed`, not `isClosed`), and an initialism is written in capitals (`toJSON`, `userID`).',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-unsafe-type-assertion',
      level: 'error',
      options: Object.freeze([]),
      note: 'A narrowing `as` can drop failures from the error type: check the value with a type guard, or read it with `decode(schema)(input)`. Only the strictest tier reports it.',
    }),
    Object.freeze({
      id: '@typescript-eslint/strict-boolean-expressions',
      level: 'error',
      options: Object.freeze([STRICT_BOOLEAN_OPTIONS]),
      note: "A condition must be a boolean, so compare the value explicitly: write `if (items.length > 0)` in place of `if (items.length)` and `if (name !== '')` in place of `if (name)`. A nullable object may stand alone in a condition.",
    }),
  ]),
});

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
  rule: BorrowedRule,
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
    const level = borrowedLevel(name, rule, row, levelFromRow);
    out[rule.id] =
      rule.options.length === 0
        ? level
        : Object.freeze<[Severity, ...unknown[]]>([level, ...rule.options]);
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

function flatConfigs(name: PresetName): readonly FlatConfigEntry[] {
  const baseTier = BASE_TIER[name];
  return [
    ...(baseTier === undefined ? [] : flatConfigs(baseTier)),
    Object.freeze({
      name: `${PLUGIN_PREFIX}/${name}`,
      plugins: Object.freeze({ [PLUGIN_PREFIX]: plugin }),
      rules: Object.freeze({ ...presets[name], ...coreBorrowedRules(name) }),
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

/**
 * Writes the oxlint config file of a preset as JSON text.
 * @see https://better-effect.dev/api/lint/renderOxlintPreset
 */
export function renderOxlintPreset(name: PresetName): string {
  const json = {
    jsPlugins: [{ name: PLUGIN_PREFIX, specifier: '@better-effect/lint' }],
    rules: { ...oxlintRules(name), ...coreBorrowedRules(name), ...oxlintTypescriptRules(name) },
  };
  return `${JSON.stringify(json, null, 2)}\n`;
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
 * Lists the ids of the rules that belong to a preset.
 * @see https://better-effect.dev/api/lint/presetRowIds
 */
export function presetRowIds(name: PresetName): readonly string[] {
  return presetMembers(name);
}
