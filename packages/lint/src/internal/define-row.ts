import { notImplemented } from '@better-effect/kernel';
import type { CatalogueRow } from '../catalogue.ts';

export const defineRow: <const Row extends CatalogueRow>(row: Row) => Row = notImplemented;
