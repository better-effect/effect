import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { causeOf, run, unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import { expect } from '@rstest/core';
import {
  releaseVersion,
  treeArgs,
  treeOf,
} from '../../../../packages/tools/release-version/src/index.ts';
import type {
  ReleaseTree,
  VersionRunner,
} from '../../../../packages/tools/release-version/src/index.ts';
import { nxRunArgs } from '../../../../packages/tools/repo-checks/src/index.ts';

export { isRecord };

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
export const ALPHA_LINE = /^0\.1\.0-alpha\.(\d+)$/;

export const DEPS = 'packages/cli/src/deps.ts';
export const RUN = 'packages/cli/src/upgrade/run.ts';
export const PRESETS = 'packages/lint/src/presets.ts';
export const TREE_ARGS: readonly string[] = nxRunArgs('packages/tools/release-version');
export const SCAFFOLD: string =
  treeArgs(TREE_ARGS)?.sites.find((site) => site.name === 'SCAFFOLD_VERSION')?.file ??
  unreachable('the run target of release-version names no site of SCAFFOLD_VERSION');
export const SITES: readonly string[] = [DEPS, RUN, PRESETS, SCAFFOLD];

export const CONFIG = '.changeset/config.json';
export const PRE = '.changeset/pre.json';
export const PENDING = '.changeset/quiet-dogs.md';
export const CONSUMED = '.changeset/pre/quiet-dogs.md';

export const OLD = '0.1.0-alpha.3';
export const NEXT = '0.1.0-alpha.4';

export const VALID_CONFIG = {
  changelog: '@changesets/cli/changelog',
  commit: false,
  fixed: [['@better-effect/*']],
  access: 'public',
  baseBranch: 'main',
  format: 'oxfmt',
};

export type Files = Readonly<Record<string, string | null>>;

export interface Manifest {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

const tempDirs: string[] = [];

export function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function changeset(bumps: string, summary: string): string {
  return `---\n${bumps}\n---\n\n${summary}\n`;
}

export const PATCH = changeset("'@better-effect/core': patch", 'A fix.');

function tempDir(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'release-version-')));
  tempDirs.push(dir);
  return dir;
}

export function write(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

export function read(root: string, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

export function readObject(root: string, file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(read(root, file));
  return isRecord(parsed) ? parsed : unreachable(`${file} is not a JSON object`);
}

export function makeTree(files: Files): string {
  const root = tempDir();
  for (const [file, content] of Object.entries(files)) {
    if (content !== null) {
      write(root, file, content);
    }
  }
  return root;
}

export function snapshot(root: string, dir = ''): Readonly<Record<string, string>> {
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

function manifestFiles(root: string): readonly string[] {
  return readdirSync(path.join(root, 'packages'))
    .map((name) => `packages/${name}/package.json`)
    .filter((file) => existsSync(path.join(root, file)));
}

export function publicManifests(root: string): readonly Manifest[] {
  return manifestFiles(root).flatMap((file) => {
    const manifest = readObject(root, file);
    return manifest['private'] === true
      ? []
      : [{ file, name: String(manifest['name']), version: String(manifest['version']) }];
  });
}

export function publicVersions(root: string): readonly string[] {
  return [...new Set(publicManifests(root).map((manifest) => manifest.version))];
}

export function singleVersion(root: string): string {
  const versions = publicVersions(root);
  expect(versions).toHaveLength(1);
  return String(versions[0]);
}

export function nextAlpha(version: string): string {
  expect(version).toMatch(ALPHA_LINE);
  return `0.1.0-alpha.${String(Number(ALPHA_LINE.exec(version)?.[1]) + 1)}`;
}

export function spelledLiterals(root: string): readonly string[] {
  const deps = read(root, DEPS);
  const start = deps.indexOf('const RELEASE_VERSIONS');
  expect(start).toBeGreaterThanOrEqual(0);
  const block = deps.slice(start, deps.indexOf('\n}', start));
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

export function literalSites(version: string, decoy: string): Readonly<Record<string, string>> {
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

export function packageManifest(name: string, version: string): string {
  return json({ name: `@better-effect/${name}`, version });
}

export const NESTED_MANIFEST = 'packages/tools/probe/package.json';
export const NESTED_CHANGELOG = 'packages/tools/probe/CHANGELOG.md';
export const NESTED_NAME = '@better-effect/tools-probe';

export function nestedManifest(version: string): string {
  return json({ name: NESTED_NAME, private: true, version });
}

export function nestedTool(version: string): Files {
  return {
    [NESTED_MANIFEST]: nestedManifest(version),
    [NESTED_CHANGELOG]: `# ${NESTED_NAME}\n`,
  };
}

export function releaseTree(version: string, overrides: Files = {}): Files {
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

export function consume(root: string, version: string): void {
  setGroup(root, version);
  write(root, 'packages/core/CHANGELOG.md', `# @better-effect/core\n\n## ${version}\n`);
  write(root, 'packages/wire/CHANGELOG.md', `# @better-effect/wire\n\n## ${version}\n`);
  mkdirSync(path.dirname(path.join(root, CONSUMED)), { recursive: true });
  renameSync(path.join(root, PENDING), path.join(root, CONSUMED));
}

export function stepValue<A>(step: Result<A, unknown>): A {
  return step.kind === 'ok'
    ? step.value
    : unreachable(`expected the step to be ok, got ${step.kind}`);
}

export function caughtFrom(
  action: (() => Result<unknown, unknown>) | Result<unknown, unknown>,
): unknown {
  const outcome = typeof action === 'function' ? action() : action;
  return outcome.kind === 'ok' ? unreachable('expected the call to fail') : causeOf(outcome);
}

export function errorOf(
  action: (() => Result<unknown, unknown>) | Result<unknown, unknown>,
): string {
  const thrown = caughtFrom(action);
  return errorMessage(thrown);
}

export function raise(failure: unknown): never {
  const generator = (function* (): Generator<number, void, unknown> {
    yield 1;
  })();
  generator.throw(failure);
  return unreachable('Generator.throw returned');
}

export function copyFromRepo(root: string, file: string): void {
  expect(existsSync(path.join(REPO_ROOT, file))).toBe(true);
  write(root, file, read(REPO_ROOT, file));
}

export function copyWorkspace(): string {
  const root = tempDir();
  for (const file of ['pnpm-workspace.yaml', 'package.json', PRE, ...manifestFiles(REPO_ROOT)]) {
    copyFromRepo(root, file);
  }
  copyFromRepo(root, CONFIG);
  write(root, CONFIG, json({ ...readObject(root, CONFIG), format: false }));
  return root;
}

export function removeTempDirs(): void {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function treeAt(root: string): ReleaseTree {
  const parsed = treeArgs(TREE_ARGS);
  return parsed === undefined
    ? unreachable('the run target of release-version names no packages or sites')
    : treeOf(root, parsed);
}

export async function releaseOf(
  root: string,
  runner?: VersionRunner,
): Promise<Result<string, unknown>> {
  const outcome = await run(releaseVersion(treeAt(root), runner));
  return outcome.kind === 'ok' ? outcome.value : outcome;
}
