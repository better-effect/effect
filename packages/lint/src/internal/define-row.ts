import type { CatalogueRow } from '../catalogue/row-types.ts';

export function defineRow<const Row extends CatalogueRow>(row: Row): Row {
  return row;
}
