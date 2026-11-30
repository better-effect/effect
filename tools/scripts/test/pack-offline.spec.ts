/*
Feature: Offline package tarballs
  Every publishable workspace package is packed into the output folder together with a
  SHA256SUMS file so a consumer can install it without a registry.

  Scenario: [PK-01] a built package is packed and summed
    Given a publishable package "demo" with dist/index.js and dist/index.d.ts and matching publishConfig.exports
    When the packer runs
    Then the output folder holds one .tgz and SHA256SUMS with the line "<64 hex>  <tarball name>"
    And it exits 0

  Scenario: [PK-02] private packages are skipped
    Given a package with "private": true
    When the packer runs
    Then no tarball is produced for it

  Scenario: [PK-03] stale tarballs are removed before packing
    Given the output folder already holds "old-0.0.0.tgz"
    When the packer runs
    Then "old-0.0.0.tgz" no longer exists and SHA256SUMS does not mention it

  Scenario: [PK-04] every exported file must be inside the tarball
    Given publishConfig.exports points to "./dist/missing.js" which the tarball does not contain
    When the packed contents are validated
    Then validation reports "./dist/missing.js"

  Scenario: [PK-05] the packed manifest must not leak development settings
    Given a packed manifest still containing a "workspace:" range or the "@better-effect/source" condition
    When the packed manifest is validated
    Then validation reports each leak

  Scenario: [PK-06] sources and specs must not be packed
    Given the tarball file list contains "src/index.ts" or "test/a.spec.ts"
    When the packed contents are validated
    Then validation reports both paths

  Scenario: [PK-07] a package without build output is an environment error
    Given a publishable package without a dist folder
    When the packer runs
    Then it exits 2 and prints "run the build first"

  Scenario: [PK-08] SHA256SUMS format is stable
    Then formatSums([{ file: "b.tgz", sha256: "<64 x b>" }, { file: "a.tgz", sha256: "<64 x a>" }]) lists a.tgz first, two spaces between hash and name, and ends with a newline

  Scenario: [PK-09] a glob subpath export is matched against the packed file list (T-1005)
    Given publishConfig.exports has "./presets/oxlint/*.json": "./presets/oxlint/*.json" and the tarball contains presets/oxlint/recommended.json and presets/oxlint/strict.json
    When the packed contents are validated
    Then validation reports nothing for that export (the pattern is not looked up as a literal file name)

  Scenario: [PK-10] a glob export that matches no packed file is still an error (T-1005)
    Given the same glob export and a tarball with no file under presets/oxlint/ ending in .json (or only files with another extension)
    When the packed contents are validated
    Then validation reports "./presets/oxlint/*.json"

  Scenario: [PK-11] a non-glob export behaves as before (T-1005)
    Given a literal export "./package.json" present in the tarball and a literal export "./dist/missing.js" absent from it, in a manifest that also has a glob export
    When the packed contents are validated
    Then only "./dist/missing.js" is reported

  Scenario: [PK-12] a glob export with several stars or a star in the directory part is matched too (T-1005)
    Given the export target "./data/" + star + "/index.json" and a tarball containing data/a/index.json
    When the packed contents are validated
    Then nothing is reported, and a tarball containing only data/a/other.json reports "./data/" + star + "/index.json"

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { formatSums, main, validatePacked } from '../pack-offline.ts';

interface Output {
  readonly code: number;
  readonly text: string;
}

interface Workspace {
  readonly tmp: string;
  readonly root: string;
  readonly out: string;
}

const EXPORTS = { '.': { types: './dist/index.d.ts', default: './dist/index.js' } };
const GOOD_MANIFEST = {
  name: 'demo',
  version: '0.0.0',
  type: 'module',
  exports: EXPORTS,
  dependencies: { '@better-effect/core': '^0.0.0' },
};
const GOOD_FILES = ['package.json', 'dist/index.js', 'dist/index.d.ts'];

const tempDirs: string[] = [];
let logged: string[] = [];

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function demoManifest(): string {
  return JSON.stringify({
    name: 'demo',
    version: '0.0.0',
    type: 'module',
    exports: { '.': { '@better-effect/source': './src/index.ts', ...EXPORTS['.'] } },
    publishConfig: { exports: EXPORTS },
    files: ['dist'],
  });
}

function makeWorkspace(options: { readonly built: boolean }): Workspace {
  const tmp = mkdtempSync(path.join(tmpdir(), 'pack-'));
  tempDirs.push(tmp);
  const root = path.join(tmp, 'packages');
  write(root, 'demo/package.json', demoManifest());
  if (options.built) {
    write(root, 'demo/dist/index.js', 'export const demo = 1;\n');
    write(root, 'demo/dist/index.d.ts', 'export declare const demo = 1;\n');
  }
  write(root, 'demo/src/index.ts', 'export const demo = 1;\n');
  write(
    root,
    'secret/package.json',
    JSON.stringify({ name: 'secret', version: '0.0.0', private: true }),
  );
  return { tmp, root, out: path.join(tmp, 'out') };
}

async function run(workspace: Workspace): Promise<Output> {
  logged = [];
  const code = await main(
    ['--out', workspace.out, '--packages-root', workspace.root],
    workspace.tmp,
  );
  return { code, text: logged.join('\n') };
}

function tarballs(dir: string): readonly string[] {
  return readdirSync(dir).filter((name) => name.endsWith('.tgz'));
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

describe('pack-offline', () => {
  it('[PK-01] a built package is packed and summed', async () => {
    const workspace = makeWorkspace({ built: true });
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(tarballs(workspace.out)).toEqual(['demo-0.0.0.tgz']);
    const sums = readFileSync(path.join(workspace.out, 'SHA256SUMS'), 'utf8');
    expect(sums).toMatch(/^[0-9a-f]{64} {2}demo-0\.0\.0\.tgz$/m);
  });

  it('[PK-02] private packages are skipped', async () => {
    const workspace = makeWorkspace({ built: true });
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(tarballs(workspace.out).some((name) => name.startsWith('secret'))).toBe(false);
  });

  it('[PK-03] stale tarballs are removed before packing', async () => {
    const workspace = makeWorkspace({ built: true });
    write(workspace.out, 'old-0.0.0.tgz', 'stale');
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(tarballs(workspace.out)).not.toContain('old-0.0.0.tgz');
    const sums = readFileSync(path.join(workspace.out, 'SHA256SUMS'), 'utf8');
    expect(sums).not.toContain('old-0.0.0.tgz');
  });

  it('[PK-04] every exported file must be inside the tarball', () => {
    expect(validatePacked(GOOD_MANIFEST, GOOD_FILES)).toEqual([]);
    const manifest = {
      ...GOOD_MANIFEST,
      exports: { '.': { types: './dist/index.d.ts', default: './dist/missing.js' } },
    };
    const problems = validatePacked(manifest, GOOD_FILES);
    expect(problems.join('\n')).toContain('./dist/missing.js');
  });

  it('[PK-05] the packed manifest must not leak development settings', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      dependencies: { '@better-effect/core': 'workspace:^' },
      exports: { '.': { '@better-effect/source': './src/index.ts', ...EXPORTS['.'] } },
    };
    const problems = validatePacked(manifest, [...GOOD_FILES, 'src/index.ts']);
    const text = problems.join('\n');
    expect(text).toContain('workspace:');
    expect(text).toContain('@better-effect/source');
  });

  it('[PK-06] sources and specs must not be packed', () => {
    const problems = validatePacked(GOOD_MANIFEST, [
      ...GOOD_FILES,
      'src/index.ts',
      'test/a.spec.ts',
    ]);
    const text = problems.join('\n');
    expect(text).toContain('src/index.ts');
    expect(text).toContain('test/a.spec.ts');
  });

  it('[PK-09] a glob subpath export is matched against the packed file list (T-1005)', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      exports: { ...EXPORTS, './presets/oxlint/*.json': './presets/oxlint/*.json' },
    };
    const files = [...GOOD_FILES, 'presets/oxlint/recommended.json', 'presets/oxlint/strict.json'];
    expect(validatePacked(manifest, files)).toEqual([]);
  });

  it('[PK-10] a glob export that matches no packed file is still an error (T-1005)', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      exports: { ...EXPORTS, './presets/oxlint/*.json': './presets/oxlint/*.json' },
    };
    expect(validatePacked(manifest, GOOD_FILES).join('\n')).toContain('./presets/oxlint/*.json');
    const other = [...GOOD_FILES, 'presets/oxlint/readme.md'];
    expect(validatePacked(manifest, other).join('\n')).toContain('./presets/oxlint/*.json');
  });

  it('[PK-11] a non-glob export behaves as before next to a glob export (T-1005)', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      exports: {
        ...EXPORTS,
        './package.json': './package.json',
        './missing': './dist/missing.js',
        './presets/oxlint/*.json': './presets/oxlint/*.json',
      },
    };
    const files = [...GOOD_FILES, 'presets/oxlint/recommended.json'];
    const problems = validatePacked(manifest, files);
    expect(problems).toHaveLength(1);
    expect(problems.join('\n')).toContain('./dist/missing.js');
  });

  it('[PK-12] a glob export with a star in the directory part is matched too (T-1005)', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      exports: { ...EXPORTS, './data/*': './data/*/index.json' },
    };
    expect(validatePacked(manifest, [...GOOD_FILES, 'data/a/index.json'])).toEqual([]);
    const problems = validatePacked(manifest, [...GOOD_FILES, 'data/a/other.json']);
    expect(problems.join('\n')).toContain('./data/*/index.json');
  });

  it('[PK-07] a package without build output is an environment error', async () => {
    const workspace = makeWorkspace({ built: false });
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).toContain('run the build first');
  });

  it('[PK-08] SHA256SUMS format is stable', () => {
    const hashA = 'a'.repeat(64);
    const hashB = 'b'.repeat(64);
    const text = formatSums([
      { file: 'b.tgz', sha256: hashB },
      { file: 'a.tgz', sha256: hashA },
    ]);
    expect(text).toBe(`${hashA}  a.tgz\n${hashB}  b.tgz\n`);
  });
});
