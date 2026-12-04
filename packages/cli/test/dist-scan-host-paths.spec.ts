/*
@cli @DL-37 @CK-05 @G-06 @PC-113 @EA-14
Feature: dist scan under the path rules of Windows (packages/cli)
  As a maintainer who publishes the packages from a Windows machine
  I want the scan of the built files to ask the file system about paths in the form of the host
  So that a clean build is not refused there as if it held symbolic links

  The scan itself is described in "dist-scan.feature.md". It builds every path it asks about with the path rules
  of the host and names paths in findings with forward slashes. This feature has its own file because the rules of
  Windows replace those of the host for the whole spec file.

  The case already passes on the main branch. It guards the host path form, so its name carries [regression]
  (owner decision Q86).

  Scenario: [HP-01] [regression] the scan builds and compares paths in the form of the host
    Given the path rules of Windows in place of the rules of the host
    And a file system that accepts either separator and gives real paths with backslashes only
    And in it a package "\pkg" with sideEffects ["./dist/setup.js"], a clean "dist\setup.js" and
    "dist\nested\late.js" with a top-level await
    When scanDist runs on "\pkg"
    Then it resolves to exactly one be/no-top-level-await finding, file "dist/nested/late.js", line 1
    And no path the file system was asked about holds a "/"

Unit tests are generated from this BDD description.
*/
import type { PlatformPath } from 'node:path';
import { describe, expect, it, rs } from '@rstest/core';
import { scanDist } from '../src/dist-scan.ts';
import type { DistFs, EntryKind } from '../src/dist-scan.ts';

// The path rules of Windows for this spec file only, whatever host runs it.
rs.mock('node:path', () => {
  const { win32 } = rs.requireActual<{ readonly win32: PlatformPath }>('node:path');
  return { ...win32, default: win32 };
});

const PKG = '\\pkg';
const SEPARATOR = '\\';
const FILES: Readonly<Record<string, string>> = {
  '\\pkg\\package.json': JSON.stringify({ name: 'pkg', sideEffects: ['./dist/setup.js'] }),
  '\\pkg\\dist\\setup.js': 'export const answer = 42;',
  '\\pkg\\dist\\nested\\late.js': 'await x;',
};

interface RecordingFs extends DistFs {
  /** Every path the scan asked about, exactly as it asked. */
  readonly asked: readonly string[];
}

/** A `DistFs` over backslash paths that also takes forward slashes, as Windows does. */
function windowsFs(files: Readonly<Record<string, string>>): RecordingFs {
  const asked: string[] = [];
  const paths = Object.keys(files);
  const resolved = (path: string): string => {
    asked.push(path);
    return path.replaceAll('/', SEPARATOR);
  };
  const below = (folder: string): readonly string[] =>
    paths
      .filter((path) => path.startsWith(`${folder}${SEPARATOR}`))
      .map((path) => path.slice(folder.length + 1));
  const kindOf = (path: string): EntryKind => {
    if (files[path] !== undefined) return 'file';
    return below(path).length > 0 ? 'directory' : 'missing';
  };
  return {
    asked,
    list: (dir) => {
      const names = below(resolved(dir)).map((rest) => rest.replace(/\\.*$/u, ''));
      return Promise.resolve([...new Set(names)]);
    },
    readText: (path) => {
      const text = files[resolved(path)];
      return text === undefined
        ? Promise.reject(new Error(`no file at ${path}`))
        : Promise.resolve(text);
    },
    realpath: (path) => Promise.resolve(resolved(path)),
    entryKind: (path) => Promise.resolve(kindOf(resolved(path))),
  };
}

describe('scanDist under the path rules of Windows', () => {
  it('[HP-01] [regression] the scan builds and compares paths in the form of the host', async () => {
    const fs = windowsFs(FILES);
    // The matcher is typed as unknown: only the presence of a text matters here.
    const message: unknown = expect.any(String);
    expect(await scanDist(PKG, fs)).toEqual([
      {
        id: 'be/no-top-level-await',
        file: 'dist/nested/late.js',
        line: 1,
        message,
      },
    ]);
    expect(fs.asked).toContain('\\pkg\\dist\\nested\\late.js');
    expect(fs.asked.filter((path) => path.includes('/'))).toEqual([]);
  });
});
