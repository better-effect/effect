import { fail } from 'node:assert/strict';
import { rowOf } from '@better-effect/lint';
import type { CatalogueRow } from '@better-effect/lint';
import {
  changedHints,
  gateBlocks as repoGateBlocks,
  repoConfigsFor,
  rootBlocks as repoRootBlocks,
} from '@better-effect/lint/internal';
import type {
  HostBlock,
  InternalSetting,
  RepoConfigs,
  RepoSettings,
  RuleRow,
  Scope,
  Scopes,
} from '@better-effect/lint/internal';
import { discoveredScopes } from './discover.ts';
import type { LintDiscovery } from './discover.ts';
import { renderOxlintrc } from './oxlintrc.ts';
import type { OxlintStatics } from './oxlintrc.ts';
import { defaultSettings } from './settings.ts';

type LintHost = 'eslint' | 'oxlint';
type Gate = 'root' | 'changed';
type SettingTable = Readonly<Record<string, readonly InternalSetting[]>>;

export { changedHints };

export interface LintConfig<N extends string = string> {
  readonly scopeNames: readonly N[];
  readonly staticScopes: Readonly<Partial<Record<N, readonly string[]>>>;
  readonly discovery: LintDiscovery;
  readonly order: readonly Scope[];
  readonly ruleSettings: SettingTable;
  readonly ruleOverrides: SettingTable;
  readonly borrowed: readonly RuleRow[];
  readonly oxlint: OxlintStatics;
  readonly topLevelScope: N;
}

export type NamedScopes<N extends string> = Readonly<Record<N, readonly string[]>>;

export interface RepoLint<N extends string = string> {
  readonly scopes: NamedScopes<N>;
  readonly settings: RepoSettings;
  readonly settingsOf: (row: CatalogueRow) => readonly InternalSetting[];
  readonly unknownSettingIDs: () => readonly string[];
  readonly gateBlocks: (
    host: LintHost,
    gate: Gate,
    extraRows: readonly RuleRow[],
  ) => readonly HostBlock[];
  readonly rootBlocks: (host: LintHost) => readonly HostBlock[];
  readonly repoConfigs: RepoConfigs;
  readonly renderOxlintrc: () => string;
}

function hasEvery<N extends string>(names: readonly N[], scopes: Scopes): scopes is NamedScopes<N> {
  return names.every((name) => Object.hasOwn(scopes, name));
}

function scopesOf<N extends string>(root: string, config: LintConfig<N>): NamedScopes<N> {
  const found = discoveredScopes(root, config.discovery);
  const given: Partial<Record<string, readonly string[]>> = config.staticScopes;
  const scopes: Scopes = Object.freeze(
    Object.fromEntries(config.scopeNames.map((name) => [name, found[name] ?? given[name] ?? []])),
  );
  if (!hasEvery(config.scopeNames, scopes)) fail('the repository scopes miss a scope name');
  return scopes;
}

export function repoLint<N extends string>(root: string, config: LintConfig<N>): RepoLint<N> {
  const { ruleSettings, ruleOverrides } = config;
  const unknownSettingIDs = (): readonly string[] =>
    [...Object.keys(ruleSettings), ...Object.keys(ruleOverrides)].filter(
      (id) => rowOf(id) === undefined,
    );
  const [unknown] = unknownSettingIDs();
  if (unknown !== undefined) {
    fail(`the repository settings name "${unknown}", which is no catalogue row`);
  }
  const settingsOf = (row: CatalogueRow): readonly InternalSetting[] =>
    ruleOverrides[row.id] ?? [...defaultSettings(row), ...(ruleSettings[row.id] ?? [])];
  const scopes = scopesOf(root, config);
  const settings: RepoSettings = Object.freeze({
    scopes,
    order: config.order,
    settingsOf,
    borrowed: config.borrowed,
  });
  const rootBlocks = (host: LintHost): readonly HostBlock[] => repoRootBlocks(host, settings);
  return Object.freeze({
    scopes,
    settings,
    settingsOf,
    unknownSettingIDs,
    gateBlocks: (host: LintHost, gate: Gate, extraRows: readonly RuleRow[]) =>
      repoGateBlocks(host, gate, extraRows, settings),
    rootBlocks,
    repoConfigs: repoConfigsFor(settings),
    renderOxlintrc: () =>
      renderOxlintrc(rootBlocks('oxlint'), config.oxlint, scopes[config.topLevelScope]),
  });
}
