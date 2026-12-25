import type { CatalogueRow } from '@better-effect/lint';
import type { InternalSetting } from '@better-effect/lint/internal';

export interface SettledRow extends CatalogueRow {
  readonly internal: readonly InternalSetting[];
}

const BUILT = 'built';
const BORROWED = 'borrowed';

function isAudited(row: SettledRow): boolean {
  return row.status === BUILT && row.kind !== BORROWED && row.host.length > 0;
}

function isOnAtRoot(row: SettledRow): boolean {
  return row.internal.some((setting) => setting.gate === 'root' && setting.level !== 'off');
}

export function uncovered(rows: readonly SettledRow[]): readonly string[] {
  return rows
    .filter(isAudited)
    .filter((row) => !isOnAtRoot(row))
    .map((row) => row.id)
    .toSorted();
}
