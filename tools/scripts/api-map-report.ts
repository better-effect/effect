/** What the report of one spec says: its rows, their counts and the names it takes from them. */
import { byName } from './api-map-model.ts';
import type {
  ExportInfo,
  PackageReport,
  Row,
  RowStatus,
  SpecEntry,
  Tracking,
  UpgradeRow,
} from './api-map-model.ts';

export function buildReport(
  spec: SpecEntry,
  specExports: readonly ExportInfo[],
  mainExports: readonly ExportInfo[] | undefined,
  tracking: Tracking,
  absent?: string,
): PackageReport {
  const tracked = tracking[spec.key] ?? {};
  const mainByName = new Map((mainExports ?? []).map((info) => [info.name, info]));
  const specNames = new Set(specExports.map((info) => info.name));
  const row = (name: string, status: RowStatus, specInfo?: ExportInfo, main?: ExportInfo): Row => ({
    name,
    status,
    ...(specInfo === undefined ? {} : { spec: specInfo }),
    ...(main === undefined ? {} : { main }),
    tracking: tracked[name] ?? {},
  });
  const rows = [
    ...specExports.map((info) => {
      const found = mainByName.get(info.name);
      return found === undefined
        ? row(info.name, 'missing', info)
        : row(info.name, 'built', info, found);
    }),
    // The spec of a part is not the whole entry: its other names are counted on the whole's page.
    ...(spec.partOf === undefined ? (mainExports ?? []) : [])
      .filter((info) => !specNames.has(info.name))
      .map((info) => row(info.name, 'extra', undefined, info)),
  ];
  const order: Readonly<Record<RowStatus, number>> = { missing: 0, extra: 1, built: 2 };
  rows.sort(
    (left, right) => order[left.status] - order[right.status] || byName(left.name, right.name),
  );
  const known = new Set(rows.map((listed) => listed.name));
  const unknownTracking = Object.keys(tracked)
    .filter((name) => !known.has(name))
    .sort(byName);
  return { entry: spec, ...(absent === undefined ? {} : { absent }), rows, unknownTracking };
}

/** How many of the rows have each status. */
export function countRows(rows: readonly Row[]): Readonly<Record<RowStatus, number>> {
  const result = { built: 0, missing: 0, extra: 0 };
  for (const row of rows) {
    result[row.status]++;
  }
  return result;
}

export function counts(report: PackageReport): Readonly<Record<RowStatus, number>> {
  return countRows(report.rows);
}

/** Names a mapping row says the upgrade introduces into a package, that no page of that package lists. */
export function unlistedIntroduces(
  reports: readonly PackageReport[],
  upgrade: readonly UpgradeRow[],
): readonly string[] {
  const listed = new Set(
    reports.flatMap((report) =>
      report.rows.map((row) => `${report.entry.pkg ?? ''}\u0000${row.name}`),
    ),
  );
  return [
    ...new Set(
      upgrade
        .filter((row) => row.target.startsWith('@'))
        .flatMap((row) => row.introduces.map((name) => ({ target: row.target, name })))
        .filter((introduced) => !listed.has(`${introduced.target}\u0000${introduced.name}`))
        .map((introduced) => `${introduced.target}: ${introduced.name}`),
    ),
  ].sort(byName);
}

/** Export names of each better-effect package: spec and main of every page of the package. */
export function exportListsOf(
  reports: readonly PackageReport[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const lists = new Map<string, Set<string>>();
  for (const report of reports) {
    const names = lists.get(report.entry.pkg ?? '') ?? new Set<string>();
    report.rows.forEach((row) => names.add(row.name));
    lists.set(report.entry.pkg ?? '', names);
  }
  return lists;
}
