/*
@tools @generator
Feature: Package skeleton generator
  The generator writes the standard files of a new workspace package so every package
  has the same exports map, Nx targets, tsconfig layout, build and test config.

  Scenario: [NP-01] a core-kind package is rendered with the standard file set
    When renderPackage runs for name "core", kind "core"
    Then it returns exactly: package.json, project.json, tsconfig.json, tsconfig.lib.json, tsconfig.spec.json, rslib.config.ts, rstest.config.ts, src/index.ts, README.md under "packages/core/"

  Scenario: [NP-02] library manifests are ESM, side-effect free and scoped
    Then package.json has name "@better-effect/core", type "module", sideEffects false, files ["dist","README.md"], engines.node ">=24"
    And exports["."] has keys in order "@better-effect/source", "types", "import", "default" pointing to ./src/index.ts, ./dist/index.d.ts, ./dist/index.js, ./dist/index.js
    And publishConfig.exports["."] has no "@better-effect/source" key

  Scenario: [NP-03] Nx project carries tags and explicit targets
    Then project.json has name "core", tags ["scope:lib","type:core"] and targets build, test, lint, size,
    api-report, api-report-write, dist-scan
    And the size target runs "node tools/scripts/size-check.ts core"
    And the api-report target runs "node tools/scripts/api-report.ts core" and the api-report-write target
    "node tools/scripts/api-report.ts core --write", both with the executor "nx:run-commands"
    And the dist-scan target is the executor "nx:run-commands" with the one option
    "command": "node packages/cli/scripts/dist-scan-gate.ts core"

  Scenario: [NP-04] peers become peerDependencies and devDependencies
    When renderPackage runs for name "wire", kind "package", peers ["core"]
    Then package.json has peerDependencies { "@better-effect/core": "workspace:^" } and devDependencies { "@better-effect/core": "workspace:*" }
    And project.json tags are ["scope:lib","type:package"]

  Scenario: [NP-05] the plugin kind is unscoped, Node-typed and has no size target
    When renderPackage runs for name "@better-effect/lint", kind "plugin"
    Then package.json name is "@better-effect/lint"
    And project.json tags are ["scope:tooling","type:plugin"] and there is no size target
    And its targets are build, test, lint, api-report, api-report-write, dist-scan
    And its api-report targets run "node tools/scripts/api-report.ts @better-effect/lint", the write one
    with "--write"
    And its dist-scan target is the executor "nx:run-commands" with the one option
    "command": "node packages/cli/scripts/dist-scan-gate.ts @better-effect/lint", the folder it renders
    And tsconfig.lib.json compilerOptions.types is ["node"]

  Scenario: [NP-06] the entry point is an empty named-export module
    Then src/index.ts contains "export {};" and no "export *"

  Scenario: [NP-07] spec tsconfig avoids the cross-project rewrite error
    Then tsconfig.spec.json has rewriteRelativeImportExtensions false and isolatedDeclarations false and references ./tsconfig.lib.json

  Scenario: [NP-08] running the CLI writes files and registers the root reference
    Given a temporary workspace with tsconfig.json { "references": [{ "path": "./tools" }] }
    When main runs with "--name schedule --kind package --peer core" after "core" exists
    Then packages/schedule/package.json exists
    And the root tsconfig.json references are ["./packages/schedule", "./tools"] sorted and unique

  Scenario: [NP-09] an existing package directory is never overwritten
    Given packages/core already exists
    When main runs with "--name core --kind core"
    Then it exits 1 and prints "already exists" and no file changed

  Scenario: [NP-10] invalid arguments are usage errors
    When main runs with "--name Core", or "--kind app", or without "--name"
    Then it exits 2

  Scenario: [NP-11] an unknown peer is a usage error
    When main runs with "--peer nope" and packages/nope does not exist
    Then it exits 2 and prints "unknown peer"

  Scenario: [NP-12] dry run writes nothing
    When main runs with "--dry-run"
    Then it prints every path it would write and the workspace is unchanged

  Scenario: [NP-13] a new package carries no size cap (T-1601)
    When renderPackage runs for kinds "core", "package" and "plugin"
    Then no rendered file mentions "limitBytes" or a size budget number
    And the size target of a library only runs the report command

  Scenario: [NP-14] the build targets ES2022 (PC-113)
    When renderPackage runs for kinds "core", "package" and "plugin"
    Then each rslib.config.ts contains "syntax: 'es2022'"
    And none contains "es2023"

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import type { PackageOptions } from '../new-package.ts';
import { main, renderPackage } from '../new-package.ts';

const ROOT_TSCONFIG = JSON.stringify({ references: [{ path: './tools' }] }, null, 2);
const tempDirs: string[] = [];
let logged: string[] = [];

function options(overrides: Partial<PackageOptions> = {}): PackageOptions {
  return {
    name: 'core',
    kind: 'core',
    peers: [],
    description: 'Core package.',
    ...overrides,
  };
}

function parseObject(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('expected a JSON object');
  }
  return Object.fromEntries(Object.entries(parsed));
}

function child(value: unknown, key: string): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`expected an object before "${key}"`);
  }
  const next: unknown = Object.fromEntries(Object.entries(value))[key];
  return typeof next === 'object' && next !== null && !Array.isArray(next)
    ? Object.fromEntries(Object.entries(next))
    : {};
}

/** The dist-scan target of the package rendered into `packages/<folder>`. */
const distScanTarget = (folder: string): unknown => ({
  executor: 'nx:run-commands',
  options: { command: `node packages/cli/scripts/dist-scan-gate.ts ${folder}` },
});

/** Both report targets of a rendered project, with their commands. */
function expectReportTargets(targets: ReturnType<typeof child>, folder: string): void {
  const command = `node tools/scripts/api-report.ts ${folder}`;
  expect(child(targets, 'api-report')).toEqual({
    executor: 'nx:run-commands',
    options: { command },
  });
  expect(child(targets, 'api-report-write')).toEqual({
    executor: 'nx:run-commands',
    options: { command: `${command} --write` },
  });
}

function render(overrides: Partial<PackageOptions> = {}): ReadonlyMap<string, string> {
  const name = overrides.name ?? 'core';
  const prefix = `packages/${name}/`;
  return new Map(
    renderPackage(options(overrides)).map((file) => [file.path.slice(prefix.length), file.content]),
  );
}

function fileText(files: ReadonlyMap<string, string>, name: string): string {
  const text = files.get(name);
  if (text === undefined) {
    throw new Error(`missing rendered file ${name}`);
  }
  return text;
}

function json(files: ReadonlyMap<string, string>, name: string): Readonly<Record<string, unknown>> {
  return parseObject(fileText(files, name));
}

function makeWorkspace(): string {
  const tmp = mkdtempSync(path.join(tmpdir(), 'newpkg-'));
  tempDirs.push(tmp);
  writeFileSync(path.join(tmp, 'tsconfig.json'), ROOT_TSCONFIG);
  return tmp;
}

function addExistingPackage(tmp: string, name: string): void {
  const dir = path.join(tmp, 'packages', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), `{ "name": "@better-effect/${name}" }\n`);
}

function snapshot(dir: string): readonly string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const full = path.join(entry.parentPath, entry.name);
      return `${path.relative(dir, full)}:${readFileSync(full, 'utf8')}`;
    })
    .sort();
}

async function run(
  tmp: string,
  args: readonly string[],
): Promise<{ readonly code: number; readonly text: string }> {
  logged = [];
  const code = await main(args, tmp);
  return { code, text: logged.join('\n') };
}

beforeEach(() => {
  const capture = (...parts: readonly unknown[]): void => {
    logged.push(parts.map(String).join(' '));
  };
  rs.spyOn(console, 'log').mockImplementation(capture);
  rs.spyOn(console, 'error').mockImplementation(capture);
  rs.spyOn(console, 'warn').mockImplementation(capture);
});

afterEach(() => {
  rs.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('new-package', () => {
  it('[NP-01] a core-kind package is rendered with the standard file set', () => {
    const rendered = renderPackage(options());
    const expected = [
      'package.json',
      'project.json',
      'tsconfig.json',
      'tsconfig.lib.json',
      'tsconfig.spec.json',
      'rslib.config.ts',
      'rstest.config.ts',
      'src/index.ts',
      'README.md',
    ].map((file) => `packages/core/${file}`);
    expect(rendered.map((file) => file.path).sort()).toEqual([...expected].sort());
  });

  it('[NP-02] library manifests are ESM, side-effect free and scoped', () => {
    const manifest = json(render(), 'package.json');
    expect(manifest['name']).toBe('@better-effect/core');
    expect(manifest['type']).toBe('module');
    expect(manifest['sideEffects']).toBe(false);
    expect(manifest['files']).toEqual(['dist', 'README.md']);
    expect(child(manifest, 'engines')['node']).toBe('>=24');
    const entry = child(child(manifest, 'exports'), '.');
    expect(Object.keys(entry)).toEqual(['@better-effect/source', 'types', 'import', 'default']);
    expect(Object.values(entry)).toEqual([
      './src/index.ts',
      './dist/index.d.ts',
      './dist/index.js',
      './dist/index.js',
    ]);
    const published = child(child(child(manifest, 'publishConfig'), 'exports'), '.');
    expect(Object.keys(published)).not.toContain('@better-effect/source');
    expect(Object.keys(published)).toEqual(['types', 'import', 'default']);
  });

  it('[NP-03] Nx project carries tags and explicit targets', () => {
    const project = json(render(), 'project.json');
    expect(project['name']).toBe('core');
    expect(project['tags']).toEqual(['scope:lib', 'type:core']);
    const targets = child(project, 'targets');
    expect(Object.keys(targets)).toEqual([
      'build',
      'test',
      'lint',
      'size',
      'api-report',
      'api-report-write',
      'dist-scan',
    ]);
    expectReportTargets(targets, 'core');
    expect(child(targets, 'size')['options']).toEqual({
      command: 'node tools/scripts/size-check.ts core',
    });
    expect(child(targets, 'dist-scan')).toEqual(distScanTarget('core'));
  });

  it('[NP-13] a new package carries no size cap', () => {
    for (const kind of ['core', 'package', 'plugin'] as const) {
      const files = render({ name: kind === 'plugin' ? '@better-effect/lint' : 'demo', kind });
      for (const content of files.values()) {
        expect(content).not.toMatch(/limitBytes|size-budgets/);
      }
    }
    const sizeTarget = child(child(json(render(), 'project.json'), 'targets'), 'size');
    expect(Object.keys(child(sizeTarget, 'options'))).toEqual(['command']);
  });

  it('[NP-14] the build targets ES2022', () => {
    for (const kind of ['core', 'package', 'plugin'] as const) {
      const files = render({ name: kind === 'plugin' ? '@better-effect/lint' : 'demo', kind });
      const config = fileText(files, 'rslib.config.ts');
      expect(config).toContain("syntax: 'es2022'");
      expect(config).not.toContain('es2023');
    }
  });

  it('[NP-04] peers become peerDependencies and devDependencies', () => {
    const files = render({ name: 'wire', kind: 'package', peers: ['core'] });
    const manifest = json(files, 'package.json');
    expect(manifest['peerDependencies']).toEqual({ '@better-effect/core': 'workspace:^' });
    expect(manifest['devDependencies']).toEqual({ '@better-effect/core': 'workspace:*' });
    expect(json(files, 'project.json')['tags']).toEqual(['scope:lib', 'type:package']);
  });

  it('[NP-05] the plugin kind is unscoped, Node-typed and has no size target', () => {
    const files = render({ name: '@better-effect/lint', kind: 'plugin' });
    expect(json(files, 'package.json')['name']).toBe('@better-effect/lint');
    const project = json(files, 'project.json');
    expect(project['tags']).toEqual(['scope:tooling', 'type:plugin']);
    expect(Object.keys(child(project, 'targets'))).toEqual([
      'build',
      'test',
      'lint',
      'api-report',
      'api-report-write',
      'dist-scan',
    ]);
    expectReportTargets(child(project, 'targets'), '@better-effect/lint');
    expect(child(child(project, 'targets'), 'dist-scan')).toEqual(
      distScanTarget('@better-effect/lint'),
    );
    expect(child(json(files, 'tsconfig.lib.json'), 'compilerOptions')['types']).toEqual(['node']);
  });

  it('[NP-06] the entry point is an empty named-export module', () => {
    const entry = fileText(render(), 'src/index.ts');
    expect(entry).toContain('export {};');
    expect(entry).not.toContain('export *');
  });

  it('[NP-07] spec tsconfig avoids the cross-project rewrite error', () => {
    const spec = json(render(), 'tsconfig.spec.json');
    const compilerOptions = child(spec, 'compilerOptions');
    expect(compilerOptions['rewriteRelativeImportExtensions']).toBe(false);
    expect(compilerOptions['isolatedDeclarations']).toBe(false);
    expect(spec['references']).toEqual([{ path: './tsconfig.lib.json' }]);
  });

  it('[NP-08] running the CLI writes files and registers the root reference', async () => {
    const tmp = makeWorkspace();
    addExistingPackage(tmp, 'core');
    const result = await run(tmp, ['--name', 'schedule', '--kind', 'package', '--peer', 'core']);
    expect(result.code).toBe(0);
    const manifest = parseObject(
      readFileSync(path.join(tmp, 'packages/schedule/package.json'), 'utf8'),
    );
    expect(manifest['name']).toBe('@better-effect/schedule');
    const root = parseObject(readFileSync(path.join(tmp, 'tsconfig.json'), 'utf8'));
    expect(root['references']).toEqual([{ path: './packages/schedule' }, { path: './tools' }]);
  });

  it('[NP-09] an existing package directory is never overwritten', async () => {
    const tmp = makeWorkspace();
    addExistingPackage(tmp, 'core');
    const before = snapshot(tmp);
    const result = await run(tmp, ['--name', 'core', '--kind', 'core']);
    expect(result.code).toBe(1);
    expect(result.text).toContain('already exists');
    expect(snapshot(tmp)).toEqual(before);
  });

  it('[NP-10] invalid arguments are usage errors', async () => {
    const tmp = makeWorkspace();
    expect((await run(tmp, ['--name', 'Core', '--kind', 'core'])).code).toBe(2);
    expect((await run(tmp, ['--name', 'demo', '--kind', 'app'])).code).toBe(2);
    expect((await run(tmp, ['--kind', 'core'])).code).toBe(2);
    expect(snapshot(tmp)).toEqual([`tsconfig.json:${ROOT_TSCONFIG}`]);
  });

  it('[NP-11] an unknown peer is a usage error', async () => {
    const tmp = makeWorkspace();
    const result = await run(tmp, ['--name', 'wire', '--kind', 'package', '--peer', 'nope']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('unknown peer');
  });

  it('[NP-12] dry run writes nothing', async () => {
    const tmp = makeWorkspace();
    const before = snapshot(tmp);
    const result = await run(tmp, ['--name', 'demo', '--kind', 'core', '--dry-run']);
    expect(result.code).toBe(0);
    for (const file of renderPackage(options({ name: 'demo' }))) {
      expect(result.text).toContain(file.path);
    }
    expect(snapshot(tmp)).toEqual(before);
  });
});
