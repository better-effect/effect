import type { CatalogueRow } from '../../src/catalogue/row-types.ts';

const BUILT = 'built';
const BORROWED = 'borrowed';
const ISSUE_REFERENCE = /#\d+/;

function isAudited(row: CatalogueRow): boolean {
  return row.status === BUILT && row.kind !== BORROWED && row.host.length > 0;
}

function isOnAtRoot(row: CatalogueRow): boolean {
  return row.internal.some((setting) => setting.gate === 'root' && setting.level !== 'off');
}

function isOffForWholeRepoWithIssue(row: CatalogueRow): boolean {
  return row.internal.some(
    (setting) =>
      setting.gate === 'root' &&
      setting.level === 'off' &&
      setting.files === undefined &&
      setting.reason !== undefined &&
      ISSUE_REFERENCE.test(setting.reason),
  );
}

export function uncovered(rows: readonly CatalogueRow[]): readonly string[] {
  return rows
    .filter(isAudited)
    .filter((row) => !isOnAtRoot(row) && !isOffForWholeRepoWithIssue(row))
    .map((row) => row.id)
    .toSorted();
}
