import {
  changedHints,
  gateBlocks as repoGateBlocks,
  repoConfigsFor,
  rootBlocks as repoRootBlocks,
} from '@better-effect/lint/internal';
import type { HostBlock, RepoConfigs, RepoSettings, RuleRow } from '@better-effect/lint/internal';
import { BORROWED_ROWS } from './borrowed.ts';
import { checkedSettingIDs, settingsOf } from './rule-settings.ts';
import { SCOPE_ORDER } from './scope-names.ts';
import { SCOPES } from './scopes.ts';

type LintHost = 'eslint' | 'oxlint';
type Gate = 'root' | 'changed';

export { changedHints };

function repoSettings(): RepoSettings {
  checkedSettingIDs();
  return Object.freeze({
    scopes: SCOPES,
    order: SCOPE_ORDER,
    settingsOf,
    borrowed: BORROWED_ROWS,
  });
}

export const REPO_SETTINGS: RepoSettings = repoSettings();

export function gateBlocks(
  host: LintHost,
  gate: Gate,
  extraRows: readonly RuleRow[],
): readonly HostBlock[] {
  return repoGateBlocks(host, gate, extraRows, REPO_SETTINGS);
}

export function rootBlocks(host: LintHost): readonly HostBlock[] {
  return repoRootBlocks(host, REPO_SETTINGS);
}

export const repoConfigs: RepoConfigs = repoConfigsFor(REPO_SETTINGS);
