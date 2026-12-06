import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { scanDist } from '../src/dist-scan.ts';
import type { DistFinding, DistFs, EntryKind } from '../src/dist-scan.ts';
import { nodeDistFs } from '../src/node-ports.ts';
import { awaitAt, sideFinding } from './support/dist-scan-fixtures.ts';

const NO_DIST_ID = 'be/no-dist';

const CLEAN = 'export const answer = 42;';

const AWAITS = 'await x;';

const PKG = '/pkg';

function noDist(message: string): DistFinding {
  return { id: NO_DIST_ID, file: 'dist', line: 1, message };
}

function linkMessage(path: string): string {
  return `dist scan: ${path} is a symbolic link; replace it with the real file or folder`;
}

function manifest(sideEffects: unknown): string {
  return JSON.stringify({ name: 'pkg', sideEffects });
}

/** The paths of the fake package, below `PKG`. */
function inPackage(files: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(files).map(([path, text]) => [`${PKG}/${path}`, text] as const),
  );
}

/** A package with `sideEffects: false`, a clean `dist/index.js` and the given extra files. */
function builtPackage(files: Readonly<Record<string, string>> = {}): Record<string, string> {
  return inPackage({ 'package.json': manifest(false), 'dist/index.js': CLEAN, ...files });
}

/** A package whose manifest names `entry`, with a clean `dist/index.js` and the given extra files. */
function namingPackage(
  entry: string,
  files: Readonly<Record<string, string>> = {},
): Record<string, string> {
  return builtPackage({ 'package.json': manifest([entry]), ...files });
}

interface Faults {
  readonly unreadable?: string;
  readonly unlistable?: string;
  readonly uninspectable?: string;
  readonly unresolvable?: string;
  readonly vanished?: string;
}

interface MemoryOptions {
  readonly kinds?: Readonly<Record<string, 'other'>>;
  readonly realpaths?: Readonly<Record<string, string>>;
  readonly faults?: Faults;
}

interface MemoryFs extends DistFs {
  readonly reads: readonly string[];
  readonly lists: readonly string[];
}

const FAULT = new Error('injected fault');

/** A `DistFs` over a map of absolute paths to texts; folders are the prefixes of the paths. */
function memoryFs(files: Readonly<Record<string, string>>, options: MemoryOptions = {}): MemoryFs {
  const { kinds = {}, realpaths = {}, faults = {} } = options;
  const paths = [...Object.keys(files), ...Object.keys(kinds)];
  const reads: string[] = [];
  const lists: string[] = [];
  const kindOf = (path: string): EntryKind => {
    if (faults.vanished === path) {
      return 'missing';
    }
    if (kinds[path] !== undefined) {
      return 'other';
    }
    if (files[path] !== undefined) {
      return 'file';
    }
    return paths.some((other) => other.startsWith(`${path}/`)) ? 'directory' : 'missing';
  };
  return {
    reads,
    lists,
    list: (dir) => {
      lists.push(dir);
      if (faults.unlistable === dir) {
        return Promise.reject(FAULT);
      }
      const below = paths.filter((path) => path.startsWith(`${dir}/`));
      const names = below.map((path) => path.slice(dir.length + 1).replace(/\/.*$/u, ''));
      return Promise.resolve([...new Set(names)]);
    },
    readText: (path) => {
      reads.push(path);
      const text = files[path];
      if (faults.unreadable === path || text === undefined) {
        return Promise.reject(FAULT);
      }
      return Promise.resolve(text);
    },
    realpath: (path) =>
      faults.unresolvable === path
        ? Promise.reject(FAULT)
        : Promise.resolve(realpaths[path] ?? path),
    entryKind: (path) =>
      faults.uninspectable === path ? Promise.reject(FAULT) : Promise.resolve(kindOf(path)),
  };
}

async function rejectionOf(pending: Promise<unknown>): Promise<Error> {
  try {
    await pending;
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
    throw new Error('rejected with a value that is not an Error', { cause: error });
  }
  throw new Error('expected a rejection');
}

/** Every path read or listed that ends in `name`: the linked entry itself or its target. */
function touched(fs: MemoryFs, name: string): readonly string[] {
  return [...fs.reads, ...fs.lists].filter((path) => path.endsWith(`/${name}`));
}

/** The scan of the fake package rejects with this message and keeps the injected fault as its cause. */
async function expectFault(fs: DistFs, message: string): Promise<void> {
  const error = await rejectionOf(scanDist(PKG, fs));
  expect(error.message).toBe(message);
  expect(error.cause).toBe(FAULT);
}

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A real temporary folder holding the given files. */
function realFolder(files: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'dist-scan-'));
  temporary.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function realBuiltPackage(files: Readonly<Record<string, string>> = {}): string {
  return realFolder({ 'package.json': manifest(false), 'dist/index.js': CLEAN, ...files });
}

describe('scanDist', () => {
  it('[DS-09] the named side-effect file must be one real file of the package', async () => {
    const inside = memoryFs(namingPackage('./dist/setup.js', { 'dist/setup.js': CLEAN }));
    expect(await scanDist(PKG, inside)).toEqual([]);
    const dotted = memoryFs(namingPackage('./..setup.js', { '..setup.js': CLEAN }));
    expect(await scanDist(PKG, dotted)).toEqual([]);

    const absent = memoryFs(namingPackage('./dist/setup.js'));
    expect(await scanDist(PKG, absent)).toEqual([
      sideFinding('sideEffects lists ./dist/setup.js, but the package has no such file'),
    ]);
    const folder = memoryFs(namingPackage('./dist/setup.js', { 'dist/setup.js/inner.js': CLEAN }));
    expect(await scanDist(PKG, folder)).toEqual([
      sideFinding('sideEffects lists ./dist/setup.js, which is a folder, not a file'),
    ]);
    const device = memoryFs(namingPackage('./dist/setup.js'), {
      kinds: { [`${PKG}/dist/setup.js`]: 'other' },
    });
    expect(await scanDist(PKG, device)).toEqual([
      sideFinding('sideEffects lists ./dist/setup.js, which is not a regular file'),
    ]);

    const atRoot = namingPackage('./setup.js', { 'setup.js': CLEAN });
    const outside = memoryFs(atRoot, { realpaths: { [`${PKG}/setup.js`]: '/elsewhere/setup.js' } });
    expect(await scanDist(PKG, outside)).toEqual([
      sideFinding('sideEffects lists ./setup.js, which resolves outside the package'),
    ]);
    const faults: readonly Faults[] = [
      { uninspectable: `${PKG}/setup.js` },
      { unresolvable: `${PKG}/setup.js` },
      { unresolvable: PKG },
    ];
    for (const fault of faults) {
      await expectFault(
        memoryFs(atRoot, { faults: fault }),
        'dist scan: cannot inspect ./setup.js',
      );
    }
  });

  it('[DS-10] a missing or unusable dist is never a pass', async () => {
    const unbuilt = inPackage({ 'package.json': manifest(false) });
    expect(await scanDist(PKG, memoryFs(unbuilt))).toEqual([
      noDist('no dist folder; build the package first'),
    ]);
    const asFile = inPackage({ 'package.json': manifest(false), dist: CLEAN });
    expect(await scanDist(PKG, memoryFs(asFile))).toEqual([
      noDist('dist is not a folder; build the package first'),
    ]);
    const asDevice = memoryFs(unbuilt, { kinds: { [`${PKG}/dist`]: 'other' } });
    expect(await scanDist(PKG, asDevice)).toEqual([
      noDist('dist is not a folder; build the package first'),
    ]);
    const blind = memoryFs(builtPackage(), { faults: { uninspectable: `${PKG}/dist` } });
    await expectFault(blind, 'dist scan: cannot inspect dist');
  });

  it('[DS-11] the walk goes into sub-folders and scans only JavaScript files', async () => {
    const fs = memoryFs(
      builtPackage({
        'dist/sub/deep.mjs': AWAITS,
        'dist/index.d.ts': AWAITS,
        'dist/index.js.map': AWAITS,
      }),
    );
    expect(await scanDist(PKG, fs)).toEqual([awaitAt('dist/sub/deep.mjs', 1)]);
  });

  it('[DS-12] a folder whose name ends in .js is walked', async () => {
    const fs = memoryFs(builtPackage({ 'dist/chunks.js/inner.js': AWAITS }));
    expect(await scanDist(PKG, fs)).toEqual([awaitAt('dist/chunks.js/inner.js', 1)]);
    expect(fs.reads).not.toContain(`${PKG}/dist/chunks.js`);
  });

  it('[DS-13] a file that cannot be read rejects the scan', async () => {
    const fs = memoryFs(builtPackage(), { faults: { unreadable: `${PKG}/dist/index.js` } });
    await expectFault(fs, 'dist scan: cannot read dist/index.js');
  });

  it('[DS-14] a part of the build that cannot be listed or inspected rejects the scan', async () => {
    const files = builtPackage({ 'dist/sub/deep.js': CLEAN });
    const cases: readonly (readonly [Faults, string])[] = [
      [{ unlistable: `${PKG}/dist/sub` }, 'dist scan: cannot list dist/sub'],
      [{ unlistable: `${PKG}/dist` }, 'dist scan: cannot list dist'],
      [{ uninspectable: `${PKG}/dist/index.js` }, 'dist scan: cannot inspect dist/index.js'],
      [{ unresolvable: `${PKG}/dist/sub` }, 'dist scan: cannot inspect dist/sub'],
      [{ unresolvable: `${PKG}/dist/index.js` }, 'dist scan: cannot inspect dist/index.js'],
      [{ unresolvable: `${PKG}/dist` }, 'dist scan: cannot inspect dist'],
    ];
    for (const [faults, message] of cases) {
      await expectFault(memoryFs(files, { faults }), message);
    }
    const gone = memoryFs(files, { faults: { vanished: `${PKG}/dist/index.js` } });
    const error = await rejectionOf(scanDist(PKG, gone));
    expect(error.message).toBe('dist scan: dist/index.js disappeared during the scan');

    const skipped = memoryFs(builtPackage({ 'dist/README.md': AWAITS }), {
      kinds: { [`${PKG}/dist/pipe.js`]: 'other' },
    });
    expect(await scanDist(PKG, skipped)).toEqual([]);
    expect(skipped.reads).not.toContain(`${PKG}/dist/pipe.js`);
  });

  it('[DS-17] the walk refuses a symbolic link before it lists or reads it', async () => {
    const folderOut = memoryFs(builtPackage({ 'dist/vendor/lib.js': CLEAN }), {
      realpaths: { [`${PKG}/dist/vendor`]: '/elsewhere/vendor' },
    });
    expect((await rejectionOf(scanDist(PKG, folderOut))).message).toBe(linkMessage('dist/vendor'));
    expect(touched(folderOut, 'vendor')).toEqual([]);

    const cycle = memoryFs(builtPackage({ 'dist/loop/index.js': CLEAN }), {
      realpaths: { [`${PKG}/dist/loop`]: `${PKG}/dist` },
    });
    expect((await rejectionOf(scanDist(PKG, cycle))).message).toBe(linkMessage('dist/loop'));
    expect(cycle.lists).not.toContain(`${PKG}/dist/loop`);

    const fileOut = memoryFs(builtPackage({ 'dist/linked.js': CLEAN }), {
      realpaths: { [`${PKG}/dist/linked.js`]: '/elsewhere/linked.js' },
    });
    expect((await rejectionOf(scanDist(PKG, fileOut))).message).toBe(linkMessage('dist/linked.js'));
    expect(touched(fileOut, 'linked.js')).toEqual([]);

    const readme = memoryFs(builtPackage({ 'dist/README.md': CLEAN }), {
      realpaths: { [`${PKG}/dist/README.md`]: '/elsewhere/README.md' },
    });
    expect(await scanDist(PKG, readme)).toEqual([]);
    expect(touched(readme, 'README.md')).toEqual([]);
  });
});

describe('scanDist with the Node port', () => {
  it('[DS-15] the Node port tells the kinds of a path apart and passes other failures on', async () => {
    const root = realFolder({ 'file.txt': 'x', 'folder/inner.txt': 'x' });
    expect(await nodeDistFs.entryKind(join(root, 'file.txt'))).toBe('file');
    expect(await nodeDistFs.entryKind(join(root, 'folder'))).toBe('directory');
    expect(await nodeDistFs.entryKind(join(root, 'absent'))).toBe('missing');
    expect(await nodeDistFs.entryKind(join(root, 'file.txt', 'below'))).toBe('missing');
    expect(await nodeDistFs.entryKind('/dev/null')).toBe('other');
    const error = await rejectionOf(nodeDistFs.entryKind(join(root, 'a'.repeat(5000))));
    expect(error).toMatchObject({ code: 'ENAMETOOLONG' });
  });

  it('[DS-16] a side-effect file that links out of the package is refused', async () => {
    const elsewhere = realFolder({ 'setup.js': CLEAN });
    const linked = realBuiltPackage({ 'package.json': manifest(['./setup.js']) });
    symlinkSync(join(elsewhere, 'setup.js'), join(linked, 'setup.js'));
    expect(await scanDist(linked, nodeDistFs)).toEqual([
      sideFinding('sideEffects lists ./setup.js, which resolves outside the package'),
    ]);
    const regular = realBuiltPackage({
      'package.json': manifest(['./setup.js']),
      'setup.js': CLEAN,
    });
    expect(await scanDist(regular, nodeDistFs)).toEqual([]);
    const dotted = realBuiltPackage({
      'package.json': manifest(['./..setup.js']),
      '..setup.js': CLEAN,
    });
    expect(await scanDist(dotted, nodeDistFs)).toEqual([]);
  });

  it('[DS-18] real build folders with and without links', async () => {
    const nested = { 'dist/sub/deep.js': CLEAN };
    expect(await scanDist(realBuiltPackage(nested), nodeDistFs)).toEqual([]);

    const looping = realBuiltPackage(nested);
    symlinkSync('..', join(looping, 'dist', 'sub', 'up'));
    expect((await rejectionOf(scanDist(looping, nodeDistFs))).message).toBe(
      linkMessage('dist/sub/up'),
    );

    const vendored = realBuiltPackage();
    symlinkSync(realFolder({ 'lib.js': CLEAN }), join(vendored, 'dist', 'vendor'));
    expect((await rejectionOf(scanDist(vendored, nodeDistFs))).message).toBe(
      linkMessage('dist/vendor'),
    );

    const relinked = realFolder({ 'package.json': manifest(false), 'out/a.js': AWAITS });
    symlinkSync(join(relinked, 'out'), join(relinked, 'dist'));
    expect(await scanDist(relinked, nodeDistFs)).toEqual([awaitAt('dist/a.js', 1)]);
  });
});
