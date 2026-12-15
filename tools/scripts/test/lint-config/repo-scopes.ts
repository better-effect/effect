import path from 'node:path';
import type { Scopes } from '../../../../packages/lint/src/catalogue/scopes.ts';
import {
  gateBlocks,
  repoConfigsFor,
  rootBlocks,
} from '../../../../packages/lint/src/repo/repo-configs.ts';
import type { RepoConfigs } from '../../../../packages/lint/src/repo/repo-configs.ts';
import type {
  HostBlock,
  InternalGate,
  LintHost,
  RuleRow,
} from '../../../../packages/lint/src/repo/rule-blocks.ts';
import { renderOxlintrc } from '../../lint-config/oxlint-config.ts';
import { SCOPES } from '../../lint-config/scopes.ts';

export { renderOxlintrc };

export const REPO_ROOT: string = path.resolve(import.meta.dirname, '../../../..');

export const REPO_SCOPES: Scopes = SCOPES;

export function repoRootBlocks(host: LintHost): readonly HostBlock[] {
  return rootBlocks(host, REPO_SCOPES);
}

export function repoGateBlocks(
  host: LintHost,
  gate: InternalGate,
  extraRows: readonly RuleRow[],
): readonly HostBlock[] {
  return gateBlocks(host, gate, extraRows, REPO_SCOPES);
}

export const repoConfigs: RepoConfigs = repoConfigsFor(REPO_SCOPES);
