/*
@cli @DL-37 @CK-05 @G-06 @PC-113 @EA-14
Feature: dist scan of the built files (packages/cli)
  As a maintainer who publishes the packages
  I want the built output checked for module-level await, a leftover using declaration,
  a side-effect entry that names no real file of the package, and a missing build
  So that nothing that breaks the publish rules reaches a user

  Every finding is { id, file, line, message }. The ids are be/no-top-level-await, be/side-effects and be/no-dist.

  scanBuiltText(file, text):
    1. The text is parsed with the TypeScript parser: as JavaScript for .js and .mjs files, as TypeScript for .ts files.
       A file without any import or export is read as a module too, so a leading await is never a call or an element access.
    2. The walk follows what runs when the module loads. It enters statements, blocks, if, try, loops, labelled
       statements and expressions. Of a function, arrow, method, accessor or constructor it enters only the computed
       name and the decorators. Of a class it enters the extends expression, the class decorators, and the computed
       names and decorators of its members. Of an object literal it enters computed names and values, and its methods
       and accessors follow the function rule. An await expression, a for await loop or an await using declaration
       met on this walk is one be/no-top-level-await finding at its first line.
    3. A second walk covers the whole file. Every using or await using declaration that step 2 did not report is one
       finding with the same id and a message about the using declaration left in the output.
    4. Findings come back sorted by line.

  checkSideEffects(file, manifest), a pure shape check:
    1. No finding when sideEffects is false.
    2. No finding when sideEffects is a list of exactly one string that starts with "./", holds none of the pattern
       characters * ? [ ] { } ! and no backslash, and whose segments after "./" are never empty, "." or "..".
    3. Anything else is one be/side-effects finding at line 1 of the file.

  scanDist(packageDir, fs):
    1. The kind of <packageDir>/dist is asked first. A missing dist, or a dist that is not a folder, is one be/no-dist
       finding, and the scan stops there.
    2. The real path of dist is resolved once; that folder is the build tree. Every listed entry is classified as
       folder, file, other or missing before its name is looked at. Folders are walked; files ending in .js or .mjs
       are read and scanned; every other file and every "other" entry is skipped.
    3. Before a folder is listed or a .js or .mjs file is read, its real path must equal the resolved path of its
       folder joined with its name. Otherwise it is a symbolic link, and the scan rejects.
    4. Nothing is skipped in silence: every read, list, inspect or resolve failure rejects with the path and keeps the
       original error as the cause, and an entry that vanishes during the scan rejects too.
    5. package.json is read and checked for shape. A valid one-entry list is then checked against the real file: it
       must exist, be a regular file, and its real path must stay inside the real path of the package. A resolved path
       lies outside when the relative path is absolute, is "..", or starts with ".." followed by the path separator.
    6. All findings name paths relative to the package folder.

  Scenario: [DS-01] a module-level await is reported at its line
    Given the file dist/a.js with the text "const x = await load();"
    When scanBuiltText runs on it
    Then it returns exactly one finding: id be/no-top-level-await, file dist/a.js, line 1
    And the message names "top-level await"

  Scenario: [DS-02] for await and await using at module level are each one finding
    Given the module-level text "for await (const item of source) {}"
    And separately a text with "await using handle = open();" on line 3
    When scanBuiltText runs on each
    Then each gives exactly one be/no-top-level-await finding at its line

  Scenario: [DS-03] await inside a module-level block, if or try is reported
    Given a module-level await inside a top-level block, an if statement and a try statement, none inside a function
    When scanBuiltText runs on them
    Then each await is reported as be/no-top-level-await at its line

  Scenario: [DS-04] a using declaration inside a function is left in the output
    Given the text "function f() { using handle = open(); }"
    When scanBuiltText runs on it
    Then it returns exactly one be/no-top-level-await finding at line 1
    And the message names the "`using` declaration left in the output"

  Scenario: [DS-05] await only inside async function bodies is not reported
    Given a text where await appears only inside an async function, an async arrow assigned at module level,
    an async method of a class and an async object method
    When scanBuiltText runs on it
    Then there are no findings

  Scenario: [DS-06] await in a part that runs when a class or object is defined is reported
    Given each of "class C { [await key()]() {} }", "class D extends (await base()) {}",
    "const o = { async [await key()]() {} }" and a class with the decorator "@(await deco())"
    When scanBuiltText runs on each
    Then each gives one be/no-top-level-await finding
    And the same shapes with await only inside the method or accessor body give none

  Scenario: [DS-07] await and using inside strings, templates and comments are not code
    Given a text where "await" and "using x =" appear only in a string, a template literal and comments
    When scanBuiltText runs on it
    Then there are no findings

  Scenario: [DS-19] [regression] a file without import or export is still read as a module
    Given each of the texts "await (value);", "await [first, second];" and "await (async () => {})();" as a whole file
    Then each gives exactly one be/no-top-level-await finding, at line 1

  Scenario: [DS-08] the manifest side-effect entry has one allowed shape
    Given the manifests with sideEffects false, ["./dist/setup.js"] and ["./..setup.js"]
    When checkSideEffects runs on package.json
    Then none of them gives a finding
    And each of these gives exactly one be/side-effects finding, file package.json, line 1: sideEffects true,
    no sideEffects at all, [], ["./a.js", "./b.js"], one pattern with each of * ? [ ] { } !, ["setup.js"],
    ["./../outside.js"], ["./dist/../../outside.js"], ["./dist/./setup.js"], ["./dist//setup.js"] and
    ["./dist\\setup.js"]
    And the message is "sideEffects must be false or list exactly one file as a ./ path inside the package, without patterns"

  Scenario: [DS-09] the named side-effect file must be one real file of the package
    Given sideEffects ["./dist/setup.js"]
    When the entry is a file whose real path lies inside the real path of the package
    Then there is no be/side-effects finding, and the same holds for ["./..setup.js"]
    When the entry is missing
    Then the one finding says "sideEffects lists ./dist/setup.js, but the package has no such file"
    When the entry is a folder
    Then the one finding says "sideEffects lists ./dist/setup.js, which is a folder, not a file"
    When the entry is neither a file nor a folder
    Then the one finding says "sideEffects lists ./dist/setup.js, which is not a regular file"
    Given sideEffects ["./setup.js"], a file at the package root
    When its real path lies outside the real path of the package
    Then the one finding says "sideEffects lists ./setup.js, which resolves outside the package"
    When inspecting the entry fails, or resolving the real path of the package or of the file fails
    Then the scan rejects with "dist scan: cannot inspect ./setup.js" and the original error as the cause

  Scenario: [DS-10] a missing or unusable dist is never a pass
    Given a package whose dist is missing
    When scanDist runs
    Then it returns exactly one be/no-dist finding, file dist, line 1, "no dist folder; build the package first"
    Given a dist that is a file, or neither a file nor a folder
    Then the one be/no-dist finding says "dist is not a folder; build the package first"
    Given that inspecting dist fails
    Then the scan rejects with "dist scan: cannot inspect dist" and the cause

  Scenario: [DS-11] the walk goes into sub-folders and scans only JavaScript files
    Given sideEffects false, a clean dist/index.js, dist/sub/deep.mjs with a module-level await,
    and dist/index.d.ts and dist/index.js.map that both hold the text "await x"
    When scanDist runs
    Then it returns exactly one be/no-top-level-await finding, in dist/sub/deep.mjs

  Scenario: [DS-12] a folder whose name ends in .js is walked
    Given a folder dist/chunks.js that holds inner.js with a module-level await
    When scanDist runs
    Then it returns exactly one be/no-top-level-await finding, in dist/chunks.js/inner.js
    And dist/chunks.js itself is never read as a file

  Scenario: [DS-13] a file that cannot be read rejects the scan
    Given a built file whose read fails
    When scanDist runs
    Then it rejects with "dist scan: cannot read <path>" and the original error as the cause

  Scenario: [DS-14] a part of the build that cannot be listed or inspected rejects the scan
    Given the folder dist/sub cannot be listed
    Then the scan rejects with "dist scan: cannot list dist/sub" and the cause
    Given an entry cannot be inspected
    Then the scan rejects with "dist scan: cannot inspect <path>" and the cause
    Given the real path of a folder, of a .js entry or of dist itself cannot be resolved
    Then the scan rejects with "dist scan: cannot inspect <path>" and the cause, "dist" for dist itself
    Given a listed entry is missing when it is inspected
    Then the scan rejects with "dist scan: <path> disappeared during the scan"
    Given a dist/README.md file and an entry that is neither a file nor a folder
    Then both are skipped

  Scenario: [DS-15] the Node port tells the kinds of a path apart and passes other failures on
    Given a real temporary folder
    When nodeDistFs.entryKind runs
    Then a file is "file", a folder is "directory", an absent path and a path below a file are "missing",
    and /dev/null is "other"
    And a name of 5000 characters rejects with the code ENAMETOOLONG

  Scenario: [DS-16] a side-effect file that links out of the package is refused
    Given a real package with a clean dist, sideEffects ["./setup.js"], and setup.js a symbolic link to a file
    outside the package folder
    When scanDist runs with the Node port
    Then it returns exactly the finding "sideEffects lists ./setup.js, which resolves outside the package"
    And the same package with a regular setup.js returns no findings
    And so does one with sideEffects ["./..setup.js"] and a regular file ..setup.js

  Scenario: [DS-17] the walk refuses a symbolic link before it lists or reads it
    Given sideEffects false and a clean dist/index.js
    When dist holds a folder dist/vendor that resolves outside the package
    Then the scan rejects with "dist scan: dist/vendor is a symbolic link; replace it with the real file or folder"
    And dist/vendor is never listed
    When dist holds a folder dist/loop that resolves to dist itself
    Then the scan rejects with the same message for dist/loop, and dist/loop is never listed
    When dist holds a file dist/linked.js that resolves outside dist
    Then the scan rejects with the same message for dist/linked.js, and it is never read
    And a linked entry that would be neither listed nor read, such as dist/README.md, is skipped:
    neither the entry nor its target is read or listed

  Scenario: [DS-18] real build folders with and without links
    Given real packages with sideEffects false, scanned with the Node port
    When dist holds a clean index.js and a clean sub/deep.js
    Then there are no findings
    When the same tree also holds dist/sub/up, a link to ".."
    Then the scan rejects with "dist scan: dist/sub/up is a symbolic link; replace it with the real file or folder"
    When a clean tree holds dist/vendor, a link to a folder outside the package
    Then the scan rejects with the same message for dist/vendor
    When dist itself is a link to a real folder "out" whose a.js has a module-level await
    Then there is exactly one be/no-top-level-await finding, in dist/a.js

Unit tests are generated from this BDD description.
*/
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { checkSideEffects, scanBuiltText, scanDist } from '../src/dist-scan.ts';
import type { DistFinding, DistFs, EntryKind } from '../src/dist-scan.ts';
import { nodeDistFs } from '../src/node-ports.ts';

const AWAIT_ID = 'be/no-top-level-await';
const SIDE_ID = 'be/side-effects';
const NO_DIST_ID = 'be/no-dist';
const SHAPE_MESSAGE =
  'sideEffects must be false or list exactly one file as a ./ path inside the package, without patterns';
const CLEAN = 'export const answer = 42;';
const AWAITS = 'await x;';
const PKG = '/pkg';

/** A finding as a case expects it: a field may hold a matcher instead of its value. */
type ExpectedFinding = Readonly<Record<keyof DistFinding, unknown>>;

function awaitAt(
  file: string,
  line: number,
  message: unknown = expect.any(String),
): ExpectedFinding {
  return { id: AWAIT_ID, file, line, message };
}

function sideFinding(message: string): DistFinding {
  return { id: SIDE_ID, file: 'package.json', line: 1, message };
}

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

describe('scanBuiltText', () => {
  it('[DS-01] a module-level await is reported at its line', () => {
    expect(scanBuiltText('dist/a.js', 'const x = await load();')).toEqual([
      awaitAt('dist/a.js', 1, expect.stringContaining('top-level await')),
    ]);
  });

  it('[DS-02] for await and await using at module level are each one finding', () => {
    expect(scanBuiltText('dist/a.js', 'for await (const item of source) {}')).toEqual([
      awaitAt('dist/a.js', 1),
    ]);
    const using = 'const a = 1;\nconst b = 2;\nawait using handle = open();';
    expect(scanBuiltText('dist/b.js', using)).toEqual([awaitAt('dist/b.js', 3)]);
  });

  it('[DS-03] await inside a module-level block, if or try is reported', () => {
    const text = [
      '{',
      '  await a();',
      '}',
      'if (ready) {',
      '  await b();',
      '}',
      'try {',
      '  await c();',
      '} catch {}',
    ].join('\n');
    expect(scanBuiltText('dist/a.js', text)).toEqual([
      awaitAt('dist/a.js', 2),
      awaitAt('dist/a.js', 5),
      awaitAt('dist/a.js', 8),
    ]);
  });

  it('[DS-04] a using declaration inside a function is left in the output', () => {
    expect(scanBuiltText('dist/a.js', 'function f() { using handle = open(); }')).toEqual([
      awaitAt('dist/a.js', 1, expect.stringContaining('`using` declaration left in the output')),
    ]);
  });

  it('[DS-05] await only inside async function bodies is not reported', () => {
    const text = [
      'async function f() { await a(); }',
      'const g = async () => { await b(); };',
      'class C { async m() { await c(); } }',
      'const o = { async n() { await d(); } };',
    ].join('\n');
    expect(scanBuiltText('dist/a.js', text)).toEqual([]);
  });

  it('[DS-06] await in a part that runs when a class or object is defined is reported', () => {
    const reported = [
      'class C { [await key()]() {} }',
      'class D extends (await base()) {}',
      'const o = { async [await key()]() {} };',
      '@(await deco()) class E {}',
    ];
    for (const text of reported) {
      expect(scanBuiltText('dist/a.js', text)).toEqual([awaitAt('dist/a.js', 1)]);
    }
    const quiet = [
      'class C { async [key()]() { await body(); } }',
      'class D extends base() { async m() { await body(); } }',
      'const o = { async [key()]() { await body(); } };',
      '@(deco()) class E { async m() { await body(); } }',
    ];
    for (const text of quiet) {
      expect(scanBuiltText('dist/a.js', text)).toEqual([]);
    }
  });

  it('[DS-07] await and using inside strings, templates and comments are not code', () => {
    const text = [
      "const a = 'await b; using x = y;';",
      'const c = `await d; using x = ${a};`;',
      '// await e; using x = f;',
      '/* await g();',
      '   using x = h(); */',
    ].join('\n');
    expect(scanBuiltText('dist/a.js', text)).toEqual([]);
  });

  it('[DS-19] [regression] a file without import or export is still read as a module', () => {
    const texts = ['await (value);', 'await [first, second];', 'await (async () => {})();'];
    expect(texts.map((text) => scanBuiltText('dist/a.js', text))).toEqual(
      texts.map(() => [awaitAt('dist/a.js', 1)]),
    );
  });
});

describe('checkSideEffects', () => {
  it('[DS-08] the manifest side-effect entry has one allowed shape', () => {
    const allowed: readonly unknown[] = [
      { sideEffects: false },
      { sideEffects: ['./dist/setup.js'] },
      { sideEffects: ['./..setup.js'] },
    ];
    for (const value of allowed) {
      expect(checkSideEffects('package.json', value)).toEqual([]);
    }
    const patterns = ['*', '?', '[', ']', '{', '}', '!'].map((char) => ({
      sideEffects: [`./dist/a${char}.js`],
    }));
    const refused: readonly unknown[] = [
      { sideEffects: true },
      {},
      { sideEffects: [] },
      { sideEffects: ['./a.js', './b.js'] },
      { sideEffects: ['./dist/*.js'] },
      ...patterns,
      { sideEffects: ['setup.js'] },
      { sideEffects: ['./../outside.js'] },
      { sideEffects: ['./dist/../../outside.js'] },
      { sideEffects: ['./dist/./setup.js'] },
      { sideEffects: ['./dist//setup.js'] },
      { sideEffects: ['./dist\\setup.js'] },
    ];
    expect(refused.map((value) => checkSideEffects('package.json', value))).toEqual(
      refused.map(() => [sideFinding(SHAPE_MESSAGE)]),
    );
  });
});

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
