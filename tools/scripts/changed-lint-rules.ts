import { fail } from 'node:assert/strict';
import path from 'node:path';
import type { ESLint, Linter } from 'eslint';
import { changedHints as lintHints, repoLint } from '@better-effect/tools-lint-config';
import { LINT_CONFIG } from '../config/lint/index.ts';
import type { PublicExports } from './changed-lint-public.ts';

export const OURS = '@better-effect';
export const LOCAL = 'local';
export const PUBLIC_EXPORTS_OPTION = 'publicExports';
export const PAGE_PATHS_OPTION = 'pagePaths';
export const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

export async function changedHints(): Promise<Readonly<Record<string, string>>> {
  return Promise.resolve(lintHints());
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
  readonly pagePaths?: readonly string[];
}

function declaring(prefix: string, plugin: ESLint.Plugin, option: string): readonly string[] {
  return Object.entries(plugin.rules ?? {})
    .filter(([, rule]) => declaredOptions(rule).includes(option))
    .map(([name]) => `${prefix}/${name}`);
}

function isOnLevel(value: unknown): value is Linter.RuleSeverity {
  return value === 'error' || value === 'warn' || value === 2 || value === 1;
}

function withOptions(
  entry: Linter.RuleEntry,
  options: Readonly<Record<string, unknown>>,
): Linter.RuleEntry {
  if (Object.keys(options).length === 0) return entry;
  const parts: readonly unknown[] = [entry].flat();
  const [level, first, ...rest] = parts;
  if (!isOnLevel(level)) return entry;
  return [level, typeof first === 'object' ? { ...first, ...options } : options, ...rest];
}

export function changedSet({
  ours,
  local,
  blocks,
  publicExports,
  pagePaths,
}: ChangedSources): readonly Linter.Config[] {
  const givenPublicExports =
    publicExports !== undefined && Object.keys(publicExports).length > 0
      ? publicExports
      : undefined;
  const givenPagePaths = pagePaths !== undefined && pagePaths.length > 0 ? pagePaths : undefined;
  const declaringOf = (option: string): ReadonlySet<string> =>
    new Set([...declaring(OURS, ours, option), ...declaring(LOCAL, local, option)]);
  const publicExportsTakers = declaringOf(PUBLIC_EXPORTS_OPTION);
  const pagePathsTakers = declaringOf(PAGE_PATHS_OPTION);
  const entryOf = (id: string, entry: Linter.RuleEntry): Linter.RuleEntry =>
    withOptions(
      entry,
      {
        ...(givenPublicExports !== undefined && publicExportsTakers.has(id)
          ? { [PUBLIC_EXPORTS_OPTION]: givenPublicExports }
          : {}),
        ...(givenPagePaths !== undefined && pagePathsTakers.has(id)
          ? { [PAGE_PATHS_OPTION]: givenPagePaths }
          : {}),
      },
    );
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
  const gateBlocks: unknown = repoLint(REPO_ROOT, LINT_CONFIG).gateBlocks;
  if (!isGateBlocks(gateBlocks)) fail('the repository lint config gives no gateBlocks function');
  return Promise.resolve(gateBlocks('eslint', 'changed', extraRows));
}
