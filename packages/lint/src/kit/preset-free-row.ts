import type { CatalogueRow, LintHost, PresetName } from '../catalogue/row-types.ts';

type PresetFreeRowFields = Pick<
  CatalogueRow,
  'kind' | 'needs' | 'fix' | 'engine' | 'presets' | 'host' | 'status'
>;

const NO_PRESETS: readonly PresetName[] = Object.freeze<PresetName[]>([]);

const OXLINT_ONLY: readonly LintHost[] = Object.freeze<LintHost[]>(['oxlint']);

export const PRESET_FREE_ROW: PresetFreeRowFields = Object.freeze({
  kind: 'enforce',
  needs: 'syntax',
  fix: 'none',
  engine: 'l1',
  presets: NO_PRESETS,
  host: OXLINT_ONLY,
  status: 'built',
});
