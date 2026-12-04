import type { ESLint, Linter } from 'eslint';

export const OURS = '@better-effect';
export const LOCAL = 'local';
export const SOURCE_FILES: readonly string[] = Object.freeze(['packages/*/src/**/*.ts']);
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
export const BORDER_OPTIONS: Readonly<Record<string, Readonly<Record<string, unknown>>>> =
  Object.freeze({
    'airlock-at-edges': Object.freeze({ allowDirs: BORDER_ALLOW_DIRS }),
    'unwrap-at-edges': Object.freeze({ allowDirs: BORDER_ALLOW_DIRS, anywhere: true }),
  });

export interface BorrowedEntry {
  readonly id: string;
  readonly options: readonly unknown[];
}

export interface RuleSources {
  readonly ours: ESLint.Plugin;
  readonly local: ESLint.Plugin;
  readonly borrowed: readonly BorrowedEntry[];
}

type PluginRule = NonNullable<ESLint.Plugin['rules']>[string];

function declaredOptions(rule: PluginRule): readonly string[] {
  const schema = rule.meta?.schema;
  const first = Array.isArray(schema) ? schema[0] : undefined;
  return Object.keys(first?.properties ?? {});
}

function ourEntry(name: string, rule: PluginRule): Linter.RuleEntry {
  const declared = declaredOptions(rule);
  const passed = Object.entries(BORDER_OPTIONS[name] ?? {}).filter(([key]) =>
    declared.includes(key),
  );
  return passed.length === 0 ? 'error' : ['error', Object.fromEntries(passed)];
}

function everyRule(
  prefix: string,
  plugin: ESLint.Plugin,
): readonly (readonly [string, Linter.RuleEntry])[] {
  return Object.entries(plugin.rules ?? {}).map(([name, rule]) => [
    `${prefix}/${name}`,
    ourEntry(name, rule),
  ]);
}

function atLevel(ids: readonly string[], level: 'error' | 'off'): Linter.RulesRecord {
  return Object.fromEntries(ids.map((id) => [id, level]));
}

export function fullSet(sources: RuleSources): readonly Linter.Config[] {
  const every = [...everyRule(OURS, sources.ours), ...everyRule(LOCAL, sources.local)];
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
    { files: [...KERNEL_FILES], rules: atLevel(known([STATE_RULE]), 'off') },
    ...(kernel.length === 0 ? [] : [{ files: [...KERNEL_FILES], rules: atLevel(kernel, 'off') }]),
  ];
}
