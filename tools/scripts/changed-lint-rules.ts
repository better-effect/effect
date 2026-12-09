import { fail } from 'node:assert/strict';
import path from 'node:path';
import { cwd } from 'node:process';
import { pathToFileURL } from 'node:url';
import type { ESLint, Linter } from 'eslint';
import type { PublicExports } from './changed-lint-public.ts';

export const OURS = '@better-effect';
export const LOCAL = 'local';
export const PUBLIC_EXPORTS_OPTION = 'publicExports';
export const GATE_BLOCKS_ENTRY = path.resolve(
  import.meta.dirname,
  '../../packages/lint/src/repo/repo-configs.ts',
);
const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../..');

export const TYPE_ASSERTION_RULE = '@typescript-eslint/consistent-type-assertions';
export const TYPE_ASSERTION_HINT =
  'Check the shape at run time with a type guard, or write satisfies or a type annotation; as const stays allowed.';
export const TYPE_ASSERTION_OPTIONS: Readonly<Record<string, string>> = Object.freeze({
  assertionStyle: 'never',
});
export const DOT_NOTATION_RULE = '@typescript-eslint/dot-notation';
export interface OneWayTypeRule {
  readonly id: string;
  readonly options: readonly unknown[];
}
export const ONE_WAY_TYPE_RULES: readonly OneWayTypeRule[] = Object.freeze([
  Object.freeze({
    id: '@typescript-eslint/array-type',
    options: Object.freeze([Object.freeze({ default: 'array' })]),
  }),
  Object.freeze({
    id: '@typescript-eslint/consistent-type-definitions',
    options: Object.freeze(['interface']),
  }),
  Object.freeze({
    id: '@typescript-eslint/consistent-indexed-object-style',
    options: Object.freeze(['record']),
  }),
  Object.freeze({
    id: '@typescript-eslint/no-inferrable-types',
    options: Object.freeze([Object.freeze({ ignoreParameters: true })]),
  }),
  Object.freeze({
    id: '@typescript-eslint/explicit-member-accessibility',
    options: Object.freeze([Object.freeze({ accessibility: 'no-public' })]),
  }),
  Object.freeze({
    id: '@typescript-eslint/class-literal-property-style',
    options: Object.freeze(['fields']),
  }),
]);
const oneWayTypeRow = (rule: OneWayTypeRule): RepoRow =>
  Object.freeze<RepoRow>({
    id: rule.id,
    host: Object.freeze(['eslint']),
    internal: Object.freeze<RepoSetting[]>([
      Object.freeze<RepoSetting>({ gate: 'changed', level: 'error', options: rule.options }),
    ]),
  });
export const REPO_ROWS: readonly RepoRow[] = Object.freeze<RepoRow[]>([
  Object.freeze<RepoRow>({
    id: TYPE_ASSERTION_RULE,
    host: Object.freeze(['eslint']),
    internal: Object.freeze<RepoSetting[]>([
      Object.freeze<RepoSetting>({
        gate: 'changed',
        level: 'error',
        options: Object.freeze([TYPE_ASSERTION_OPTIONS]),
      }),
    ]),
  }),
  Object.freeze<RepoRow>({
    id: DOT_NOTATION_RULE,
    host: Object.freeze(['eslint']),
    internal: Object.freeze<RepoSetting[]>([
      Object.freeze<RepoSetting>({ gate: 'changed', level: 'error' }),
    ]),
  }),
  ...ONE_WAY_TYPE_RULES.map(oneWayTypeRow),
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

type PluginRule = NonNullable<ESLint.Plugin['rules']>[string];

function declaredOptions(rule: PluginRule): readonly string[] {
  const schema = rule.meta?.schema;
  const first = Array.isArray(schema) ? schema[0] : undefined;
  return Object.keys(first?.properties ?? {});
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

export function repoRows(): readonly RepoRow[] {
  const root = path.resolve(cwd());
  if (root === REPOSITORY_ROOT || root.startsWith(`${REPOSITORY_ROOT}${path.sep}`)) {
    return REPO_ROWS;
  }
  return REPO_ROWS.filter((row) => !ONE_WAY_TYPE_RULES.some((rule) => rule.id === row.id));
}

function declaring(prefix: string, plugin: ESLint.Plugin): readonly string[] {
  return Object.entries(plugin.rules ?? {})
    .filter(([, rule]) => declaredOptions(rule).includes(PUBLIC_EXPORTS_OPTION))
    .map(([name]) => `${prefix}/${name}`);
}

function isOnLevel(value: unknown): value is Linter.RuleSeverity {
  return value === 'error' || value === 'warn' || value === 2 || value === 1;
}

function withPublicExports(
  entry: Linter.RuleEntry,
  publicExports: PublicExports,
): Linter.RuleEntry {
  const parts: readonly unknown[] = [entry].flat();
  const [level, first, ...rest] = parts;
  if (!isOnLevel(level)) return entry;
  const given = { [PUBLIC_EXPORTS_OPTION]: publicExports };
  return [level, typeof first === 'object' ? { ...first, ...given } : given, ...rest];
}

export function changedSet({
  ours,
  local,
  blocks,
  publicExports,
}: ChangedSources): readonly Linter.Config[] {
  const given =
    publicExports !== undefined && Object.keys(publicExports).length > 0
      ? publicExports
      : undefined;
  const takers = new Set([...declaring(OURS, ours), ...declaring(LOCAL, local)]);
  const entryOf = (id: string, entry: Linter.RuleEntry): Linter.RuleEntry =>
    given !== undefined && takers.has(id) ? withPublicExports(entry, given) : entry;
  return [
    { plugins: { [OURS]: ours, [LOCAL]: local }, linterOptions: { noInlineConfig: false } },
    ...blocks.map(({ files, rules }) => ({
      ...(files === undefined ? {} : { files: [...files] }),
      rules: Object.fromEntries(
        Object.entries(rules).map(([id, entry]) => [id, entryOf(id, entry)]),
      ),
    })),
  ];
}

type GateBlocks = (
  host: 'eslint',
  gate: 'changed',
  extraRows: readonly RepoRow[],
) => readonly ChangedBlock[];

function isGateBlocks(value: unknown): value is GateBlocks {
  return typeof value === 'function';
}

export async function changedBlocks(
  extraRows: readonly RepoRow[],
): Promise<readonly ChangedBlock[]> {
  const loaded: unknown = await import(pathToFileURL(GATE_BLOCKS_ENTRY).href);
  const gateBlocks: unknown = Reflect.get(Object(loaded), 'gateBlocks');
  if (!isGateBlocks(gateBlocks)) fail(`${GATE_BLOCKS_ENTRY} exports no gateBlocks function`);
  return gateBlocks('eslint', 'changed', extraRows);
}
