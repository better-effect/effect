// Checks the export maps of the published workspace packages (PC-113, DL-37): each entry on its own,
// and `publishConfig.exports` against `exports`. A gate of `tools:test`.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { SOURCE_CONDITION } from './pack-offline.ts';

/** The conditions an entry of `exports` may list, in the order resolvers need them. */
export const DEV_MAP_CONDITIONS: readonly string[] = [
  SOURCE_CONDITION,
  'development',
  'types',
  'import',
  'default',
];

/** The conditions an entry of `publishConfig.exports` may list, in the same order. */
export const PUBLISH_MAP_CONDITIONS: readonly string[] = [
  'development',
  'types',
  'import',
  'default',
];

/** The exact keys of a `development` branch. */
export const DEVELOPMENT_BRANCH_CONDITIONS: readonly string[] = ['types', 'import', 'default'];

/** Segments Node refuses after the leading `./` of a target, compared in lower case once decoded. */
export const INVALID_TARGET_SEGMENTS: readonly string[] = ['', '.', '..', 'node_modules'];

/** An escaped `/` or `\`, which Node refuses in a target. */
const ENCODED_SEPARATOR = /%2f|%5c/i;

/** The texts of the findings that hold `publishConfig.exports` against `exports`. */
const SUBPATH_MISSING = 'is missing: exports has this subpath';
const SUBPATH_UNKNOWN = 'has no entry in exports';
const SUBPATH_MISPLACED = 'is out of the order of exports';
const ADD_CONDITIONS = `add the subpath here with the allowed conditions of exports in their allowed order, without "${SOURCE_CONDITION}"`;
const ADD_DATA =
  'add the subpath here as a "./..." string that points at a JSON file in the package';
const ADD_OR_REMOVE = 'add the subpath to exports, or remove it here';
const MATCH_CONDITIONS = `give it the conditions of exports, in the same order, without "${SOURCE_CONDITION}"`;
const MATCH_DATA = 'replace it with a "./..." string that points at a JSON file in the package';

/** One broken rule of one manifest field. */
export interface PackageFinding {
  readonly packageName: string;
  readonly field: string;
  readonly problem: string;
  readonly fix: string;
}

/** What one run over a packages folder read, left out as private, and found. */
export interface PackageCheckResult {
  readonly checked: readonly string[];
  readonly skipped: readonly string[];
  readonly findings: readonly PackageFinding[];
}

/** The field of one export entry, with what every finding about it repeats. */
interface Entry {
  readonly packageName: string;
  readonly field: string;
  readonly allowed: readonly string[];
}

type ObjectRecord = Readonly<Record<string, unknown>>;

/** The two export maps of one package. */
interface ExportMaps {
  readonly packageName: string;
  readonly dev: ObjectRecord;
  readonly published: ObjectRecord;
}

function isObjectRecord(value: unknown): value is ObjectRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function percentDecoded(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}

/** True for a target Node accepts: `./` followed by valid segments, split on `/` and `\`. */
function isPackagePath(value: unknown): boolean {
  if (typeof value !== 'string' || !value.startsWith('./') || ENCODED_SEPARATOR.test(value)) {
    return false;
  }
  const segments = percentDecoded(value.slice(2))?.split(/[\\/]/);
  return (
    segments?.every((segment) => !INVALID_TARGET_SEGMENTS.includes(segment.toLowerCase())) === true
  );
}

function findingAt(entry: Entry, problem: string, fix: string, suffix = ''): PackageFinding {
  return { packageName: entry.packageName, field: `${entry.field}${suffix}`, problem, fix };
}

function withoutTypes(entry: Entry): PackageFinding {
  return findingAt(
    entry,
    'has no "types" condition',
    'add a "types" condition before "import" and "default"',
  );
}

/** A string entry that ends in `.json` is data. */
function isDataEntry(value: unknown): value is string {
  return typeof value === 'string' && value.endsWith('.json');
}

/** A data entry needs no conditions, only a package path. */
function checkDataEntry(entry: Entry, target: string): readonly PackageFinding[] {
  if (isPackagePath(target)) return [];
  const fix = 'point the entry at a file in the package, as a "./..." string';
  return [findingAt(entry, 'is not a package path', fix)];
}

function refusedConditions(entry: Entry, keys: readonly string[]): readonly PackageFinding[] {
  const order = entry.allowed.join(', ');
  return keys
    .filter((key) => !entry.allowed.includes(key))
    .map((key) =>
      findingAt(
        entry,
        `uses the condition "${key}", which is not allowed here`,
        `remove "${key}"; allowed here, in this order: ${order}`,
      ),
    );
}

function orderFindings(entry: Entry, known: readonly string[]): readonly PackageFinding[] {
  const places = known.map((key) => entry.allowed.indexOf(key));
  const rising = places.every(
    (place, index) => index === 0 || place > (places[index - 1] ?? place),
  );
  if (rising) return [];
  const fix = `order them as ${entry.allowed.join(', ')}`;
  return [findingAt(entry, 'lists its conditions out of order', fix)];
}

/** True when the branch has exactly the required keys, in order, each with a package path. */
function isWholeBranch(branch: unknown): boolean {
  if (!isObjectRecord(branch)) return false;
  const entries = Object.entries(branch);
  return (
    entries.length === DEVELOPMENT_BRANCH_CONDITIONS.length &&
    entries.every(
      ([key, target], index) =>
        key === DEVELOPMENT_BRANCH_CONDITIONS[index] && isPackagePath(target),
    )
  );
}

function branchFindings(entry: Entry, value: ObjectRecord): readonly PackageFinding[] {
  if (!Object.hasOwn(value, 'development') || isWholeBranch(value['development'])) return [];
  const problem = 'must map "types", "import" and "default" to package paths, in this order';
  const fix =
    'give the development branch its own "types", "import" and "default" files, "types" first';
  return [findingAt(entry, problem, fix, '.development')];
}

function targetFindings(
  entry: Entry,
  value: ObjectRecord,
  known: readonly string[],
): readonly PackageFinding[] {
  return known
    .filter((key) => key !== 'development' && !isPackagePath(value[key]))
    .map((key) => {
      const fix = `point "${key}" at a file in the package, as a "./..." string`;
      return findingAt(entry, 'is not a package path', fix, `.${key}`);
    });
}

function checkEntry(entry: Entry, value: unknown): readonly PackageFinding[] {
  if (isDataEntry(value)) return checkDataEntry(entry, value);
  if (!isObjectRecord(value)) return [withoutTypes(entry)];
  const keys = Object.keys(value);
  const known = keys.filter((key) => entry.allowed.includes(key));
  return [
    ...refusedConditions(entry, keys),
    ...(keys.includes('types') ? [] : [withoutTypes(entry)]),
    ...orderFindings(entry, known),
    ...branchFindings(entry, value),
    ...targetFindings(entry, value, known),
  ];
}

function checkMap(
  packageName: string,
  mapName: string,
  map: ObjectRecord,
  allowed: readonly string[],
): readonly PackageFinding[] {
  return Object.entries(map).flatMap(([subpath, value]) =>
    checkEntry({ packageName, field: `${mapName}["${subpath}"]`, allowed }, value),
  );
}

/** The `exports` map of `publishConfig`; undefined when there is none. */
function publishedMap(publish: unknown): ObjectRecord | undefined {
  const map = isObjectRecord(publish) ? publish['exports'] : undefined;
  return isObjectRecord(map) ? map : undefined;
}

function publishedFindings(
  packageName: string,
  map: ObjectRecord | undefined,
): readonly PackageFinding[] {
  if (map !== undefined) {
    return checkMap(packageName, 'publishConfig.exports', map, PUBLISH_MAP_CONDITIONS);
  }
  const fix = `add publishConfig.exports with the entries of exports, without "${SOURCE_CONDITION}"`;
  return [{ packageName, field: 'publishConfig.exports', problem: 'is missing', fix }];
}

function publishedAt(
  maps: ExportMaps,
  subpath: string,
  problem: string,
  fix: string,
): PackageFinding {
  const field = `publishConfig.exports["${subpath}"]`;
  return { packageName: maps.packageName, field, problem, fix };
}

function missingSubpaths(maps: ExportMaps): readonly PackageFinding[] {
  return Object.entries(maps.dev)
    .filter(([subpath]) => !Object.hasOwn(maps.published, subpath))
    .map(([subpath, value]) =>
      publishedAt(maps, subpath, SUBPATH_MISSING, isDataEntry(value) ? ADD_DATA : ADD_CONDITIONS),
    );
}

function unknownSubpaths(maps: ExportMaps): readonly PackageFinding[] {
  return Object.keys(maps.published)
    .filter((subpath) => !Object.hasOwn(maps.dev, subpath))
    .map((subpath) => publishedAt(maps, subpath, SUBPATH_UNKNOWN, ADD_OR_REMOVE));
}

/** Whether both entries of a subpath pass the rules for one entry. */
function bothPass(maps: ExportMaps, subpath: string): boolean {
  const { packageName, dev, published } = maps;
  const passes = (value: unknown, allowed: readonly string[]): boolean =>
    checkEntry({ packageName, field: subpath, allowed }, value).length === 0;
  return (
    passes(dev[subpath], DEV_MAP_CONDITIONS) && passes(published[subpath], PUBLISH_MAP_CONDITIONS)
  );
}

/** A passing entry as a finding names it: its conditions without the source one, or a single file. */
function shapeOf(value: unknown): string {
  if (!isObjectRecord(value)) return 'a single file';
  return `"${Object.keys(value)
    .filter((key) => key !== SOURCE_CONDITION)
    .join(', ')}"`;
}

function differingEntry(maps: ExportMaps, subpath: string): readonly PackageFinding[] {
  const dev = maps.dev[subpath];
  const expected = shapeOf(dev);
  const listed = shapeOf(maps.published[subpath]);
  if (listed === expected) return [];
  const fix = isDataEntry(dev) ? MATCH_DATA : MATCH_CONDITIONS;
  return [publishedAt(maps, subpath, `lists ${listed} where exports has ${expected}`, fix)];
}

/** At most one finding: the first published subpath that is not where `exports` has it. */
function subpathOrder(maps: ExportMaps, shared: readonly string[]): readonly PackageFinding[] {
  const misplaced = Object.keys(maps.published)
    .filter((subpath) => Object.hasOwn(maps.dev, subpath))
    .find((subpath, index) => subpath !== shared[index]);
  if (misplaced === undefined) return [];
  const order = shared.map((subpath) => `"${subpath}"`).join(', ');
  const fix = `list the subpaths in this order: ${order}`;
  return [publishedAt(maps, misplaced, SUBPATH_MISPLACED, fix)];
}

/** What `publishConfig.exports` holds differently from `exports`; target paths are not compared. */
function mirrorFindings(maps: ExportMaps): readonly PackageFinding[] {
  const shared = Object.keys(maps.dev).filter((subpath) => Object.hasOwn(maps.published, subpath));
  return [
    ...missingSubpaths(maps),
    ...unknownSubpaths(maps),
    ...shared
      .filter((subpath) => bothPass(maps, subpath))
      .flatMap((subpath) => differingEntry(maps, subpath)),
    ...subpathOrder(maps, shared),
  ];
}

/** The findings of one parsed manifest. */
export function checkManifest(manifest: unknown, packageName: string): readonly PackageFinding[] {
  const fields = isObjectRecord(manifest) ? manifest : {};
  const map = fields['exports'];
  if (!isObjectRecord(map)) {
    const fix = 'add an exports map whose entries put "types" first';
    return [{ packageName, field: 'exports', problem: 'is missing or is not an object', fix }];
  }
  const published = publishedMap(fields['publishConfig']);
  return [
    ...checkMap(packageName, 'exports', map, DEV_MAP_CONDITIONS),
    ...publishedFindings(packageName, published),
    ...(published === undefined ? [] : mirrorFindings({ packageName, dev: map, published })),
  ];
}

/** The error codes that mean "there is no manifest slot here", as opposed to "it cannot be read". */
const ABSENT_MANIFEST_CODES: readonly string[] = ['ENOENT', 'ENOTDIR'];

/**
 * Whether the folder has a manifest entry. The entry is looked at without following a link, so a
 * dangling link counts as present and the later read fails the run. Only an absent slot is skipped.
 */
function hasManifestEntry(manifestPath: string): boolean {
  try {
    lstatSync(manifestPath);
    return true;
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if (typeof code === 'string' && ABSENT_MANIFEST_CODES.includes(code)) return false;
    throw error;
  }
}

/** The names of the folders under the root that hold a manifest entry, sorted. */
function manifestFolders(root: string): readonly string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((folder) => hasManifestEntry(path.join(root, folder, 'package.json')))
    .toSorted();
}

function checkFolder(root: string, folder: string): PackageCheckResult {
  const text = readFileSync(path.join(root, folder, 'package.json'), 'utf8');
  const manifest: unknown = JSON.parse(text);
  if (!isObjectRecord(manifest)) {
    const fix = 'replace the file with a manifest object that has "name" and "exports"';
    const broken = { packageName: folder, field: 'package.json', problem: 'is not a JSON object' };
    return { checked: [], skipped: [], findings: [{ ...broken, fix }] };
  }
  const declared = manifest['name'];
  const name = typeof declared === 'string' ? declared : folder;
  if (manifest['private'] === true) return { checked: [], skipped: [name], findings: [] };
  return { checked: [name], skipped: [], findings: checkManifest(manifest, name) };
}

/** The check over every manifest folder under the root; a manifest that cannot be parsed throws. */
export function checkPackages(packagesRoot: string): PackageCheckResult {
  const results = manifestFolders(packagesRoot).map((folder) => checkFolder(packagesRoot, folder));
  return {
    checked: results.flatMap((result) => result.checked),
    skipped: results.flatMap((result) => result.skipped),
    findings: results.flatMap((result) => result.findings),
  };
}

/** One finding as one line. */
export function formatFinding(finding: PackageFinding): string {
  const { packageName, field, problem, fix } = finding;
  return `${packageName} ${field}: ${problem} | fix: ${fix}`;
}
