import { presets } from '../../src/presets.ts';
import type { PresetRules } from '../../src/presets.ts';
import type { CatalogueRow } from '../../src/catalogue/row-types.ts';

export const presetMap: Readonly<Record<string, PresetRules | undefined>> = presets;

export function presetOf(name: string): PresetRules {
  return presetMap[name] ?? {};
}

export const BASE_ROW: CatalogueRow = {
  id: 'no-pipe-chains',
  kind: 'enforce',
  goal: 'a synthetic row for preset generation cases',
  severity: 'warn',
  needs: 'syntax',
  fix: 'none',
  engine: 'L1',
  presets: ['recommended', 'strict'],
  messages: {},
  status: 'built',
  docRow: 'test',
  host: ['eslint', 'oxlint'],
};
