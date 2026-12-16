import path from 'node:path';
import { CATALOGUE } from '../../../../packages/lint/src/catalogue.ts';
import type {
  HostBlock,
  InternalGate,
  LintHost,
  RuleRow,
} from '../../../../packages/lint/src/repo/rule-blocks.ts';
import { BORROWED_ROWS } from '../../lint-config/borrowed.ts';
import { gateBlocks, repoConfigs, rootBlocks } from '../../lint-config/blocks.ts';
import { renderOxlintrc } from '../../lint-config/oxlint-config.ts';
import type { RepoScopes } from '../../lint-config/scope-names.ts';
import { settingsOf } from '../../lint-config/rule-settings.ts';
import { SCOPES } from '../../lint-config/scopes.ts';

export { renderOxlintrc, repoConfigs };

export const REPO_ROOT: string = path.resolve(import.meta.dirname, '../../../..');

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
