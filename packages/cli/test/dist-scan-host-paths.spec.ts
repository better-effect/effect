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
    list: async (dir) => {
      const names = below(resolved(dir)).map((rest) => rest.replace(/\\.*$/u, ''));
      return Promise.resolve([...new Set(names)]);
    },
    readText: async (path) => {
      const text = files[resolved(path)];
      return text === undefined
        ? Promise.reject(new Error(`no file at ${path}`))
        : Promise.resolve(text);
    },
    realpath: async (path) => Promise.resolve(resolved(path)),
    entryKind: async (path) => Promise.resolve(kindOf(resolved(path))),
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
