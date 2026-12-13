import type { CatalogueRow } from '../catalogue.ts';

export function defineRow<const Row extends CatalogueRow>(row: Row): Row {
  return row;
}
