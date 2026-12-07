import type { ESLint, Linter } from 'eslint';
import type { PublicExports } from './changed-lint-public.ts';

export const OURS = '@better-effect';
export const LOCAL = 'local';
export const SOURCE_FILES: readonly string[] = Object.freeze(['packages/*/src/**/*.ts']);
export const STRICT_BOOLEAN_RULE = '@typescript-eslint/strict-boolean-expressions';
export const STRICT_BOOLEAN_FILES: readonly string[] = Object.freeze([
  ...SOURCE_FILES,
  'tools/scripts/**/*.ts',
]);
export const STRICT_BOOLEAN_IGNORES: readonly string[] = Object.freeze(['tools/scripts/test/**']);
export const STRICT_BOOLEAN_OPTIONS: Readonly<Record<string, boolean>> = Object.freeze({
  allowString: false,
  allowNumber: false,
  allowNullableObject: true,
  allowNullableBoolean: false,
  allowNullableString: false,
  allowNullableNumber: false,
  allowNullableEnum: false,
  allowAny: false,
});
export const TOOLING_PACKAGES: readonly string[] = Object.freeze([
  'packages/cli/**',
  'packages/lint/**',
]);
export const KERNEL_FILES: readonly string[] = Object.freeze(['packages/kernel/**']);
export const KERNEL_DIR = 'packages/kernel';
export const TOOLS_AIRLOCK_DIR = 'tools/scripts/airlocks';
export const BORDER_ALLOW_DIRS: readonly string[] = Object.freeze([KERNEL_DIR, TOOLS_AIRLOCK_DIR]);
export const SOURCE_RULES: readonly string[] = Object.freeze([
  'no-top-level-await',
  'no-weakmap-side-table',
]);
export const RUNTIME_RULES: readonly string[] = Object.freeze([
  'core-mcwa-only',
  'no-runtime-sniffing',
]);
export const STATE_RULE = 'local/no-module-state';
export const KERNEL_RULE = 'kernel-boundary';
export const PUBLIC_EXPORTS_OPTION = 'publicExports';
export const BORDER_OPTIONS: Readonly<Record<string, Readonly<Record<string, unknown>>>> =
  Object.freeze({
    'airlock-at-edges': Object.freeze({ allowDirs: BORDER_ALLOW_DIRS }),
    'unwrap-at-edges': Object.freeze({ allowDirs: BORDER_ALLOW_DIRS, anywhere: true }),
  });

export const TYPE_ASSERTION_RULE = '@typescript-eslint/consistent-type-assertions';
export const TYPE_ASSERTION_HINT =
  'Check the shape at run time with a type guard, or write satisfies or a type annotation; as const stays allowed.';
export const TYPE_ASSERTION_OPTIONS: Readonly<Record<string, string>> = Object.freeze({
  assertionStyle: 'never',
});
export const DOT_NOTATION_RULE = '@typescript-eslint/dot-notation';
export const REPO_BORROWED: readonly BorrowedEntry[] = Object.freeze([
  Object.freeze({ id: TYPE_ASSERTION_RULE, options: Object.freeze([TYPE_ASSERTION_OPTIONS]) }),
  Object.freeze({ id: DOT_NOTATION_RULE, options: Object.freeze([]) }),
]);
export const RULE_HINTS: Readonly<Record<string, string>> = Object.freeze({
  [TYPE_ASSERTION_RULE]: TYPE_ASSERTION_HINT,
});

export const PROMISE_ASYNC_RULE = '@typescript-eslint/promise-function-async';
export const SYNC_CONTRACT_FILES: readonly string[] = Object.freeze([
  'packages/kernel/src/fake-clock.ts',
  'packages/kernel/src/internal/invoke.ts',
  'packages/kernel/test/fake-clock.spec.ts',
  'packages/test/test/fake-clock.spec.ts',
  'packages/core/test/transform.spec.ts',
  'packages/test/test/support/async.ts',
]);

export function promiseAsyncSet(): readonly Linter.Config[] {
  return [
    { rules: { [PROMISE_ASYNC_RULE]: 'error' } },
    { files: [...SYNC_CONTRACT_FILES], rules: { [PROMISE_ASYNC_RULE]: 'off' } },
  ];
}

export interface BorrowedEntry {
  readonly id: string;
  readonly options: readonly unknown[];
}

export interface RuleSources {
  readonly ours: ESLint.Plugin;
  readonly local: ESLint.Plugin;
  readonly borrowed: readonly BorrowedEntry[];
  readonly publicExports?: PublicExports;
}

type PluginRule = NonNullable<ESLint.Plugin['rules']>[string];

function declaredOptions(rule: PluginRule): readonly string[] {
  const schema = rule.meta?.schema;
  const first = Array.isArray(schema) ? schema[0] : undefined;
  return Object.keys(first?.properties ?? {});
}

function ourEntry(
  name: string,
  rule: PluginRule,
  publicExports: PublicExports | undefined,
): Linter.RuleEntry {
  const declared = declaredOptions(rule);
  const given: readonly (readonly [string, unknown])[] =
    publicExports !== undefined && Object.keys(publicExports).length > 0
      ? [[PUBLIC_EXPORTS_OPTION, publicExports]]
      : [];
  const passed = [...Object.entries(BORDER_OPTIONS[name] ?? {}), ...given].filter(([key]) =>
    declared.includes(key),
  );
  return passed.length === 0 ? 'error' : ['error', Object.fromEntries(passed)];
}

function everyRule(
  prefix: string,
  plugin: ESLint.Plugin,
  publicExports: PublicExports | undefined,
): readonly (readonly [string, Linter.RuleEntry])[] {
  return Object.entries(plugin.rules ?? {}).map(([name, rule]) => [
    `${prefix}/${name}`,
    ourEntry(name, rule, publicExports),
  ]);
}

function atLevel(ids: readonly string[], level: 'error' | 'off'): Linter.RulesRecord {
  return Object.fromEntries(ids.map((id) => [id, level]));
}

export function fullSet(sources: RuleSources): readonly Linter.Config[] {
  const every = [
    ...everyRule(OURS, sources.ours, sources.publicExports),
    ...everyRule(LOCAL, sources.local, sources.publicExports),
  ];
  const present = new Set(every.map(([id]) => id));
  const known = (ids: readonly string[]): readonly string[] => ids.filter((id) => present.has(id));
  const ours = (names: readonly string[]): readonly string[] =>
    known(names.map((name) => `${OURS}/${name}`));
  const source = [...ours(SOURCE_RULES), ...known([STATE_RULE])];
  const runtime = ours(RUNTIME_RULES);
  const kernel = ours([KERNEL_RULE]);
  const borrowed: readonly (readonly [string, Linter.RuleEntry])[] = sources.borrowed.map(
    ({ id, options }) => [id, ['error', ...options]],
  );
  return [
    {
      plugins: { [OURS]: sources.ours, [LOCAL]: sources.local },
      rules: {
        ...Object.fromEntries([...every, ...borrowed]),
        ...atLevel([...source, ...runtime], 'off'),
      },
    },
    { files: [...SOURCE_FILES], rules: atLevel(source, 'error') },
    {
      files: [...SOURCE_FILES],
      ignores: [...TOOLING_PACKAGES],
      rules: atLevel(runtime, 'error'),
    },
    {
      files: [...STRICT_BOOLEAN_FILES],
      ignores: [...STRICT_BOOLEAN_IGNORES],
      rules: { [STRICT_BOOLEAN_RULE]: ['error', STRICT_BOOLEAN_OPTIONS] },
    },
    { files: [...KERNEL_FILES], rules: atLevel(known([STATE_RULE]), 'off') },
    ...(kernel.length === 0 ? [] : [{ files: [...KERNEL_FILES], rules: atLevel(kernel, 'off') }]),
  ];
}

export interface ChangedBlock {
  readonly files?: readonly string[];
  readonly rules: Readonly<Record<string, Linter.RuleEntry>>;
}

export interface RepoSetting {
  readonly gate: 'root' | 'changed';
  readonly level: 'error' | 'warn' | 'off';
  readonly options?: readonly unknown[];
  readonly files?: readonly string[];
}

export interface RepoRow {
  readonly id: string;
  readonly host: readonly string[];
  readonly internal: readonly RepoSetting[];
}

export interface ChangedSources {
  readonly ours: ESLint.Plugin;
  readonly local: ESLint.Plugin;
  readonly blocks: readonly ChangedBlock[];
  readonly publicExports?: PublicExports;
}

export function changedSet(sources: ChangedSources): readonly Linter.Config[] {
  // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub, GREEN replaces it
  throw notImplemented(sources);
}

export function repoRows(): readonly RepoRow[] {
  // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub, GREEN replaces it
  throw notImplemented();
}
