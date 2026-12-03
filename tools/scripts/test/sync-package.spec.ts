/*
@sync @G2-5.1 @PC-113 @ST-46
Feature: sync/package
  As a maintainer of the sync primitives
  I want the package to exist with the shared package shape
  So that #453 and later issues add code without touching config

  The package generator writes the package. These scenarios pin only what a later hand edit could
  break. They say nothing about how many names the entry exports, which grows with the first
  primitive, nothing about a peer dependency, and nothing about the version, whose value belongs to
  the release process.

  Scenario: the manifest names the package, with no runtime dependency and the shared export map
    Then the file packages/sync/package.json exists
    And its name is "@better-effect/sync", its version is a string, its type is "module" and sideEffects is false
    And it has no "dependencies"
    And exports is { ".": { "@better-effect/source": "./src/index.ts", "types": "./dist/index.d.ts", "import": "./dist/index.js", "default": "./dist/index.js" }, "./package.json": "./package.json" }
    And publishConfig.exports is the same map without "@better-effect/source"

  Scenario: the public entry resolves by package name and loads
    Then the file packages/sync/src/index.ts exists
    When a child Node process in packages/sync, with the "@better-effect/source" condition, resolves and imports "@better-effect/sync"
    Then the name resolves to the file URL of packages/sync/src/index.ts, never to the built entry
    And it exits 0 and the import gives an "object"

  Scenario: a subpath that is not exported does not resolve
    Then the directory packages/sync exists
    When a child Node process in packages/sync resolves "@better-effect/sync/src/index.ts"
    Then it exits 0 and prints "ERR_PACKAGE_PATH_NOT_EXPORTED"

  Scenario: the size gate and the API map know the package
    Then tools/scripts/size-budgets.json has the entry "sync": { "entry": "packages/sync/dist/index.js" }
    And docs/api-map/README.md has a row that starts with "| [sync](sync.md) | `@better-effect/sync` `.` | compared |"

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SYNC_DIR = path.join(ROOT, 'packages/sync');
const CHILD_TIMEOUT_MS = 30_000;

const PUBLISHED_ENTRY = {
  types: './dist/index.d.ts',
  import: './dist/index.js',
  default: './dist/index.js',
};
const SOURCE_ENTRY = { '@better-effect/source': './src/index.ts', ...PUBLISHED_ENTRY };
const API_MAP_ROW = '| [sync](sync.md) | `@better-effect/sync` `.` | compared |';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) throw new Error('expected a JSON object');
  return value;
}

function expectExists(file: string): void {
  expect(existsSync(file), `${path.relative(ROOT, file)} is missing`).toBe(true);
}

function readText(file: string): string {
  expectExists(file);
  return readFileSync(file, 'utf8');
}

function readJson(file: string): unknown {
  return JSON.parse(readText(file));
}

interface ChildResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the module script in a fresh Node process inside the package, so its own name resolves. */
function child(script: string, conditions: readonly string[] = []): ChildResult {
  const run = spawnSync(process.execPath, [...conditions, '--input-type=module', '-e', script], {
    cwd: SYNC_DIR,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

describe('sync/package', () => {
  it('[sync-package:1] the manifest names the package, with no runtime dependency and the shared export map', () => {
    const manifest = record(readJson(path.join(SYNC_DIR, 'package.json')));
    expect(manifest['name']).toBe('@better-effect/sync');
    expect(typeof manifest['version']).toBe('string');
    expect(manifest['type']).toBe('module');
    expect(manifest['sideEffects']).toBe(false);
    expect(manifest['dependencies']).toBeUndefined();
    expect(manifest['exports']).toStrictEqual({
      '.': SOURCE_ENTRY,
      './package.json': './package.json',
    });
    expect(record(manifest['publishConfig'])['exports']).toStrictEqual({
      '.': PUBLISHED_ENTRY,
      './package.json': './package.json',
    });
  });

  it('[sync-package:2] the public entry resolves by package name and loads', () => {
    const entry = path.join(SYNC_DIR, 'src/index.ts');
    expectExists(entry);
    const result = child(
      "const url = import.meta.resolve('@better-effect/sync'); const m = await import('@better-effect/sync'); process.stdout.write(url + ' ' + typeof m);",
      ['--conditions=@better-effect/source'],
    );
    expect(result).toMatchObject({
      status: 0,
      stdout: `${pathToFileURL(realpathSync(entry)).href} object`,
    });
  });

  it('[sync-package:3] a subpath that is not exported does not resolve', () => {
    expectExists(SYNC_DIR);
    const result = child(
      "try { import.meta.resolve('@better-effect/sync/src/index.ts'); } catch (error) { process.stdout.write(String(error.code)); }",
    );
    expect(result).toMatchObject({ status: 0, stdout: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
  });

  it('[sync-package:4] the size gate and the API map know the package', () => {
    const budgets = record(readJson(path.join(ROOT, 'tools/scripts/size-budgets.json')));
    expect(budgets['sync'], 'tools/scripts/size-budgets.json has no "sync" entry').toStrictEqual({
      entry: 'packages/sync/dist/index.js',
    });
    const rows = readText(path.join(ROOT, 'docs/api-map/README.md')).split('\n');
    const row = rows.find((line) => line.startsWith('| [sync](sync.md) |'));
    expect(row?.slice(0, API_MAP_ROW.length)).toBe(API_MAP_ROW);
  });
});
