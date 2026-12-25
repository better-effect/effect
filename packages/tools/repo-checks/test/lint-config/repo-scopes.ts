import path from 'node:path';
import { CATALOGUE } from '../../../../lint/src/catalogue.ts';
import type { HostBlock, InternalGate, LintHost, RuleRow } from '@better-effect/lint/internal';
import { BORROWED_ROWS } from '../../../../../tools/config/lint/borrowed.ts';
import {
  gateBlocks,
  renderOxlintrc,
  repoConfigs,
  rootBlocks,
  SCOPES,
  settingsOf,
} from '../support/repo-lint.ts';
import type { RepoScopes } from '../../../../../tools/config/lint/scope-names.ts';

export { renderOxlintrc, repoConfigs };

export const REPO_ROOT: string = path.resolve(import.meta.dirname, '../../../../..');

export const REPO_SCOPES: RepoScopes = SCOPES;

export const REPO_ROWS: readonly RuleRow[] = Object.freeze([
  ...BORROWED_ROWS,
  ...CATALOGUE.map((row) => ({ id: row.id, host: row.host, internal: settingsOf(row) })),
]);

export function repoRowOf(id: string): RuleRow | undefined {
  return REPO_ROWS.find((row) => row.id === id);
}

export function repoRootBlocks(host: LintHost): readonly HostBlock[] {
  return rootBlocks(host);
}

export function repoGateBlocks(
  host: LintHost,
  gate: InternalGate,
  extraRows: readonly RuleRow[],
): readonly HostBlock[] {
  return gateBlocks(host, gate, extraRows);
}
