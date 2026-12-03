import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { staleMessages } from './api-map-check.ts';
import { loadMigration, parseTracking } from './api-map-data.ts';
import { renderIndex, renderUpgrade } from './api-map-index.ts';
import { buildLinks } from './api-map-links.ts';
import { byName, NO_MIGRATION, OUT_DIR, SPECS_DIR } from './api-map-model.ts';
import type { ExportInfo, Migration, SpecEntry } from './api-map-model.ts';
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

/** Rejects a key that two entries share: they would write one page, and all but one would be lost. */
function checkKeys(entries: readonly SpecEntry[]): void {
  const specsByKey = new Map<string, string[]>();
  for (const { key, spec } of entries) {
    specsByKey.set(key, [...(specsByKey.get(key) ?? []), spec]);
  }
  const [shared] = [...specsByKey]
    .filter(([, specs]) => specs.length > 1)
    .sort(([left], [right]) => byName(left, right));
  if (shared === undefined) return;
  const [key, specs] = shared;
  const files = specs.toSorted(byName).join(', ');
  throw new Error(
    `spec key "${key}" is shared by ${String(specs.length)} spec entries (${files}); give every entry its own key`,
  );
}

/** All generated files, name to content: README.md plus one file per spec. */
export function generate(
  root: string,
  map: readonly SpecEntry[] = SPEC_MAP,
  migration: Migration = NO_MIGRATION,
): ReadonlyMap<string, string> {
  const specsDir = path.join(root, SPECS_DIR);
  if (!existsSync(specsDir)) {
    throw new Error(`${SPECS_DIR} not found`);
  }
  const trackingFile = path.join(root, OUT_DIR, 'tracking.json');
  const tracking = existsSync(trackingFile)
    ? parseTracking(readFileSync(trackingFile, 'utf8'))
    : {};
  const entries = discoverEntries(readdirSync(specsDir), map);
  checkParts(entries);
  checkKeys(entries);
  const missingSpec = entries.find((entry) => !existsSync(path.join(specsDir, entry.spec)));
  if (missingSpec !== undefined) {
    throw new Error(`${SPECS_DIR}/${missingSpec.spec} not found`);
  }
  const packages = readPackages(root);
  const mains = entries.map((entry): ReturnType<typeof resolveMainEntry> => {
    const dir = entry.pkg === undefined ? undefined : packages.get(entry.pkg);
    if (entry.pkg !== undefined && dir === undefined) {
      return { absent: `package ${entry.pkg} not found in packages/` };
    }
    return dir === undefined ? {} : resolveMainEntry(dir, entry.subpath ?? '.');
  });
  const exported = listExports(
    [
      ...entries.map((entry) => path.join(specsDir, entry.spec)),
      ...mains.flatMap((found) => (found.file === undefined ? [] : [found.file])),
    ],
    root,
  );
  const specExportsOf = (entry: SpecEntry): readonly ExportInfo[] =>
    exported.get(path.join(specsDir, entry.spec)) ?? [];
  checkPartNames(entries, specExportsOf);
  const reports = entries.map((entry, index) => {
    const main = mains[index];
    const file = main?.file;
    const absent = main?.absent;
    return buildReport(
      entry,
      specExportsOf(entry),
      file === undefined ? undefined : exported.get(file),
      tracking,
      absent,
    );
  });
  const linked: Migration = {
    ...migration,
    links: buildLinks(migration.docs, exportListsOf(reports)),
  };
  const keys = new Set(entries.map((entry) => entry.key));
  const specced = new Set(entries.flatMap((entry) => (entry.pkg === undefined ? [] : [entry.pkg])));
  const out = new Map<string, string>(
    reports.map((report) => [`${report.entry.key}.md`, renderPackage(report, root, linked)]),
  );
  out.set(
    'README.md',
    renderIndex(
      reports,
      [...packages.keys()].filter((name) => !specced.has(name)).sort(byName),
      Object.keys(tracking)
        .filter((key) => !keys.has(key))
        .sort(byName)
        .map((key) => `${key}: no such spec key`),
      linked,
    ),
  );
  if (migration.upgrade.length > 0) {
    out.set('upgrade.md', renderUpgrade(migration.upgrade));
  }
  return out;
}

const USAGE = 'usage: api-map.ts [--check] [--root <dir>]';
const EXIT_OK = 0;
const EXIT_STALE = 1;
const EXIT_ERROR = 2;

interface Options {
  readonly check: boolean;
  readonly root: string;
}

const usageError = (problem: string): Error => new Error(`api-map: ${problem}; ${USAGE}`);

/** A token that starts with `--` is an option, never the directory. */
function rootValue(value: string | undefined): string {
  if (value === undefined || value.startsWith('--')) throw usageError('--root needs a directory');
  return value;
}

/** The options of the command line. Anything unknown stops, so a mistyped flag never writes. */
function readOptions(args: readonly string[], cwd: string): Options {
  const rest = [...args];
  let check = false;
  let root = cwd;
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    if (arg === '--check') check = true;
    else if (arg === '--root') root = path.resolve(cwd, rootValue(rest.shift()));
    else throw usageError(`unknown argument ${arg}`);
  }
  return { check, root };
}

function writePages(root: string, pages: ReadonlyMap<string, string>): number {
  mkdirSync(path.join(root, OUT_DIR), { recursive: true });
  for (const [name, content] of pages) {
    writeFileSync(path.join(root, OUT_DIR, name), content);
  }
  console.log(`api-map: wrote ${String(pages.size)} files to ${OUT_DIR}`);
  return EXIT_OK;
}

function checkPages(root: string, pages: ReadonlyMap<string, string>): number {
  const messages = staleMessages(root, OUT_DIR, pages);
  for (const message of messages) console.error(message);
  if (messages.length > 0) return EXIT_STALE;
  console.log(`api-map: ${String(pages.size)} files in ${OUT_DIR} are current`);
  return EXIT_OK;
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  try {
    const { check, root } = readOptions(args, cwd);
    const pages = generate(root, SPEC_MAP, await loadMigration(root));
    return check ? checkPages(root, pages) : writePages(root, pages);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return EXIT_ERROR;
  }
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
