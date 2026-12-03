/*
Feature: one version for every package, moved by changesets (tools/scripts/release-version.ts, .changeset; #398, DL-173, DL-180)
  As a maintainer of the workspace
  I want one command to move every @better-effect package, and every place that repeats its version, to the next alpha version
  So that no published package and no installed version literal drifts apart, and nothing leaves the 0.1 alpha line by accident

  The group is every package manifest under packages that is not private; all of them share one version on the
  0.1.0-alpha.N line. Four source files repeat that version as a literal: every entry of RELEASE_VERSIONS in
  packages/cli/src/deps.ts, CLI_VERSION in packages/cli/src/upgrade/run.ts, PLUGIN_VERSION in
  packages/lint/src/presets.ts and SCAFFOLD_VERSION in tools/scripts/new-package.ts. releaseVersion bumps the group
  through a version runner (the real one runs changeset version) and then rewrites the literals. bootstrapAlpha is
  the one-time step that moves the group from 0.1.0 to 0.1.0-alpha.0. Nothing commits, tags or publishes.

  @RV-01 @D-Q93 @D-Q102
  Scenario: [RV-01] the repository is configured for one fixed group in alpha prerelease mode (valid)
    Given .changeset/config.json and .changeset/pre.json of the repository
    When they are read as JSON
    Then the config has fixed [["@better-effect/*"]], commit false, access "public", baseBranch "main", format "oxfmt" and changelog "@changesets/cli/changelog"
    And pre.json has mode "pre" and tag "alpha"

  @RV-02 @D-Q102
  Scenario: [RV-02] every public package of the repository holds the same alpha version (valid)
    Given every package manifest under packages that is not private
    When their versions are read
    Then all are equal, the value matches 0.1.0-alpha.N, and readGroupVersion returns it

  @RV-03 @D-Q102
  Scenario: [RV-03] the real changeset version moves the whole group to the next alpha (valid)
    Given a temp copy of the workspace manifests and of the repository's changeset configuration, with formatting off
    And one new minor changeset for one package that describes a breaking change and has no migration note
    When the real changeset version command runs in the copy
    Then every public package moves from 0.1.0-alpha.N to 0.1.0-alpha.N+1
    And that package's CHANGELOG.md holds the summary
    And the changeset moved into .changeset/pre

  @RV-04 @D-Q93
  Scenario: [RV-04] a new package of the scope joins the group with no config change (valid)
    Given the same copy with one extra @better-effect package and one patch changeset for another package
    When the real changeset version command runs in the copy
    Then the extra package gets the same new version as the others and the config is unchanged

  @RV-05 @D-Q102
  Scenario: [RV-05] the repository has no pending major changeset (valid)
    Given the pending changesets of the repository
    When majorChangesets reads them
    Then it returns an empty list

  @RV-05 @D-Q102
  Scenario: [RV-05] a pending major changeset is named (invalid)
    Given a temp tree with a patch changeset whose comment says major, a README.md in .changeset and a changeset
      with a major entry among its packages
    When majorChangesets reads it
    Then it returns exactly that one file, for single, double or no quotes around the package name,
      and for the bump written bare, in double quotes, in single quotes or followed by a comment

  @RV-06 @D-Q93
  Scenario: [RV-06] packages with different versions have no group version (invalid)
    Given a temp tree where two public packages hold different versions
    When readGroupVersion runs
    Then it throws and the message names both packages

  @RV-06
  Scenario: [RV-06] a private package does not take part in the group version (valid)
    Given a temp tree where only a private package holds another version
    When readGroupVersion runs
    Then it returns the version of the public packages

  @RV-07
  Scenario: [RV-07] the sync rewrites every version literal and nothing else (valid)
    Given a temp copy of the four literal sites at an old version, with other text that spells the same version
    When syncVersionConstants runs with a new version
    Then every RELEASE_VERSIONS entry, CLI_VERSION, PLUGIN_VERSION and SCAFFOLD_VERSION hold the new version
    And every other byte of those files is unchanged and the four files are returned as changed

  @RV-08
  Scenario: [RV-08] the literals of the repository equal the group version (valid)
    Given the four literal sites of the repository
    When they are read
    Then every literal equals the group version

  @RV-09
  Scenario: [RV-09] a literal site without its constant stops the sync before any write (exceptional)
    Given a temp copy of the literal sites where one file lacks its constant, or is missing
    When syncVersionConstants runs with a new version
    Then it throws, the message names that file, and no file changes

  @RV-10 @D-Q102
  Scenario: [RV-10] a release run bumps the group once and then the literals (valid)
    Given a temp tree with commit false, alpha prerelease mode, a pending patch, one group version on the alpha line and equal literals
    When releaseVersion runs with a runner that moves the group to the next alpha
    Then the runner was called once with the tree, the new version is returned and every literal holds it

  @RV-10
  Scenario: [RV-10] a release run without a runner argument runs the real changeset version (valid)
    Given a temp copy of the workspace manifests, the changeset configuration and the literal sites, with one pending patch
    When releaseVersion runs with no runner
    Then the next alpha version is returned, every public package and every literal hold it
    And the changeset moved into .changeset/pre

  @RV-10 @D-Q102
  Scenario: [RV-10] a release run refuses an unmet precondition before the runner (invalid)
    Given that tree with one precondition broken: no config.json, a config.json that is not JSON, commit true, commit absent,
      no pre.json, another prerelease mode, another tag, a pending major written bare or in quotes, differing group versions,
      everything at 0.1.0 with a pending patch, a group at 0.1.1-alpha.0 or at 0.2.0, a literal missing,
      or a literal that differs from the group version
    When releaseVersion runs
    Then it throws with a message that names the reason, the runner is never called and every file keeps its bytes
    And for commit true or absent the message reads ".changeset/config.json: commit must be false, got <value>; release:version never commits"
    And for the group at 0.1.0 the message names --bootstrap-alpha

  @RV-11
  Scenario: [RV-11] the root manifest wires changesets (valid)
    Given the root package.json
    When it is read
    Then the script changeset is "changeset", the script release:version is "node tools/scripts/release-version.ts"
    And @changesets/cli is a dev dependency and the installed version is 3.1.0

  @RV-12 @D-Q102
  Scenario: [RV-12] the bootstrap moves the group to 0.1.0-alpha.0 and the next release gives alpha.1 (valid)
    Given a temp copy of the workspace with every group manifest and literal at 0.1.0, in alpha prerelease mode,
      with one pending patch changeset
    When bootstrapAlpha runs
    Then every public package manifest and every literal read 0.1.0-alpha.0, those files are returned as changed
    And no other file changes, the root manifest and the pending changeset included
    And the real changeset version then moves the group to 0.1.0-alpha.1

  @RV-13
  Scenario: [RV-13] the bootstrap refuses a tree it was not made for (invalid)
    Given a temp tree with no pre.json, another prerelease mode, another tag, one manifest not at 0.1.0,
      a consumed changeset in .changeset/pre, a literal missing, a literal not at 0.1.0,
      or a tree the bootstrap has already moved
    When bootstrapAlpha runs
    Then it throws with a message that names the reason and every file keeps its bytes

  @RV-14
  Scenario: [RV-14] a release run that fails after the runner started restores the tree (exceptional)
    Given a tree that meets every precondition and holds an uncommitted edit in a literal file
    When the runner changes manifests, writes changelogs and moves a changeset into .changeset/pre, and then throws,
      or returns after removing a literal so that the sync fails, or returns after moving only some packages
    Then releaseVersion throws and the tree is byte for byte what it was: created files and folders gone,
      the moved changeset back, the uncommitted edit kept and no literal changed

  @RV-14 @D-Q102
  Scenario: [RV-14] a runner that leaves the alpha line is refused and undone (exceptional)
    Given a tree that meets every precondition
    When the runner moves the whole group to 0.1.1-alpha.0 and consumes the changeset
    Then releaseVersion throws "changeset version produced 0.1.1-alpha.0, which is off the 0.1.0-alpha.N line; the tree is restored"
    And the tree is byte for byte what it was before the call

  @RV-15 @D-Q102
  Scenario: [RV-15] [regression] a major bump on one indented line below its package is named (invalid)
    Given a changeset whose major stands alone on an indented line below its package,
      written bare, in double quotes, in single quotes or after a comment line
    When majorChangesets reads it
    Then it returns exactly that file

  @RV-16 @D-Q102
  Scenario: [RV-16] [regression] front matter that cannot be judged line by line stops the run (invalid)
    Given a changeset that spells major as a flow map, a block scalar, an anchor with an alias, a tag, an escape,
      a question mark key or an indented map, or that has text before its first fence
    When majorChangesets reads it
    Then it throws and the message names the file

  @RV-17
  Scenario: [RV-17] [regression] an empty front matter declares nothing (valid)
    Given a changeset with an empty front matter
    When majorChangesets reads it
    Then it returns an empty list

  @RV-18
  Scenario: [RV-18] [regression] a path whose bytes did not change is not written by the restore (exceptional)
    Given a tree that meets every precondition, with one literal file that is read-only, dated in the past
      and left unchanged
    When releaseVersion runs with a runner that changes other files and throws
    Then it throws the runner's own error, every path has its bytes again
    And the read-only file keeps its date

  @RV-19
  Scenario: [RV-19] [regression] a path that cannot be restored is named and the others are still restored (exceptional)
    Given a tree that meets every precondition
    When releaseVersion runs with a runner that replaces one literal file with a folder,
      changes the literal files listed after it and throws
    Then the error names that file and its cause is the runner's error
    And the later files have their bytes again

  @RV-20
  Scenario: [RV-20] [regression] an import from a process whose first argument is no file runs nothing (valid)
    Given a copy of the script in a temp tree
    When a Node process with experimental-feature warnings off reads from standard input, or evaluates code with a
      missing path as its first argument, and imports the copy
    Then it exits 0 and both its standard output and its standard error are empty

  @RV-21
  Scenario: [RV-21] [regression] a direct start with an unknown argument is a usage error (invalid)
    Given a copy of the script in a temp tree and a linked folder that leads to it
    When the copy is started with an unknown argument by its own path and through the linked folder
    Then each start exits 2 and prints the usage line

Unit tests are generated from this BDD description.
*/
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from '@rstest/core';
import { renderPackage } from '../new-package.ts';
import {
  bootstrapAlpha,
  majorChangesets,
  readGroupVersion,
  readVersionConstants,
  releaseVersion,
  syncVersionConstants,
} from '../release-version.ts';
import type { VersionRunner } from '../release-version.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHANGESET_BIN = path.join(REPO_ROOT, 'node_modules/@changesets/cli/bin.js');
const ALPHA_LINE = /^0\.1\.0-alpha\.(\d+)$/;
const SCRIPT = 'tools/scripts/release-version.ts';
const USAGE = 'usage: node tools/scripts/release-version.ts';
const MAJOR_FILE = '.changeset/big-owl.md';
const PAST = new Date('2000-01-02T03:04:05Z');
const READ_ONLY = 0o444;
const COMMAND_TIMEOUT_MS = 30_000;
/** Node 24.0 to 24.2 warn on standard error when they strip types; that is not the script's output. */
const QUIET_LOADER = '--disable-warning=ExperimentalWarning';

const DEPS = 'packages/cli/src/deps.ts';
const RUN = 'packages/cli/src/upgrade/run.ts';
const PRESETS = 'packages/lint/src/presets.ts';
const SCAFFOLD = 'tools/scripts/new-package.ts';
const SITES: readonly string[] = [DEPS, RUN, PRESETS, SCAFFOLD];

const CONFIG = '.changeset/config.json';
const PRE = '.changeset/pre.json';
const PENDING = '.changeset/quiet-dogs.md';
const CONSUMED = '.changeset/pre/quiet-dogs.md';

const OLD = '0.1.0-alpha.3';
const NEXT = '0.1.0-alpha.4';

const VALID_CONFIG = {
  changelog: '@changesets/cli/changelog',
  commit: false,
  fixed: [['@better-effect/*']],
  access: 'public',
  baseBranch: 'main',
  format: 'oxfmt',
};

type Files = Readonly<Record<string, string | null>>;

interface Manifest {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function changeset(bumps: string, summary: string): string {
  return `---\n${bumps}\n---\n\n${summary}\n`;
}

const PATCH = changeset("'@better-effect/core': patch", 'A fix.');

function tempDir(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'release-version-')));
  tempDirs.push(dir);
  return dir;
}

function write(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

function read(root: string, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

function readObject(root: string, file: string): Readonly<Record<string, unknown>> {
  return JSON.parse(read(root, file)) as Readonly<Record<string, unknown>>;
}

function makeTree(files: Files): string {
  const root = tempDir();
  for (const [file, content] of Object.entries(files)) {
    if (content !== null) {
      write(root, file, content);
    }
  }
  return root;
}

/** Every folder and file under `root`, files with their bytes. */
function snapshot(root: string, dir = ''): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      out[`${file}/`] = '';
      Object.assign(out, snapshot(root, file));
    } else {
      out[file] = readFileSync(path.join(root, file), 'base64');
    }
  }
  return out;
}

function relativeSorted(root: string, files: readonly string[]): readonly string[] {
  return files.map((file) => path.relative(root, path.resolve(root, file))).sort();
}

function manifestFiles(root: string): readonly string[] {
  return readdirSync(path.join(root, 'packages'))
    .map((name) => `packages/${name}/package.json`)
    .filter((file) => existsSync(path.join(root, file)));
}

function publicManifests(root: string): readonly Manifest[] {
  return manifestFiles(root).flatMap((file) => {
    const manifest = readObject(root, file);
    return manifest['private'] === true
      ? []
      : [{ file, name: String(manifest['name']), version: String(manifest['version']) }];
  });
}

function publicVersions(root: string): readonly string[] {
  return [...new Set(publicManifests(root).map((manifest) => manifest.version))];
}

function singleVersion(root: string): string {
  const versions = publicVersions(root);
  expect(versions).toHaveLength(1);
  return String(versions[0]);
}

function nextAlpha(version: string): string {
  expect(version).toMatch(ALPHA_LINE);
  return `0.1.0-alpha.${String(Number(ALPHA_LINE.exec(version)?.[1]) + 1)}`;
}

/** The literal values as they are spelled in the four sources, read without the script under test. */
function spelledLiterals(root: string): readonly string[] {
  const deps = read(root, DEPS);
  const start = deps.indexOf('const RELEASE_VERSIONS');
  expect(start).toBeGreaterThanOrEqual(0);
  const block = deps.slice(start, deps.indexOf('};', start));
  const releases = [...block.matchAll(/': '([^']+)'/g)].map((match) => String(match[1]));
  expect(releases.length).toBeGreaterThan(0);
  const single = (file: string, name: string): string =>
    String(new RegExp(`const ${name} = '([^']+)'`).exec(read(root, file))?.[1]);
  return [
    ...releases,
    single(RUN, 'CLI_VERSION'),
    single(PRESETS, 'PLUGIN_VERSION'),
    single(SCAFFOLD, 'SCAFFOLD_VERSION'),
  ];
}

/** Small copies of the four literal sites; `decoy` is spelled in places the sync must not touch. */
function literalSites(version: string, decoy: string): Readonly<Record<string, string>> {
  return {
    [DEPS]: [
      `// Added in ${decoy}; this comment is not a literal.`,
      'export const RELEASE_VERSIONS: Readonly<Record<string, string>> = {',
      `  '@better-effect/core': '${version}',`,
      `  '@better-effect/wire': '${version}',`,
      `  '@better-effect/kit': '${version}',`,
      '};',
      '',
      `export const OLDEST_SUPPORTED = '${decoy}';`,
      '',
    ].join('\n'),
    [RUN]: [
      '/** Version of this CLI as written into reports. */',
      `export const CLI_VERSION = '${version}';`,
      '',
      `export const REPORT_FORMAT = '${decoy}';`,
      '',
    ].join('\n'),
    [PRESETS]: [
      "export const PLUGIN_PREFIX = '@better-effect';",
      '',
      `const PLUGIN_VERSION = '${version}';`,
      `export const meta = { name: PLUGIN_PREFIX, version: PLUGIN_VERSION, since: '${decoy}' };`,
      '',
    ].join('\n'),
    [SCAFFOLD]: [
      `const SCAFFOLD_VERSION = '${version}';`,
      '',
      `export const manifest = { version: SCAFFOLD_VERSION, schema: '${decoy}' };`,
      '',
    ].join('\n'),
  };
}

function packageManifest(name: string, version: string): string {
  return json({ name: `@better-effect/${name}`, version });
}

/** A small workspace that meets every precondition of a release run at `version`. */
function releaseTree(version: string, overrides: Files = {}): Files {
  return {
    'package.json': json({ name: 'better-effect', version: '0.1.0', private: true }),
    'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
    [CONFIG]: json(VALID_CONFIG),
    [PRE]: json({ mode: 'pre', tag: 'alpha' }),
    [PENDING]: PATCH,
    'packages/core/package.json': packageManifest('core', version),
    'packages/core/CHANGELOG.md': '# @better-effect/core\n',
    'packages/wire/package.json': packageManifest('wire', version),
    'packages/internal/package.json': json({
      name: '@better-effect/internal',
      private: true,
      version: '9.9.9',
    }),
    ...literalSites(version, OLD),
    ...overrides,
  };
}

function setGroup(root: string, version: string): void {
  write(root, 'packages/core/package.json', packageManifest('core', version));
  write(root, 'packages/wire/package.json', packageManifest('wire', version));
}

/** What a real run does to the tree: new versions, changelogs and the consumed changeset. */
function consume(root: string, version: string): void {
  setGroup(root, version);
  write(root, 'packages/core/CHANGELOG.md', `# @better-effect/core\n\n## ${version}\n`);
  write(root, 'packages/wire/CHANGELOG.md', `# @better-effect/wire\n\n## ${version}\n`);
  mkdirSync(path.dirname(path.join(root, CONSUMED)), { recursive: true });
  renameSync(path.join(root, PENDING), path.join(root, CONSUMED));
}

function errorOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('expected the call to throw');
}

function copyFromRepo(root: string, file: string): void {
  expect(existsSync(path.join(REPO_ROOT, file))).toBe(true);
  write(root, file, read(REPO_ROOT, file));
}

/** The workspace manifests and the changeset configuration; no pending or consumed changeset. */
function copyWorkspace(): string {
  const root = tempDir();
  for (const file of ['pnpm-workspace.yaml', 'package.json', PRE, ...manifestFiles(REPO_ROOT)]) {
    copyFromRepo(root, file);
  }
  copyFromRepo(root, CONFIG);
  write(root, CONFIG, json({ ...readObject(root, CONFIG), format: false }));
  return root;
}

function runRealChangesetVersion(root: string): void {
  execFileSync(process.execPath, [CHANGESET_BIN, 'version'], {
    cwd: root,
    env: { ...process.env, CI: '1' },
    stdio: 'pipe',
  });
}

describe('release-versions: the repository', () => {
  it('[RV-01] is configured for one fixed group in alpha prerelease mode', () => {
    expect(readObject(REPO_ROOT, CONFIG)).toMatchObject(VALID_CONFIG);
    expect(readObject(REPO_ROOT, PRE)).toMatchObject({ mode: 'pre', tag: 'alpha' });
  });

  it('[RV-02] holds one alpha version in every public package', () => {
    const version = singleVersion(REPO_ROOT);
    expect(version).toMatch(ALPHA_LINE);
    expect(readGroupVersion(REPO_ROOT)).toBe(version);
  });

  it('[RV-05] has no pending major changeset', () => {
    expect(majorChangesets(REPO_ROOT)).toEqual([]);
  });

  it('[RV-08] spells the group version in every literal', () => {
    const version = readGroupVersion(REPO_ROOT);
    const constants = readVersionConstants(REPO_ROOT);
    expect(relativeSorted(REPO_ROOT, [...new Set(constants.map((entry) => entry.file))])).toEqual(
      [...SITES].sort(),
    );
    expect(constants.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['CLI_VERSION', 'PLUGIN_VERSION', 'SCAFFOLD_VERSION']),
    );
    expect([...new Set(constants.map((entry) => entry.version))]).toEqual([version]);
    expect([...new Set(spelledLiterals(REPO_ROOT))]).toEqual([version]);
    const scaffolded = renderPackage({
      name: 'probe',
      kind: 'package',
      peers: [],
      description: 'probe',
    }).find((file) => file.path === 'packages/probe/package.json');
    expect(JSON.parse(String(scaffolded?.content))).toMatchObject({ version });
  });

  it('[RV-11] wires changesets in the root manifest', () => {
    const root = readObject(REPO_ROOT, 'package.json');
    expect(root['scripts']).toMatchObject({
      changeset: 'changeset',
      'release:version': 'node tools/scripts/release-version.ts',
    });
    expect(Object.keys(root['devDependencies'] as Readonly<Record<string, string>>)).toContain(
      '@changesets/cli',
    );
    expect(readObject(REPO_ROOT, 'node_modules/@changesets/cli/package.json')['version']).toBe(
      '3.1.0',
    );
  });
});

describe('release-versions: the real changeset version', () => {
  it('[RV-03] moves the whole group to the next alpha', () => {
    const root = copyWorkspace();
    const expected = nextAlpha(singleVersion(root));
    const summary = 'Breaking: `retry` is renamed to `attempt`.';
    write(root, '.changeset/rename-option.md', changeset("'@better-effect/core': minor", summary));
    runRealChangesetVersion(root);
    expect(singleVersion(root)).toBe(expected);
    expect(read(root, 'packages/core/CHANGELOG.md')).toContain(summary);
    expect(existsSync(path.join(root, '.changeset/pre/rename-option.md'))).toBe(true);
    expect(existsSync(path.join(root, '.changeset/rename-option.md'))).toBe(false);
  });

  it('[RV-04] takes a new package of the scope into the group without a config change', () => {
    const root = copyWorkspace();
    const before = singleVersion(root);
    const expected = nextAlpha(before);
    write(root, 'packages/extra/package.json', packageManifest('extra', before));
    write(root, PENDING, PATCH);
    const config = read(root, CONFIG);
    runRealChangesetVersion(root);
    expect(readObject(root, 'packages/extra/package.json')['version']).toBe(expected);
    expect(singleVersion(root)).toBe(expected);
    expect(read(root, CONFIG)).toBe(config);
  });

  it('[RV-12] gives alpha.1 after the bootstrap moved the group to alpha.0', () => {
    const root = copyWorkspace();
    const current = singleVersion(root);
    const members = publicManifests(root).map((manifest) => manifest.file);
    for (const file of members) {
      write(root, file, read(root, file).replace(`"version": "${current}"`, '"version": "0.1.0"'));
    }
    for (const file of SITES) {
      write(root, file, read(REPO_ROOT, file).replaceAll(`'${current}'`, "'0.1.0'"));
    }
    write(root, PENDING, PATCH);
    const before = snapshot(root);
    const changed = bootstrapAlpha(root);
    const after = snapshot(root);
    const expected = [...members, ...SITES].sort();
    expect(relativeSorted(root, changed)).toEqual(expected);
    expect(
      Object.keys({ ...before, ...after })
        .filter((file) => before[file] !== after[file])
        .sort(),
    ).toEqual(expected);
    expect(publicVersions(root)).toEqual(['0.1.0-alpha.0']);
    expect([...new Set(spelledLiterals(root))]).toEqual(['0.1.0-alpha.0']);
    runRealChangesetVersion(root);
    expect(publicVersions(root)).toEqual(['0.1.0-alpha.1']);
  });
});

describe('release-versions: reading', () => {
  const spellings: readonly (readonly [string, string])[] = [
    ['single quotes around the package', "'@better-effect/wire': major"],
    ['double quotes around the package', '"@better-effect/wire": major'],
    ['no quotes', 'plain-package: major'],
    ['a double-quoted bump', `'@better-effect/wire': "major"`],
    ['a single-quoted bump', "'@better-effect/wire': 'major'"],
    ['a bump followed by a comment', "'@better-effect/wire': major # breaking"],
  ];
  for (const [label, entry] of spellings) {
    it(`[RV-05] names the changeset with a major entry written with ${label}`, () => {
      const root = makeTree({
        [CONFIG]: json(VALID_CONFIG),
        '.changeset/README.md': changeset("'@better-effect/core': major", 'Documentation only.'),
        '.changeset/small-cat.md': changeset(
          "'@better-effect/core': patch # not a major",
          'Not a major: major.',
        ),
        '.changeset/big-owl.md': changeset(`'@better-effect/core': patch\n${entry}`, 'Large.'),
      });
      const found = majorChangesets(root);
      expect(found).toHaveLength(1);
      expect(path.basename(String(found[0]))).toBe('big-owl.md');
    });
  }

  it('[RV-06] throws for differing versions and names the packages', () => {
    const root = makeTree({
      'packages/core/package.json': packageManifest('core', '0.1.0-alpha.1'),
      'packages/wire/package.json': packageManifest('wire', '0.1.0-alpha.2'),
    });
    const message = errorOf(() => readGroupVersion(root));
    expect(message).toContain('@better-effect/core');
    expect(message).toContain('@better-effect/wire');
  });

  it('[RV-06] ignores a private package', () => {
    expect(readGroupVersion(makeTree(releaseTree(OLD)))).toBe(OLD);
  });
});

describe('release-versions: the literal sync', () => {
  it('[RV-07] rewrites every literal and nothing else', () => {
    const root = makeTree(literalSites(OLD, OLD));
    const changed = syncVersionConstants(root, NEXT);
    expect(relativeSorted(root, changed)).toEqual([...SITES].sort());
    for (const [file, content] of Object.entries(literalSites(NEXT, OLD))) {
      expect(read(root, file)).toBe(content);
    }
  });

  const constants: readonly (readonly [string, string])[] = [
    [DEPS, 'RELEASE_VERSIONS'],
    [RUN, 'CLI_VERSION'],
    [PRESETS, 'PLUGIN_VERSION'],
    [SCAFFOLD, 'SCAFFOLD_VERSION'],
  ];
  for (const [file, name] of constants) {
    it(`[RV-09] writes nothing when ${name} is gone from its file`, () => {
      const sites = literalSites(OLD, OLD);
      const root = makeTree({ ...sites, [file]: String(sites[file]).replaceAll(name, 'MOVED') });
      const before = snapshot(root);
      expect(errorOf(() => syncVersionConstants(root, NEXT))).toContain(path.basename(file));
      expect(snapshot(root)).toEqual(before);
    });

    it(`[RV-09] writes nothing when the file of ${name} is missing`, () => {
      const root = makeTree({ ...literalSites(OLD, OLD), [file]: null });
      const before = snapshot(root);
      expect(errorOf(() => syncVersionConstants(root, NEXT))).toContain(path.basename(file));
      expect(snapshot(root)).toEqual(before);
    });
  }
});

interface Refusal {
  readonly label: string;
  readonly files: Files;
  readonly reason: RegExp;
}

function withoutCommit(): string {
  const entries = Object.entries(VALID_CONFIG).filter(([key]) => key !== 'commit');
  return json(Object.fromEntries(entries));
}

function siteWithout(version: string, file: string, name: string): Files {
  return { [file]: String(literalSites(version, OLD)[file]).replaceAll(name, 'MOVED') };
}

describe('release-versions: a release run', () => {
  it('[RV-10] calls the runner once and then moves the literals', () => {
    const root = makeTree(releaseTree(OLD));
    const calls: string[] = [];
    const result = releaseVersion(root, (cwd) => {
      calls.push(path.resolve(cwd));
      consume(cwd, NEXT);
    });
    expect(calls).toEqual([root]);
    expect(result).toBe(NEXT);
    for (const [file, content] of Object.entries(literalSites(NEXT, OLD))) {
      expect(read(root, file)).toBe(content);
    }
    expect(existsSync(path.join(root, CONSUMED))).toBe(true);
  });

  it('[RV-10] runs the real changeset version when no runner is given', () => {
    const root = copyWorkspace();
    for (const file of SITES) {
      copyFromRepo(root, file);
    }
    symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
    write(root, PENDING, PATCH);
    const expected = nextAlpha(singleVersion(root));
    expect(releaseVersion(root)).toBe(expected);
    expect(publicVersions(root)).toEqual([expected]);
    expect([...new Set(spelledLiterals(root))]).toEqual([expected]);
    expect(existsSync(path.join(root, CONSUMED))).toBe(true);
  });

  const refusals: readonly Refusal[] = [
    {
      label: 'no config.json',
      files: releaseTree(OLD, { [CONFIG]: null }),
      reason: /config\.json/,
    },
    {
      label: 'a config.json that is not JSON',
      files: releaseTree(OLD, { [CONFIG]: '{ "commit": false,' }),
      reason: /config\.json/,
    },
    {
      label: 'commit true',
      files: releaseTree(OLD, { [CONFIG]: json({ ...VALID_CONFIG, commit: true }) }),
      reason:
        /\.changeset\/config\.json: commit must be false, got true; release:version never commits/,
    },
    {
      label: 'commit absent',
      files: releaseTree(OLD, { [CONFIG]: withoutCommit() }),
      reason:
        /\.changeset\/config\.json: commit must be false, got .+; release:version never commits/,
    },
    { label: 'no pre.json', files: releaseTree(OLD, { [PRE]: null }), reason: /pre/i },
    {
      label: 'another prerelease mode',
      files: releaseTree(OLD, { [PRE]: json({ mode: 'exit', tag: 'alpha' }) }),
      reason: /pre/i,
    },
    {
      label: 'another tag',
      files: releaseTree(OLD, { [PRE]: json({ mode: 'pre', tag: 'beta' }) }),
      reason: /alpha|beta/,
    },
    {
      label: 'a pending major',
      files: releaseTree(OLD, {
        '.changeset/big-owl.md': changeset("'@better-effect/core': major", 'Large.'),
      }),
      reason: /big-owl/,
    },
    {
      label: 'a pending major written as a quoted value',
      files: releaseTree(OLD, {
        '.changeset/big-elk.md': changeset(`'@better-effect/core': "major"`, 'Large.'),
      }),
      reason: /big-elk/,
    },
    {
      label: 'differing group versions',
      files: releaseTree(OLD, { 'packages/wire/package.json': packageManifest('wire', NEXT) }),
      reason: /@better-effect\/wire/,
    },
    { label: 'everything at 0.1.0', files: releaseTree('0.1.0'), reason: /--bootstrap-alpha/ },
    {
      label: 'a group at 0.1.1-alpha.0',
      files: releaseTree('0.1.1-alpha.0'),
      reason: /0\.1\.1-alpha\.0/,
    },
    { label: 'a group at 0.2.0', files: releaseTree('0.2.0'), reason: /0\.2\.0/ },
    {
      label: 'a missing literal',
      files: releaseTree(OLD, siteWithout(OLD, RUN, 'CLI_VERSION')),
      reason: /run\.ts|CLI_VERSION/,
    },
    {
      label: 'a literal that differs',
      files: releaseTree(OLD, { [PRESETS]: String(literalSites(NEXT, OLD)[PRESETS]) }),
      reason: /presets\.ts|PLUGIN_VERSION/,
    },
    {
      label: 'one RELEASE_VERSIONS entry that differs',
      files: releaseTree(OLD, {
        [DEPS]: String(literalSites(OLD, OLD)[DEPS]).replace(
          `'@better-effect/kit': '${OLD}'`,
          `'@better-effect/kit': '${NEXT}'`,
        ),
      }),
      reason: /deps\.ts|RELEASE_VERSIONS/,
    },
  ];
  for (const refusal of refusals) {
    it(`[RV-10] refuses ${refusal.label} before the runner`, () => {
      const root = makeTree(refusal.files);
      const before = snapshot(root);
      let calls = 0;
      const message = errorOf(() =>
        releaseVersion(root, () => {
          calls += 1;
        }),
      );
      expect(message).toMatch(refusal.reason);
      expect(calls).toBe(0);
      expect(snapshot(root)).toEqual(before);
    });
  }

  const failures: readonly (readonly [string, VersionRunner, RegExp])[] = [
    [
      'the runner throws midway',
      (root) => {
        consume(root, NEXT);
        throw new Error('runner exploded');
      },
      /runner exploded/,
    ],
    [
      'the literal sync fails afterwards',
      (root) => {
        consume(root, NEXT);
        write(root, RUN, 'export const MOVED = 1;\n');
      },
      /run\.ts|CLI_VERSION/,
    ],
    [
      'the runner moves only some packages',
      (root) => {
        consume(root, NEXT);
        write(root, 'packages/wire/package.json', packageManifest('wire', OLD));
      },
      /@better-effect\/wire/,
    ],
    [
      'the runner leaves the alpha line',
      (root) => {
        consume(root, '0.1.1-alpha.0');
      },
      /changeset version produced 0\.1\.1-alpha\.0, which is off the 0\.1\.0-alpha\.N line; the tree is restored/,
    ],
  ];
  for (const [label, runner, reason] of failures) {
    it(`[RV-14] restores the tree byte for byte when ${label}`, () => {
      const edited = `// uncommitted edit\n${String(literalSites(OLD, OLD)[DEPS])}`;
      const root = makeTree(releaseTree(OLD, { [DEPS]: edited }));
      const before = snapshot(root);
      expect(errorOf(() => releaseVersion(root, runner))).toMatch(reason);
      expect(snapshot(root)).toEqual(before);
    });
  }
});

describe('release-versions: the bootstrap', () => {
  const base = (overrides: Files = {}): Files => releaseTree('0.1.0', overrides);
  const refusals: readonly Refusal[] = [
    { label: 'no pre.json', files: base({ [PRE]: null }), reason: /pre/i },
    {
      label: 'another prerelease mode',
      files: base({ [PRE]: json({ mode: 'exit', tag: 'alpha' }) }),
      reason: /pre/i,
    },
    {
      label: 'another tag',
      files: base({ [PRE]: json({ mode: 'pre', tag: 'beta' }) }),
      reason: /alpha|beta/,
    },
    {
      label: 'one manifest at another version',
      files: base({ 'packages/wire/package.json': packageManifest('wire', '0.1.1') }),
      reason: /wire/,
    },
    {
      label: 'a consumed changeset',
      files: base({ '.changeset/pre/old-fox.md': PATCH }),
      reason: /old-fox|\.changeset\/pre|consumed/,
    },
    {
      label: 'a missing literal',
      files: base(siteWithout('0.1.0', RUN, 'CLI_VERSION')),
      reason: /run\.ts|CLI_VERSION/,
    },
    {
      label: 'a literal that is not 0.1.0',
      files: base({ [PRESETS]: String(literalSites('0.0.9', OLD)[PRESETS]) }),
      reason: /presets\.ts|PLUGIN_VERSION/,
    },
  ];
  for (const refusal of refusals) {
    it(`[RV-13] refuses ${refusal.label} and writes nothing`, () => {
      const root = makeTree(refusal.files);
      const before = snapshot(root);
      expect(errorOf(() => bootstrapAlpha(root))).toMatch(refusal.reason);
      expect(snapshot(root)).toEqual(before);
    });
  }

  it('[RV-13] refuses a second run and writes nothing', () => {
    const root = makeTree(base());
    bootstrapAlpha(root);
    const before = snapshot(root);
    expect(errorOf(() => bootstrapAlpha(root))).toMatch(/0\.1\.0/);
    expect(snapshot(root)).toEqual(before);
  });
});

/** The value `action` throws, whatever it is. */
function caughtFrom(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

/** A temp tree that holds nothing but a copy of the script, so a broken guard releases nothing. */
function scriptCopy(): string {
  const root = makeTree({ 'package.json': json({ type: 'module' }) });
  mkdirSync(path.join(root, path.dirname(SCRIPT)), { recursive: true });
  copyFileSync(path.join(REPO_ROOT, SCRIPT), path.join(root, SCRIPT));
  return root;
}

function runNode(root: string, args: readonly string[], input = '') {
  return spawnSync(process.execPath, args, {
    cwd: root,
    input,
    encoding: 'utf8',
    timeout: COMMAND_TIMEOUT_MS,
  });
}

describe('release-versions: bump forms', () => {
  const indented: readonly (readonly [string, string])[] = [
    ['bare', '  major'],
    ['in double quotes', '  "major"'],
    ['in single quotes', "  'major'"],
    ['after a comment line', '  # why\n  major'],
  ];
  for (const [label, bump] of indented) {
    it(`[RV-15] [regression] names a major written ${label} on an indented line`, () => {
      const bumps = `'@better-effect/wire':\n${bump}`;
      const root = makeTree({ [MAJOR_FILE]: changeset(bumps, 'Large.') });
      expect(majorChangesets(root)).toEqual([MAJOR_FILE]);
    });
  }

  const major = (bumps: string): string => changeset(bumps, 'Large.');
  const unjudged: readonly (readonly [string, string])[] = [
    ['a flow map', major("{'@better-effect/core': major}")],
    ['a block scalar', major("'@better-effect/core': |-\n  major")],
    [
      'an anchor with an alias',
      major("'@better-effect/core': &bump major\n'@better-effect/wire': *bump"),
    ],
    ['a tag', major("'@better-effect/core': !!str major")],
    ['an escape', major(String.raw`'@better-effect/core': "maj\x6Fr"`)],
    ['a question mark key', major("? '@better-effect/core'\n: major")],
    ['an indented map', major("  '@better-effect/core': major\n  '@better-effect/wire': major")],
    ['text before the first fence', `A note.\n${major("'@better-effect/core': major")}`],
  ];
  for (const [label, content] of unjudged) {
    it(`[RV-16] [regression] stops on ${label} and names the file`, () => {
      const root = makeTree({ [MAJOR_FILE]: content });
      expect(errorOf(() => majorChangesets(root))).toContain(MAJOR_FILE);
    });
  }

  it('[RV-17] [regression] reads an empty front matter as no release', () => {
    const root = makeTree({ [MAJOR_FILE]: '---\n---\n\nNothing to release.\n' });
    expect(majorChangesets(root)).toEqual([]);
  });
});

describe('release-versions: the restore', () => {
  it('[RV-18] [regression] does not write a path whose bytes did not change', () => {
    const root = makeTree(releaseTree(OLD));
    const unchanged = path.join(root, DEPS);
    chmodSync(unchanged, READ_ONLY);
    utimesSync(unchanged, PAST, PAST);
    const before = snapshot(root);
    const failure = new Error('runner exploded');
    const caught = caughtFrom(() =>
      releaseVersion(root, () => {
        consume(root, NEXT);
        throw failure;
      }),
    );
    expect(caught).toBe(failure);
    expect(snapshot(root)).toEqual(before);
    expect(statSync(unchanged).mtimeMs).toBe(PAST.getTime());
  });

  it('[RV-19] [regression] names a path it cannot restore and still restores the later ones', () => {
    const root = makeTree(releaseTree(OLD));
    const failure = new Error('runner exploded');
    const caught = caughtFrom(() =>
      releaseVersion(root, () => {
        rmSync(path.join(root, RUN));
        write(root, `${RUN}/occupied.txt`, 'a folder now\n');
        write(root, PRESETS, 'export const overwritten = 1;\n');
        write(root, SCAFFOLD, 'export const overwritten = 2;\n');
        throw failure;
      }),
    );
    expect(caught).toBeInstanceOf(AggregateError);
    expect(caught instanceof Error ? caught.message : '').toContain(RUN);
    expect(caught instanceof Error ? caught.cause : undefined).toBe(failure);
    const sites = literalSites(OLD, OLD);
    expect(read(root, PRESETS)).toBe(sites[PRESETS]);
    expect(read(root, SCAFFOLD)).toBe(sites[SCAFFOLD]);
  });
});

describe('release-versions: how the script starts', () => {
  const imports = (root: string): string =>
    `await import(${JSON.stringify(pathToFileURL(path.join(root, SCRIPT)).href)});`;
  const starts: readonly (readonly [string, (root: string) => ReturnType<typeof runNode>])[] = [
    [
      'standard input',
      (root) => runNode(root, [QUIET_LOADER, '--input-type=module', '-'], imports(root)),
    ],
    [
      'eval mode with a missing path',
      (root) => {
        const missing = path.join(root, 'missing');
        return runNode(root, [QUIET_LOADER, '--input-type=module', '-e', imports(root), missing]);
      },
    ],
  ];
  for (const [label, start] of starts) {
    it(`[RV-20] [regression] runs nothing when imported from ${label}`, () => {
      const result = start(scriptCopy());
      expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({
        status: 0,
        stdout: '',
        stderr: '',
      });
    });
  }

  it('[RV-21] [regression] reports an unknown argument by its own path and through a link', () => {
    const root = scriptCopy();
    symlinkSync(path.join(root, path.dirname(SCRIPT)), path.join(root, 'linked'), 'dir');
    for (const script of [SCRIPT, path.join('linked', path.basename(SCRIPT))]) {
      const result = runNode(root, [path.join(root, script), '--nope']);
      expect({ script, status: result.status }).toEqual({ script, status: 2 });
      expect(result.stderr).toContain(USAGE);
    }
  });
});
