import type { CatalogueRow } from '../../../../packages/lint/src/catalogue.ts';
import type { InternalSetting } from '../../../../packages/lint/src/repo/rule-blocks.ts';

export interface SettledRow extends CatalogueRow {
  readonly internal: readonly InternalSetting[];
}

const BUILT = 'built';
const BORROWED = 'borrowed';
const ISSUE_REFERENCE = /#\d+/;

function isAudited(row: SettledRow): boolean {
  return row.status === BUILT && row.kind !== BORROWED && row.host.length > 0;
}

function isOnAtRoot(row: SettledRow): boolean {
  return row.internal.some((setting) => setting.gate === 'root' && setting.level !== 'off');
}

function isOffForWholeRepoWithIssue(row: SettledRow): boolean {
  return row.internal.some(
    (setting) =>
      setting.gate === 'root' &&
      setting.level === 'off' &&
      setting.files === undefined &&
      setting.reason !== undefined &&
      ISSUE_REFERENCE.test(setting.reason),
  );
}

export function uncovered(rows: readonly SettledRow[]): readonly string[] {
  return rows
    .filter(isAudited)
    .filter((row) => !isOnAtRoot(row) && !isOffForWholeRepoWithIssue(row))
    .map((row) => row.id)
    .toSorted();
}
