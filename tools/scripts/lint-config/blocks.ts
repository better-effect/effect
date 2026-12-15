import {
  changedHints,
  gateBlocks as scopedGateBlocks,
  repoConfigsFor,
  rootBlocks as scopedRootBlocks,
} from '@better-effect/lint/internal';
import type { HostBlock, RepoConfigs, RuleRow } from '@better-effect/lint/internal';
import { SCOPES } from './scopes.ts';

type LintHost = 'eslint' | 'oxlint';
type Gate = 'root' | 'changed';

export { changedHints };

export function gateBlocks(
  host: LintHost,
  gate: Gate,
  extraRows: readonly RuleRow[],
): readonly HostBlock[] {
  return scopedGateBlocks(host, gate, extraRows, SCOPES);
}

export function rootBlocks(host: LintHost): readonly HostBlock[] {
  return scopedRootBlocks(host, SCOPES);
}

export const repoConfigs: RepoConfigs = repoConfigsFor(SCOPES);
