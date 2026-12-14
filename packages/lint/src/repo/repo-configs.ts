import { CATALOGUE } from '../catalogue.ts';
import type { InternalGate, LintHost } from '../catalogue/row-types.ts';
import { BORROWED_ROWS } from '../catalogue/borrowed.ts';
import { deepFreeze } from '../catalogue/internal-settings.ts';
import { PLUGIN_PREFIX, plugin } from '../presets.ts';
import type { FlatConfigEntry } from '../presets.ts';
import { TYPESCRIPT_ESLINT_PREFIX } from './host-ids.ts';
import { buildHostBlocks } from './rule-blocks.ts';
import type { HostBlock, RuleRow } from './rule-blocks.ts';

export interface RepoConfigs {
  readonly eslint: readonly FlatConfigEntry[];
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

export function gateBlocks(
  host: LintHost,
  gate: InternalGate,
  extraRows: readonly RuleRow[],
): readonly HostBlock[] {
  const ours = CATALOGUE.filter((row) => row.kind !== 'borrowed');
  const catalogued: readonly RuleRow[] = CATALOGUE.filter((row) => row.kind === 'borrowed').map(
    (row) => ({ id: fullIdOf(row.id), host: row.host, internal: row.internal }),
  );
  return buildHostBlocks(host, ours, [...catalogued, ...BORROWED_ROWS, ...extraRows], gate);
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

export function rootBlocks(host: LintHost): readonly HostBlock[] {
  return gateBlocks(host, 'root', []);
}

function entriesFor(host: LintHost): readonly FlatConfigEntry[] {
  return Object.freeze(
    rootBlocks(host).map((block, index) =>
      Object.freeze({
        name: `${PLUGIN_PREFIX}/repo/${host}/${String(index)}`,
        ...(block.files === undefined ? {} : { files: deepFreeze(block.files) }),
        plugins: PLUGINS,
        rules: deepFreeze(block.rules),
      }),
    ),
  );
}

export const repoConfigs: RepoConfigs = Object.freeze({
  eslint: Object.freeze(entriesFor('eslint')),
});
