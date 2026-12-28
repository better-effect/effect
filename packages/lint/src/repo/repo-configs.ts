import { CATALOGUE } from '../catalogue.ts';
import type { CatalogueRow, LintHost } from '../catalogue/row-types.ts';
import { deepFreeze } from '../catalogue/freeze.ts';
import { PLUGIN_PREFIX, plugin } from '../presets.ts';
import type { FlatConfigEntry } from '../presets.ts';
import type { RepoLayout } from './scopes.ts';
import { TYPESCRIPT_ESLINT_PREFIX } from './host-ids.ts';
import { buildHostBlocks } from './rule-blocks.ts';
import type { HostBlock, InternalGate, InternalSetting, RuleRow } from './rule-blocks.ts';

export interface RepoConfigs {
  readonly eslint: readonly FlatConfigEntry[];
}

export interface RepoSettings extends RepoLayout {
  readonly settingsOf: (row: CatalogueRow) => readonly InternalSetting[];
  readonly borrowed: readonly RuleRow[];
}

const TYPESCRIPT_ESLINT_ROW_IDS: readonly string[] = Object.freeze([
  'consistent-type-imports',
  'no-namespace',
  'no-floating-promises',
  'no-misused-promises',
  'consistent-type-assertions',
  'naming-convention',
]);

const PLUGINS = Object.freeze({ [PLUGIN_PREFIX]: plugin });

function fullIdOf(id: string): string {
  return TYPESCRIPT_ESLINT_ROW_IDS.includes(id) ? `${TYPESCRIPT_ESLINT_PREFIX}${id}` : id;
}

function joined(row: CatalogueRow, repo: RepoSettings, id: string): RuleRow {
  return { id, host: row.host, internal: repo.settingsOf(row) };
}

export function gateBlocks(
  host: LintHost,
  gate: InternalGate,
  extraRows: readonly RuleRow[],
  repo: RepoSettings,
): readonly HostBlock[] {
  const ours = CATALOGUE.filter((row) => row.kind !== 'borrowed').map((row) =>
    joined(row, repo, row.id),
  );
  const catalogued = CATALOGUE.filter((row) => row.kind === 'borrowed').map((row) =>
    joined(row, repo, fullIdOf(row.id)),
  );
  return buildHostBlocks(host, ours, [...catalogued, ...repo.borrowed, ...extraRows], gate, repo);
}

export function changedHints(): Readonly<Record<string, string>> {
  const hints: Record<string, string> = {};
  for (const row of CATALOGUE) {
    const found = row.messages['found'];
    if (row.kind === 'borrowed' && row.presets.length === 0 && found !== undefined) {
      hints[fullIdOf(row.id)] = found.fix;
    }
  }
  return Object.freeze(hints);
}

export function rootBlocks(host: LintHost, repo: RepoSettings): readonly HostBlock[] {
  return gateBlocks(host, 'root', [], repo);
}

function entriesFor(host: LintHost, repo: RepoSettings): readonly FlatConfigEntry[] {
  return Object.freeze(
    rootBlocks(host, repo).map((block, index) =>
      Object.freeze({
        name: `${PLUGIN_PREFIX}/repo/${host}/${String(index)}`,
        ...(block.files === undefined ? {} : { files: deepFreeze(block.files) }),
        plugins: PLUGINS,
        rules: deepFreeze(block.rules),
      }),
    ),
  );
}

export function repoConfigsFor(repo: RepoSettings): RepoConfigs {
  return Object.freeze({ eslint: Object.freeze(entriesFor('eslint', repo)) });
}
