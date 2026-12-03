// Versioning of the one fixed group of `@better-effect/*` packages (Changesets, prerelease mode
// `alpha`). `release:version` runs `changeset version` and moves the version literals of the sources
// with it; `--bootstrap-alpha` is the one-time move to the first alpha version. Both check every
// precondition before the first write and restore the tree when a write fails. Nothing publishes,
// commits or tags.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';

/** One literal that repeats the group version in a source file. */
export interface VersionConstant {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

/** Bumps the versions of the workspace under `root`. */
export type VersionRunner = (root: string) => void;

/** A source constant that repeats the group version: one string, or a record with one per entry. */
export interface LiteralSite {
  readonly file: string;
  readonly name: string;
  readonly shape: 'single' | 'record';
}

/** Every place outside the manifests that spells the group version. */
export const LITERAL_SITES: readonly LiteralSite[] = [
  { file: 'packages/cli/src/deps.ts', name: 'RELEASE_VERSIONS', shape: 'record' },
  { file: 'packages/cli/src/upgrade/run.ts', name: 'CLI_VERSION', shape: 'single' },
  { file: 'packages/lint/src/presets.ts', name: 'PLUGIN_VERSION', shape: 'single' },
  { file: 'tools/scripts/new-package.ts', name: 'SCAFFOLD_VERSION', shape: 'single' },
];

/** The package names of the fixed group start with this. */
export const GROUP_PREFIX = '@better-effect/';
/** The prerelease mode and tag the group stays in until parity (DL-180). */
export const PRERELEASE_MODE = 'pre';
export const PRERELEASE_TAG = 'alpha';
/** The only versions a release run starts from and ends at. */
export const ALPHA_VERSION_PATTERN: RegExp = /^0\.1\.0-alpha\.\d+$/;
/** What the bootstrap starts from and what it writes. */
export const BOOTSTRAP_SOURCE_VERSION = '0.1.0';
export const BOOTSTRAP_TARGET_VERSION = '0.1.0-alpha.0';
export const BOOTSTRAP_FLAG = '--bootstrap-alpha';
/** The Changesets command line, relative to the repository root. */
export const CHANGESET_BIN = 'node_modules/@changesets/cli/bin.js';

const CHANGESET_DIR = '.changeset';
const CONSUMED_DIR = '.changeset/pre';
const CONFIG_FILE = '.changeset/config.json';
const PRE_FILE = '.changeset/pre.json';
const PACKAGES_DIR = 'packages';
const MANIFEST = 'package.json';
const CHANGELOG = 'CHANGELOG.md';
const README = 'README.md';
const MAJOR_BUMP: RegExp = /:\s*(["']?)major\1\s*(?:[,}]|$)/u;
const YAML_COMMENT: RegExp = /(?:^|\s)#.*$/u;
const RECORD_ENTRY: RegExp = /(:[ \t]*')([^']*)(')/gu;
const MANIFEST_VERSION: RegExp = /("version"[ \t]*:[ \t]*")[^"]*(")/u;
const EXIT_PASS = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

type Json = Readonly<Record<string, unknown>>;

/** One public package of the group. */
interface Member {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

/** One literal site as read, with the text that spells `version` in every literal of it. */
interface SiteContent {
  readonly site: LiteralSite;
  readonly text: string;
  readonly versions: readonly string[];
  readonly rewrite: (version: string) => string;
}

/** The bytes of every path a run may change; `undefined` for a file that did not exist. */
interface Snapshot {
  readonly directories: readonly string[];
  readonly files: ReadonlyMap<string, Buffer | undefined>;
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(root: string, file: string): string {
  const full = path.join(root, file);
  if (!existsSync(full)) throw new Error(`${file} is missing`);
  return readFileSync(full, 'utf8');
}

function readJson(root: string, file: string): Json {
  const text = readText(root, file);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON`, { cause: error });
  }
  if (!isRecord(value)) throw new Error(`${file} does not hold a JSON object`);
  return value;
}

function packageFolders(root: string): readonly string[] {
  const packages = path.join(root, PACKAGES_DIR);
  if (!existsSync(packages)) return [];
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${PACKAGES_DIR}/${entry.name}`)
    .toSorted((left, right) => left.localeCompare(right, 'en'));
}

function members(root: string): readonly Member[] {
  return packageFolders(root)
    .map((folder) => `${folder}/${MANIFEST}`)
    .filter((file) => existsSync(path.join(root, file)))
    .flatMap((file) => {
      const { name, version, private: isPrivate } = readJson(root, file);
      if (isPrivate === true || typeof name !== 'string' || !name.startsWith(GROUP_PREFIX)) {
        return [];
      }
      if (typeof version !== 'string') throw new Error(`${file} has no version`);
      return [{ file, name, version }];
    });
}

/** The version every public package under `packages/` holds; throws when they differ. */
export const readGroupVersion: (root: string) => string = (root) => {
  const group = members(root);
  const [first] = group;
  if (first === undefined) throw new Error(`no public ${GROUP_PREFIX}* package under packages/`);
  if (group.some((member) => member.version !== first.version)) {
    const list = group.map((member) => `${member.name}@${member.version}`).join(', ');
    throw new Error(`the packages of the fixed group hold different versions: ${list}`);
  }
  return first.version;
};

function missingConstant(site: LiteralSite): Error {
  return new Error(`${site.file}: the version constant ${site.name} is not there`);
}

function singleContent(site: LiteralSite, text: string): SiteContent {
  const pattern = new RegExp(String.raw`(\bconst ${site.name}\b[^=\n]*= ')([^']*)(')`, 'u');
  const version = pattern.exec(text)?.[2];
  if (version === undefined) throw missingConstant(site);
  const rewrite = (next: string): string => text.replace(pattern, `$1${next}$3`);
  return { site, text, versions: [version], rewrite };
}

function recordContent(site: LiteralSite, text: string): SiteContent {
  const start = text.search(new RegExp(String.raw`\bconst ${site.name}\b`, 'u'));
  const end = start < 0 ? -1 : text.indexOf('};', start);
  if (end < 0) throw missingConstant(site);
  const block = text.slice(start, end);
  const versions = Array.from(block.matchAll(RECORD_ENTRY), (match) => String(match[2]));
  if (versions.length === 0) throw missingConstant(site);
  const rewrite = (next: string): string =>
    `${text.slice(0, start)}${block.replace(RECORD_ENTRY, `$1${next}$3`)}${text.slice(end)}`;
  return { site, text, versions, rewrite };
}

function siteContents(root: string): readonly SiteContent[] {
  return LITERAL_SITES.map((site) => {
    const text = readText(root, site.file);
    return site.shape === 'single' ? singleContent(site, text) : recordContent(site, text);
  });
}

/** Every version literal of the literal sites under `root`. */
export const readVersionConstants: (root: string) => readonly VersionConstant[] = (root) =>
  siteContents(root).flatMap(({ site, versions }) =>
    versions.map((version) => ({ file: site.file, name: site.name, version })),
  );

/** Rewrites every version literal to `version`; returns the changed files. */
export const syncVersionConstants: (root: string, version: string) => readonly string[] = (
  root,
  version,
) => {
  // Every site is read before the first write, so a missing one leaves the tree as it was.
  const changes = siteContents(root)
    .map(({ site, text, rewrite }) => ({ file: site.file, text, next: rewrite(version) }))
    .filter((change) => change.next !== change.text);
  for (const change of changes) writeFileSync(path.join(root, change.file), change.next);
  return changes.map((change) => change.file);
};

function markdownFiles(root: string, folder: string): readonly string[] {
  const full = path.join(root, folder);
  if (!existsSync(full)) return [];
  return readdirSync(full)
    .filter((name) => name.endsWith('.md') && name !== README)
    .map((name) => `${folder}/${name}`);
}

/** The lines between the two `---` fences of a changeset, without comments. */
function frontMatter(text: string): readonly string[] {
  const [first, ...rest] = text.split(/\r?\n/u);
  if (first?.trim() !== '---') return [];
  const end = rest.findIndex((line) => line.trim() === '---');
  return rest.slice(0, Math.max(end, 0)).map((line) => line.replace(YAML_COMMENT, ''));
}

/** The pending changeset files that declare a major bump. */
export const majorChangesets: (root: string) => readonly string[] = (root) =>
  markdownFiles(root, CHANGESET_DIR).filter((file) =>
    frontMatter(readText(root, file)).some((line) => MAJOR_BUMP.test(line)),
  );

/** Runs `changeset version` in `root`. */
export const runChangesetVersion: VersionRunner = (root) => {
  execFileSync(process.execPath, [path.join(root, CHANGESET_BIN), 'version'], {
    cwd: root,
    env: { ...process.env, CI: '1' },
    stdio: 'inherit',
  });
};

function listTree(root: string, folder: string): { directories: string[]; files: string[] } {
  const tree: { directories: string[]; files: string[] } = { directories: [], files: [] };
  if (!existsSync(path.join(root, folder))) return tree;
  tree.directories.push(folder);
  for (const entry of readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const child = `${folder}/${entry.name}`;
    if (!entry.isDirectory()) {
      tree.files.push(child);
      continue;
    }
    const inner = listTree(root, child);
    tree.directories.push(...inner.directories);
    tree.files.push(...inner.files);
  }
  return tree;
}

function takeSnapshot(root: string): Snapshot {
  const changesets = listTree(root, CHANGESET_DIR);
  const packageFiles = packageFolders(root).flatMap((folder) => [
    `${folder}/${MANIFEST}`,
    `${folder}/${CHANGELOG}`,
  ]);
  const paths = [...changesets.files, ...packageFiles, ...LITERAL_SITES.map((site) => site.file)];
  const files = new Map(
    paths.map((file) => {
      const full = path.join(root, file);
      return [file, existsSync(full) ? readFileSync(full) : undefined] as const;
    }),
  );
  return { directories: changesets.directories, files };
}

function restore(root: string, snapshot: Snapshot): void {
  // The changeset folder is rebuilt, so that files and folders a run created are gone.
  rmSync(path.join(root, CHANGESET_DIR), { recursive: true, force: true });
  for (const folder of snapshot.directories)
    mkdirSync(path.join(root, folder), { recursive: true });
  for (const [file, bytes] of snapshot.files) {
    const full = path.join(root, file);
    if (bytes === undefined) rmSync(full, { force: true });
    else writeFileSync(full, bytes);
  }
}

/** Runs `write`; when it throws, every path of the snapshot gets its bytes back. */
function restoringOnFailure<Result>(root: string, write: () => Result): Result {
  const snapshot = takeSnapshot(root);
  try {
    return write();
  } catch (error) {
    restore(root, snapshot);
    throw error;
  }
}

function checkNeverCommits(root: string): void {
  const { commit } = readJson(root, CONFIG_FILE);
  if (commit !== false) {
    throw new Error(
      `${CONFIG_FILE}: commit must be false, got ${JSON.stringify(commit)}; release:version never commits`,
    );
  }
}

function checkPrereleaseMode(root: string): void {
  const { mode, tag } = readJson(root, PRE_FILE);
  if (mode !== PRERELEASE_MODE || tag !== PRERELEASE_TAG) {
    throw new Error(
      `${PRE_FILE}: expected prerelease mode "${PRERELEASE_MODE}" with tag "${PRERELEASE_TAG}", got mode ${JSON.stringify(mode)} and tag ${JSON.stringify(tag)}`,
    );
  }
}

function checkLiterals(root: string, expected: string): void {
  const wrong = readVersionConstants(root).find((constant) => constant.version !== expected);
  if (wrong !== undefined) {
    throw new Error(`${wrong.file}: ${wrong.name} reads ${wrong.version}, expected ${expected}`);
  }
}

function checkReleaseStart(root: string): void {
  checkNeverCommits(root);
  checkPrereleaseMode(root);
  const majors = majorChangesets(root);
  if (majors.length > 0) {
    throw new Error(
      `a major changeset would leave the 0.1 line: ${majors.join(', ')}; write a breaking change as minor`,
    );
  }
  const version = readGroupVersion(root);
  if (version === BOOTSTRAP_SOURCE_VERSION) {
    throw new Error(
      `the group is still at ${version}: run node tools/scripts/release-version.ts ${BOOTSTRAP_FLAG} once first`,
    );
  }
  if (!ALPHA_VERSION_PATTERN.test(version)) {
    throw new Error(`the group version ${version} is off the 0.1.0-alpha.N line`);
  }
  checkLiterals(root, version);
}

/** One release run: preconditions, version runner, literal sync; returns the new group version. */
export const releaseVersion: (root: string, run?: VersionRunner) => string = (
  root,
  run = runChangesetVersion,
) => {
  checkReleaseStart(root);
  return restoringOnFailure(root, () => {
    run(root);
    const next = readGroupVersion(root);
    if (!ALPHA_VERSION_PATTERN.test(next)) {
      throw new Error(
        `changeset version produced ${next}, which is off the 0.1.0-alpha.N line; the tree is restored`,
      );
    }
    syncVersionConstants(root, next);
    return next;
  });
};

function checkBootstrapStart(root: string): readonly Member[] {
  checkPrereleaseMode(root);
  const consumed = markdownFiles(root, CONSUMED_DIR);
  if (consumed.length > 0) {
    throw new Error(
      `consumed changesets exist, so a release has already run: ${consumed.join(', ')}`,
    );
  }
  const group = members(root);
  const moved = group.find((member) => member.version !== BOOTSTRAP_SOURCE_VERSION);
  if (moved !== undefined) {
    throw new Error(
      `${moved.file}: ${moved.name} reads ${moved.version}, the bootstrap starts from ${BOOTSTRAP_SOURCE_VERSION}`,
    );
  }
  checkLiterals(root, BOOTSTRAP_SOURCE_VERSION);
  return group;
}

/** Writes `version` as the manifest's own version and leaves every other byte alone. */
function writeManifestVersion(root: string, file: string, version: string): void {
  const next = readText(root, file).replace(MANIFEST_VERSION, `$1${version}$2`);
  writeFileSync(path.join(root, file), next);
  if (readJson(root, file)['version'] !== version) {
    throw new Error(`${file}: the first "version" in the file is not the package version`);
  }
}

/** The one-time move from 0.1.0 to the first alpha version; returns the changed files. */
export const bootstrapAlpha: (root: string) => readonly string[] = (root) => {
  const group = checkBootstrapStart(root);
  return restoringOnFailure(root, () => {
    for (const member of group) writeManifestVersion(root, member.file, BOOTSTRAP_TARGET_VERSION);
    const sites = syncVersionConstants(root, BOOTSTRAP_TARGET_VERSION);
    return [...group.map((member) => member.file), ...sites];
  });
};

function runCommand(root: string, args: readonly string[]): number {
  const [flag, ...rest] = args;
  if (rest.length > 0 || (flag !== undefined && flag !== BOOTSTRAP_FLAG)) {
    console.error(`usage: node tools/scripts/release-version.ts [${BOOTSTRAP_FLAG}]`);
    return EXIT_USAGE;
  }
  try {
    const lines = flag === undefined ? [releaseVersion(root)] : bootstrapAlpha(root);
    console.log(lines.join('\n'));
    return EXIT_PASS;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return EXIT_FAILURE;
  }
}

// The real path: through a linked folder a plain comparison would skip the run and exit 0.
if (argv[1] !== undefined && realpathSync(argv[1]) === import.meta.filename) {
  process.exitCode = runCommand(path.resolve(import.meta.dirname, '../..'), argv.slice(2));
}
