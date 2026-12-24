import { Buffer, isUtf8 } from 'node:buffer';
import path from 'node:path';
import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import {
  entryKind,
  listEntries,
  mapIoError,
  parseJson,
  readText,
  ToolIoError,
} from '@better-effect/tools-io';
import { privateDependencyFindings } from './package-check-private.ts';
import type { WorkspacePackage } from './package-check-private.ts';

export const SOURCE_CONDITION = '@better-effect/source';

export const DEV_MAP_CONDITIONS: readonly string[] = Object.freeze([
  SOURCE_CONDITION,
  'development',
  'types',
  'import',
  'default',
]);

export const PUBLISH_MAP_CONDITIONS: readonly string[] = Object.freeze([
  'development',
  'types',
  'import',
  'default',
]);

export const DEVELOPMENT_BRANCH_CONDITIONS: readonly string[] = Object.freeze([
  'types',
  'import',
  'default',
]);

export const INVALID_TARGET_SEGMENTS: readonly string[] = Object.freeze([
  '',
  '.',
  '..',
  'node_modules',
]);

const ENCODED_SEPARATOR: Readonly<RegExp> = Object.freeze(/%2f|%5c/i);

const PERCENT_RUNS: Readonly<RegExp> = Object.freeze(/((?:%[\da-f]{2})+)/i);

const SUBPATH_MISSING = 'is missing: exports has this subpath';
const SUBPATH_UNKNOWN = 'has no entry in exports';
const SUBPATH_MISPLACED = 'is out of the order of exports';
const ADD_CONDITIONS = `add the subpath here with the allowed conditions of exports in their allowed order, without "${SOURCE_CONDITION}"`;
const ADD_DATA =
  'add the subpath here as a "./..." string that points at a JSON file in the package';
const ADD_OR_REMOVE = 'add the subpath to exports, or remove it here';
const MATCH_CONDITIONS = `give it the conditions of exports, in the same order, without "${SOURCE_CONDITION}"`;
const MATCH_DATA = 'replace it with a "./..." string that points at a JSON file in the package';

export interface PackageFinding {
  readonly packageName: string;
  readonly field: string;
  readonly problem: string;
  readonly fix: string;
}

export interface PackageCheckResult {
  readonly checked: readonly string[];
  readonly findings: readonly PackageFinding[];
}

interface Entry {
  readonly packageName: string;
  readonly field: string;
  readonly allowed: readonly string[];
}

type ObjectRecord = Readonly<Record<string, unknown>>;

interface ExportMaps {
  readonly packageName: string;
  readonly dev: ObjectRecord;
  readonly published: ObjectRecord;
}

function decodedPart(part: string, index: number): string | undefined {
  if (index % 2 === 0) return part.includes('%') ? undefined : part;
  const bytes = Buffer.from(part.replaceAll('%', ''), 'hex');
  return isUtf8(bytes) ? bytes.toString('utf8') : undefined;
}

function percentDecoded(text: string): string | undefined {
  const parts = text.split(PERCENT_RUNS).map(decodedPart);
  return parts.every((part) => part !== undefined) ? parts.join('') : undefined;
}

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

function isDataEntry(value: unknown): value is string {
  return typeof value === 'string' && value.endsWith('.json');
}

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

function isWholeBranch(branch: unknown): boolean {
  if (!isRecord(branch)) return false;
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
  if (!isRecord(value)) return [withoutTypes(entry)];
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

function publishedMap(publish: unknown): ObjectRecord | undefined {
  const map = isRecord(publish) ? publish['exports'] : undefined;
  return isRecord(map) ? map : undefined;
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

function bothPass(maps: ExportMaps, subpath: string): boolean {
  const { packageName, dev, published } = maps;
  const passes = (value: unknown, allowed: readonly string[]): boolean =>
    checkEntry({ packageName, field: subpath, allowed }, value).length === 0;
  return (
    passes(dev[subpath], DEV_MAP_CONDITIONS) && passes(published[subpath], PUBLISH_MAP_CONDITIONS)
  );
}

function shapeOf(value: unknown): string {
  if (!isRecord(value)) return 'a single file';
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

function subpathOrder(maps: ExportMaps, shared: readonly string[]): readonly PackageFinding[] {
  const misplaced = Object.keys(maps.published)
    .filter((subpath) => Object.hasOwn(maps.dev, subpath))
    .find((subpath, index) => subpath !== shared[index]);
  if (misplaced === undefined) return [];
  const order = shared.map((subpath) => `"${subpath}"`).join(', ');
  const fix = `list the subpaths in this order: ${order}`;
  return [publishedAt(maps, misplaced, SUBPATH_MISPLACED, fix)];
}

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

export function checkManifest(manifest: unknown, packageName: string): readonly PackageFinding[] {
  const fields = isRecord(manifest) ? manifest : {};
  const map = fields['exports'];
  if (!isRecord(map)) {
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

type Checked<A> = SyncResult<A, ToolIoError>;

function allOk<A>(results: readonly Checked<A>[]): Checked<readonly A[]> {
  const broken = results.find((result) => result.kind !== 'ok');
  if (broken !== undefined) return broken;
  return ok(results.flatMap((result) => (result.kind === 'ok' ? [result.value] : [])));
}

function manifestSlot(root: string, folder: string): Checked<readonly string[]> {
  const found = entryKind(path.join(root, folder, 'package.json'));
  if (found.kind !== 'ok') return found;
  return ok(found.value === 'missing' ? [] : [folder]);
}

function manifestFolders(root: string): Checked<readonly string[]> {
  const listed = listEntries(root);
  if (listed.kind !== 'ok') return listed;
  const names = listed.value.map((entry) => entry.name).toSorted();
  const looked = names.map((folder) => manifestSlot(root, folder));
  const slots = allOk(looked);
  return slots.kind === 'ok' ? ok(slots.value.flat()) : slots;
}

interface FolderCheck {
  readonly result: PackageCheckResult;
  readonly packages: readonly WorkspacePackage[];
}

function folderResult(folder: string, manifest: unknown): FolderCheck {
  if (!isRecord(manifest)) {
    const fix = 'replace the file with a manifest object that has "name" and "exports"';
    const broken = { packageName: folder, field: 'package.json', problem: 'is not a JSON object' };
    return { result: { checked: [], findings: [{ ...broken, fix }] }, packages: [] };
  }
  const declared = manifest['name'];
  const name = typeof declared === 'string' ? declared : folder;
  const workspacePackage = { name, isPrivate: manifest['private'] === true, manifest };
  return {
    result: { checked: [name], findings: checkManifest(manifest, name) },
    packages: [workspacePackage],
  };
}

function readManifest(file: string): Checked<unknown> {
  const text = mapIoError(
    readText(file),
    ({ code, message }) =>
      new ToolIoError({ message: `${file} cannot be read: ${code ?? message}`, code }),
  );
  return text.kind === 'ok' ? parseJson(text.value, `${file} is not valid JSON`) : text;
}

function checkFolder(root: string, folder: string): Checked<FolderCheck> {
  const manifest = readManifest(path.join(root, folder, 'package.json'));
  return manifest.kind === 'ok' ? ok(folderResult(folder, manifest.value)) : manifest;
}

function joined(folders: readonly FolderCheck[]): PackageCheckResult {
  const exportFindings = folders.flatMap((folder) => folder.result.findings);
  const privateFindings = privateDependencyFindings(folders.flatMap((folder) => folder.packages));
  return {
    checked: folders.flatMap((folder) => folder.result.checked),
    findings: [...exportFindings, ...privateFindings],
  };
}

export function checkPackages(packagesRoot: string): Checked<PackageCheckResult> {
  const folders = manifestFolders(packagesRoot);
  if (folders.kind !== 'ok') return folders;
  const checked = allOk(folders.value.map((folder) => checkFolder(packagesRoot, folder)));
  return checked.kind === 'ok' ? ok(joined(checked.value)) : checked;
}

export function formatFinding(finding: PackageFinding): string {
  const { packageName, field, problem, fix } = finding;
  return `${packageName} ${field}: ${problem} | fix: ${fix}`;
}
