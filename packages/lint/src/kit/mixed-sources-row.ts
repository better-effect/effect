import type { CatalogueRow, LintHost, PresetName } from '../catalogue/row-types.ts';

export type MixedSourcesRowFields = Pick<
  CatalogueRow,
  'kind' | 'severity' | 'needs' | 'fix' | 'engine' | 'presets' | 'host' | 'status'
>;

const PRESETS: readonly PresetName[] = Object.freeze<PresetName[]>([
  'recommended',
  'strict',
  'migrate-from-effect',
]);

const HOSTS: readonly LintHost[] = Object.freeze<LintHost[]>(['oxlint']);

export const MIXED_SOURCES_ROW: MixedSourcesRowFields = Object.freeze({
  kind: 'enforce',
  severity: 'error',
  needs: 'syntax',
  fix: 'none',
  engine: 'L1+L3',
  presets: PRESETS,
  host: HOSTS,
  status: 'built',
});
