export interface PagePaths {
  readonly bundles: string;
  readonly pages: string;
  readonly guide: string;
}

export interface MigrationPaths extends PagePaths {
  readonly mapping: string;
}
