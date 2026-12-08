import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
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
import { settleSync, unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { renderPackage } from '../new-package.ts';
import {
  bootstrapAlpha,
  majorChangesets,
  readGroupVersion,
  readVersionConstants,
  releaseVersion,
  syncVersionConstants,
} from '../../../packages/tools/release-version/src/index.ts';
import type { VersionRunner } from '../../../packages/tools/release-version/src/index.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHANGESET_BIN = path.join(REPO_ROOT, 'node_modules/@changesets/cli/bin.js');
const ALPHA_LINE = /^0\.1\.0-alpha\.(\d+)$/;
const TOOL = 'packages/tools/release-version';
const SCRIPT = `${TOOL}/src/main.ts`;
const USAGE = 'usage: pnpm release:version';
const MAJOR_FILE = '.changeset/big-owl.md';
const PAST = new Date('2000-01-02T03:04:05Z');
const READ_ONLY = 0o444;
const COMMAND_TIMEOUT_MS = 30_000;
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

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readObject(root: string, file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(read(root, file));
  return isRecord(parsed) ? parsed : unreachable(`${file} is not a JSON object`);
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
  return files.map((file) => path.relative(root, path.resolve(root, file))).toSorted();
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

function depsRecord(version: string, open: string, close: string): string {
  return [
    `export const RELEASE_VERSIONS: Readonly<Record<string, string>> = ${open}{`,
    `  '@better-effect/core': '${version}',`,
    `}${close};`,
    '',
    'export type DepSource = {',
    "  readonly kind: 'registry';",
    '};',
    '',
  ].join('\n');
}

function syncedRecord(open: string, close: string): string {
  const root = makeTree({ ...literalSites(OLD, OLD), [DEPS]: depsRecord(OLD, open, close) });
  syncVersionConstants(root, NEXT);
  return read(root, DEPS);
}

function packageManifest(name: string, version: string): string {
  return json({ name: `@better-effect/${name}`, version });
}

const NESTED_MANIFEST = 'packages/tools/probe/package.json';
const NESTED_CHANGELOG = 'packages/tools/probe/CHANGELOG.md';
const NESTED_NAME = '@better-effect/tools-probe';

function nestedManifest(version: string): string {
  return json({ name: NESTED_NAME, private: true, version });
}

function nestedTool(version: string): Files {
  return {
    [NESTED_MANIFEST]: nestedManifest(version),
    [NESTED_CHANGELOG]: `# ${NESTED_NAME}\n`,
  };
}

function releaseTree(version: string, overrides: Files = {}): Files {
  return {
    'package.json': json({ name: 'better-effect', version: '0.1.0', private: true }),
    'pnpm-workspace.yaml': 'packages:\n  - packages/*\n  - packages/tools/*\n',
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

function consume(root: string, version: string): void {
  setGroup(root, version);
  write(root, 'packages/core/CHANGELOG.md', `# @better-effect/core\n\n## ${version}\n`);
  write(root, 'packages/wire/CHANGELOG.md', `# @better-effect/wire\n\n## ${version}\n`);
  mkdirSync(path.dirname(path.join(root, CONSUMED)), { recursive: true });
  renameSync(path.join(root, PENDING), path.join(root, CONSUMED));
}

function caughtFrom(action: () => unknown): unknown {
  const outcome = settleSync(action);
  return outcome.kind === 'defect' ? outcome.defect : unreachable('expected the call to throw');
}

function errorOf(action: () => unknown): string {
  const thrown = caughtFrom(action);
  return thrown instanceof Error ? thrown.message : String(thrown);
}

function raise(failure: unknown): never {
  const generator = (function* (): Generator<number, void, unknown> {
    yield 1;
  })();
  generator.throw(failure);
  return unreachable('Generator.throw returned');
}

function copyFromRepo(root: string, file: string): void {
  expect(existsSync(path.join(REPO_ROOT, file))).toBe(true);
  write(root, file, read(REPO_ROOT, file));
}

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
      [...SITES].toSorted(),
    );
    const names = constants.map((entry) => entry.name);
    expect(
      ['CLI_VERSION', 'PLUGIN_VERSION', 'SCAFFOLD_VERSION'].filter((name) => !names.includes(name)),
    ).toEqual([]);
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
      'release:version': 'nx run tools-release-version:run',
    });
    const developed = root['devDependencies'];
    expect(isRecord(developed) ? Object.keys(developed) : []).toContain('@changesets/cli');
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
    const expected = [...members, ...SITES].toSorted();
    expect(relativeSorted(root, changed)).toEqual(expected);
    expect(
      Object.keys({ ...before, ...after })
        .filter((file) => before[file] !== after[file])
        .toSorted(),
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

  it('[RV-23] [regression] ignores a private tool package under packages/tools', () => {
    const root = makeTree(releaseTree(OLD, nestedTool('0.1.0-alpha.0')));
    expect(readGroupVersion(root)).toBe(OLD);
  });
});

describe('release-versions: the literal sync', () => {
  it('[RV-07] rewrites every literal and nothing else', () => {
    const root = makeTree(literalSites(OLD, OLD));
    const changed = syncVersionConstants(root, NEXT);
    expect(relativeSorted(root, changed)).toEqual([...SITES].toSorted());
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

  it('[RV-24] a version record written with Object.freeze ends at its own closing brace', () => {
    expect(syncedRecord('Object.freeze(', ')')).toBe(depsRecord(NEXT, 'Object.freeze(', ')'));
  });

  it('[RV-25] [regression] a plain object record still ends at its closing brace', () => {
    expect(syncedRecord('', '')).toBe(depsRecord(NEXT, '', ''));
  });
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
        raise(new Error('runner exploded'));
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

function scriptCopy(): string {
  const root = makeTree({ 'package.json': json({ type: 'module' }) });
  const tool = path.join(REPO_ROOT, TOOL);
  mkdirSync(path.join(root, TOOL), { recursive: true });
  cpSync(path.join(tool, 'src'), path.join(root, TOOL, 'src'), { recursive: true });
  copyFileSync(path.join(tool, 'package.json'), path.join(root, TOOL, 'package.json'));
  symlinkSync(path.join(tool, 'node_modules'), path.join(root, TOOL, 'node_modules'), 'dir');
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
        raise(failure);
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
        raise(failure);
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

describe('release-versions: the nested tool packages', () => {
  it('[RV-22] restores a private tool package byte for byte when the run fails', () => {
    const root = makeTree(releaseTree(OLD, nestedTool(OLD)));
    const before = snapshot(root);
    const failure = new Error('runner exploded');
    const caught = caughtFrom(() =>
      releaseVersion(root, (cwd) => {
        consume(cwd, NEXT);
        write(cwd, NESTED_MANIFEST, nestedManifest(NEXT));
        write(cwd, NESTED_CHANGELOG, `# ${NESTED_NAME}\n\n## ${NEXT}\n`);
        raise(failure);
      }),
    );
    expect(caught).toBe(failure);
    expect(snapshot(root)).toEqual(before);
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
