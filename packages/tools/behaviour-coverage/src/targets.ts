import path from 'node:path';
import { ok } from '@better-effect/kernel';
import { readText } from '@better-effect/tools-io';
import { exportedNames, isInReport } from './api-report.ts';
import { failed, fromIo } from './files.ts';
import type { Options, Paths, RowsByPackage, Step } from './files.ts';
import { TARGET_SEPARATOR } from './ledger.ts';
import type { PackageRow } from './ledger.ts';

const PACKAGE_SEPARATOR = '#';
const REPORT_FOLDER = 'etc';
const REPORT_SUFFIX = '.api.md';

export type Reports = ReadonlyMap<string, ReadonlySet<string>>;

interface ExportName {
  readonly written: string;
  readonly owner: string;
  readonly name: string;
}

function exportName(written: string, rowPackage: string): ExportName {
  const at = written.indexOf(PACKAGE_SEPARATOR);
  if (at === -1) return { written, owner: rowPackage, name: written };
  return { written, owner: written.slice(0, at), name: written.slice(at + 1) };
}

function targetNames(row: PackageRow, rowPackage: string): readonly ExportName[] {
  const written = row.target?.split(TARGET_SEPARATOR) ?? [];
  return written.map((part) => exportName(part, rowPackage));
}

function namedPackages(rowsByPackage: RowsByPackage): ReadonlySet<string> {
  const owners = [...rowsByPackage].flatMap(([rowPackage, rows]) =>
    rows.flatMap((row) => targetNames(row, rowPackage).map(({ owner }) => owner)),
  );
  return new Set(owners);
}

export function loadReports(
  rowsByPackage: RowsByPackage,
  options: Options,
  paths: Paths,
): Step<Reports> {
  const reports = new Map<string, ReadonlySet<string>>();
  for (const name of namedPackages(rowsByPackage)) {
    const file = path.join(options.packagesRoot, name, REPORT_FOLDER, `${name}${REPORT_SUFFIX}`);
    const text = fromIo(readText(paths.resolve(file)));
    if (text.kind !== 'ok') return failed(`cannot read the API report ${paths.display(file)}`);
    reports.set(name, exportedNames(text.value, file));
  }
  return ok(reports);
}

export function missingExports(
  row: PackageRow,
  rowPackage: string,
  reports: Reports,
): readonly string[] {
  return targetNames(row, rowPackage)
    .filter(({ owner, name }) => !isInReport(reports.get(owner) ?? new Set(), name))
    .map(({ written }) => written);
}
