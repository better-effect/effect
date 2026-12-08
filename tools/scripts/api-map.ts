import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { err, ok, op, run, unreachable } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import { ApiMapError } from './api-map-error.ts';
import { staleMessages } from './api-map-check.ts';
import { loadMigration, parseTracking } from './api-map-data.ts';
import { renderIndex, renderUpgrade } from './api-map-index.ts';
import { buildLinks } from './api-map-links.ts';
import { byName, NO_MIGRATION, OUT_DIR, SPECS_DIR } from './api-map-model.ts';
import type { ExportInfo, Migration, SpecEntry, Tracking } from './api-map-model.ts';
import { refsOf, renderPackage } from './api-map-page.ts';
import { buildReport, exportListsOf } from './api-map-report.ts';
import { checkPartNames, checkParts, discoverEntries, SPEC_MAP } from './api-map-specs.ts';
import { listExports, readPackages, resolveMainEntry } from './api-map-workspace.ts';

export {
  buildReport,
  discoverEntries,
  listExports,
  loadMigration,
  parseTracking,
  refsOf,
  renderPackage,
};
export { renderUpgrade, resolveMainEntry, SPEC_MAP };
export type { ExportInfo, SpecEntry } from './api-map-model.ts';

function checkKeys(entries: readonly SpecEntry[]): Result<void, ApiMapError> {
  const specsByKey = new Map<string, string[]>();
  for (const { key, spec } of entries) {
    specsByKey.set(key, [...(specsByKey.get(key) ?? []), spec]);
  }
  const [shared] = [...specsByKey]
    .filter(([, specs]) => specs.length > 1)
    .toSorted(([left], [right]) => byName(left, right));
  if (shared === undefined) return ok(undefined);
  const [key, specs] = shared;
  const files = specs.toSorted(byName).join(', ');
  return failure(
    `spec key "${key}" is shared by ${String(specs.length)} spec entries (${files}); give every entry its own key`,
  );
}

const failure = (message: string): Err<ApiMapError> => err(new ApiMapError({ message }));

async function readTracking(root: string): Promise<Result<Tracking, ApiMapError>> {
  const trackingFile = path.join(root, OUT_DIR, 'tracking.json');
  return existsSync(trackingFile) ? parseTracking(readFileSync(trackingFile, 'utf8')) : ok({});
}

function validateEntries(
  specsDir: string,
  entries: readonly SpecEntry[],
): Result<void, ApiMapError> {
  const parts = checkParts(entries);
  if (parts.kind !== 'ok') return parts;
  const keys = checkKeys(entries);
  if (keys.kind !== 'ok') return keys;
  const missingSpec = entries.find((entry) => !existsSync(path.join(specsDir, entry.spec)));
  return missingSpec === undefined
    ? ok(undefined)
    : failure(`${SPECS_DIR}/${missingSpec.spec} not found`);
}

function mainEntriesOf(
  entries: readonly SpecEntry[],
  packages: ReadonlyMap<string, string>,
): readonly ReturnType<typeof resolveMainEntry>[] {
  return entries.map((entry): ReturnType<typeof resolveMainEntry> => {
    const dir = entry.pkg === undefined ? undefined : packages.get(entry.pkg);
    if (entry.pkg !== undefined && dir === undefined) {
      return { absent: `package ${entry.pkg} not found in packages/` };
    }
    return dir === undefined ? {} : resolveMainEntry(dir, entry.subpath ?? '.');
  });
}

function reportsOf(
  entries: readonly SpecEntry[],
  mains: readonly ReturnType<typeof resolveMainEntry>[],
  exported: ReadonlyMap<string, readonly ExportInfo[]>,
  specsDir: string,
  tracking: Tracking,
): readonly ReturnType<typeof buildReport>[] {
  return entries.map((entry, index) => {
    const main = mains[index];
    const file = main?.file;
    return buildReport(
      entry,
      exported.get(path.join(specsDir, entry.spec)) ?? [],
      file === undefined ? undefined : exported.get(file),
      tracking,
      main?.absent,
    );
  });
}

function pagesOf(
  root: string,
  reports: readonly ReturnType<typeof buildReport>[],
  packages: ReadonlyMap<string, string>,
  tracking: Tracking,
  migration: Migration,
): ReadonlyMap<string, string> {
  const linked: Migration = {
    ...migration,
    links: buildLinks(migration.docs, exportListsOf(reports)),
  };
  const keys = new Set(reports.map((report) => report.entry.key));
  const specced = new Set(
    reports.flatMap((report) => (report.entry.pkg === undefined ? [] : [report.entry.pkg])),
  );
  const out = new Map<string, string>(
    reports.map((report) => [`${report.entry.key}.md`, renderPackage(report, root, linked)]),
  );
  out.set(
    'README.md',
    renderIndex(
      reports,
      [...packages.keys()].filter((name) => !specced.has(name)).toSorted(byName),
      Object.keys(tracking)
        .filter((key) => !keys.has(key))
        .toSorted(byName)
        .map((key) => `${key}: no such spec key`),
      linked,
    ),
  );
  if (migration.upgrade.length > 0) {
    out.set('upgrade.md', renderUpgrade(migration.upgrade));
  }
  return out;
}

export async function generate(
  root: string,
  map: readonly SpecEntry[] = SPEC_MAP,
  migration: Migration = NO_MIGRATION,
): Promise<Result<ReadonlyMap<string, string>, ApiMapError>> {
  const specsDir = path.join(root, SPECS_DIR);
  if (!existsSync(specsDir)) return failure(`${SPECS_DIR} not found`);
  const tracking = await readTracking(root);
  if (tracking.kind !== 'ok') return tracking;
  const entries = discoverEntries(readdirSync(specsDir), map);
  if (entries.kind !== 'ok') return entries;
  const valid = validateEntries(specsDir, entries.value);
  if (valid.kind !== 'ok') return valid;
  const packages = readPackages(root);
  const mains = mainEntriesOf(entries.value, packages);
  const exported = listExports(
    [
      ...entries.value.map((entry) => path.join(specsDir, entry.spec)),
      ...mains.flatMap((found) => (found.file === undefined ? [] : [found.file])),
    ],
    root,
  );
  if (exported.kind !== 'ok') return exported;
  const named = checkPartNames(
    entries.value,
    (entry) => exported.value.get(path.join(specsDir, entry.spec)) ?? [],
  );
  if (named.kind !== 'ok') return named;
  const reports = reportsOf(entries.value, mains, exported.value, specsDir, tracking.value);
  return ok(pagesOf(root, reports, packages, tracking.value, migration));
}

const USAGE = 'usage: api-map.ts [--check] [--root <dir>]';
const EXIT_OK = 0;
const EXIT_STALE = 1;
const EXIT_ERROR = 2;

interface Options {
  readonly check: boolean;
  readonly root: string;
}

const usageError = (problem: string): Err<ApiMapError> => failure(`api-map: ${problem}; ${USAGE}`);

function rootValue(value: string | undefined): Result<string, ApiMapError> {
  return value === undefined || value.startsWith('--')
    ? usageError('--root needs a directory')
    : ok(value);
}

function readOptions(args: readonly string[], cwd: string): Result<Options, ApiMapError> {
  const rest = [...args];
  let check = false;
  let root = cwd;
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    if (arg === '--check') {
      check = true;
    } else if (arg === '--root') {
      const value = rootValue(rest.shift());
      if (value.kind !== 'ok') return value;
      root = path.resolve(cwd, value.value);
    } else {
      return usageError(`unknown argument ${arg}`);
    }
  }
  return ok({ check, root });
}

function writePages(root: string, pages: ReadonlyMap<string, string>): number {
  mkdirSync(path.join(root, OUT_DIR), { recursive: true });
  for (const [name, content] of pages) {
    writeFileSync(path.join(root, OUT_DIR, name), content);
  }
  console.log(`api-map: wrote ${String(pages.size)} files to ${OUT_DIR}`);
  return EXIT_OK;
}

async function checkPages(
  root: string,
  pages: ReadonlyMap<string, string>,
): Promise<Result<number, ApiMapError>> {
  const messages = await staleMessages(root, OUT_DIR, pages);
  if (messages.kind !== 'ok') return messages;
  for (const message of messages.value) console.error(message);
  if (messages.value.length > 0) return ok(EXIT_STALE);
  console.log(`api-map: ${String(pages.size)} files in ${OUT_DIR} are current`);
  return ok(EXIT_OK);
}

async function execute(args: readonly string[], cwd: string): Promise<Result<number, ApiMapError>> {
  const options = readOptions(args, cwd);
  if (options.kind !== 'ok') return options;
  const { check, root } = options.value;
  const migration = await loadMigration(root);
  if (migration.kind !== 'ok') return migration;
  const pages = await generate(root, SPEC_MAP, migration.value);
  if (pages.kind !== 'ok') return pages;
  return check ? checkPages(root, pages.value) : ok(writePages(root, pages.value));
}

const program = (args: readonly string[], cwd: string): Op<number, ApiMapError> =>
  op<{ errors: ApiMapError }>('api-map')(async (ctx) => {
    const result = await execute(args, cwd);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : unreachable(result.kind);
  });

function describe(outcome: Result<number, ApiMapError>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return outcome.defect instanceof Error ? outcome.defect.message : String(outcome.defect);
    case 'aborted':
      return outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await run(program(args, cwd));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(describe(outcome));
  return EXIT_ERROR;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
