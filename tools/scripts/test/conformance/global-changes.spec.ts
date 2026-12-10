import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Result } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import {
  GlobalProbeError,
  diffSnapshots,
  globalChanges,
  packageEntries,
  snapshotObjects,
} from '../../../../packages/tools/global-changes/src/index.ts';
import { valueOf } from '../support/api-map-results.ts';

const root = path.resolve(import.meta.dirname, '../../../..');
const fixtures = path.join(root, 'tools/fixtures/global-changes');
const packages = path.join(root, 'packages');
const SOURCE_PACKAGES = ['cache', 'cli', 'core', 'lint', 'schedule', 'schema', 'test', 'wire'];
const DEADLINES: readonly number[] = [
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.MAX_SAFE_INTEGER + 1,
];
const HANG_TIMEOUT_MS = 2_000;
const HANG_RETURN_BOUND_MS = 15_000;

const fixture = (name: string): string => pathToFileURL(path.join(fixtures, name)).href;

const relativeTo = (dir: string, url: string): string =>
  path.relative(dir, fileURLToPath(url)).split(path.sep).join('/');

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function expectProbeFailure(
  result: Result<unknown, GlobalProbeError>,
  message: RegExp,
): GlobalProbeError | undefined {
  expect(result.kind).toBe('failure');
  if (result.kind !== 'failure') return undefined;
  expect(result.error).toBeInstanceOf(GlobalProbeError);
  expect(result.error.name).toBe('GlobalProbeError');
  expect(result.error.message).toMatch(message);
  return result.error;
}

describe('PC-056 importing an entry changes no global', () => {
  it('[PC-056:1] a module that only declares exports changes nothing', () => {
    expect(valueOf(globalChanges(fixture('clean.ts')))).toEqual([]);
  });

  it('[PC-056:2] a module that adds a global is reported by name', () => {
    expect(valueOf(globalChanges(fixture('adds-global.ts')))).toEqual([
      'added globalThis.leakedByFixture',
    ]);
  });

  it('[PC-056:3] a module that replaces a built-in prototype method is reported by name', () => {
    expect(valueOf(globalChanges(fixture('patches-prototype.ts')))).toEqual([
      'changed Array.prototype.at',
    ]);
  });

  it('[PC-056:4] a module that patches a prototype no global names is reported by name', () => {
    expect(valueOf(globalChanges(fixture('patches-typed-array.ts')))).toEqual([
      'changed TypedArray.prototype.at',
    ]);
  });

  it('[PC-056:5] two symbol keys with the same description are told apart', () => {
    const first = Symbol('twin');
    const second = Symbol('twin');
    const owner = { [first]: 1, [second]: 2 };
    const before = snapshotObjects([owner]);
    Reflect.set(owner, first, 3);
    const after = snapshotObjects([owner]);
    expect(diffSnapshots(before, after, new Map([[owner, 'owner']]))).toEqual([
      'changed owner[Symbol(twin)]',
    ]);
  });

  it('[PC-056:6] a module that throws while loading is never reported clean', () => {
    expectProbeFailure(
      globalChanges(fixture('throws.ts')),
      /cannot probe .*throws\.ts[\s\S]*fixture refuses to load/,
    );
  });

  it('[PC-056:7] exports without the source condition are found, JSON exports are not', () => {
    const dir = path.join(fixtures, 'packages-valid');
    expect(valueOf(packageEntries(dir)).map((url) => relativeTo(dir, url))).toEqual([
      'plain/lib/extra.js',
      'plain/lib/plain.js',
      'plain/src/index.ts',
    ]);
  });

  it('[PC-056:8] a pattern export that is not JSON is refused', () => {
    expectProbeFailure(
      packageEntries(path.join(fixtures, 'packages-pattern')),
      /pattern[\s\S]*\.\/features\/\*/,
    );
  });

  it('[PC-056:9] an export with no JavaScript target is refused', () => {
    expectProbeFailure(
      packageEntries(path.join(fixtures, 'packages-types-only')),
      /types-only[\s\S]*"\."/,
    );
  });

  it('[PGC-04] a folder of packages without a manifest is skipped and the packages beside it are listed', () => {
    const dir = path.join(fixtures, 'packages-nested');
    expect(valueOf(packageEntries(dir)).map((url) => relativeTo(dir, url))).toEqual([
      'plain/src/index.ts',
    ]);
  });

  it('[PGC-05] a manifest that is not JSON is refused with the folder named and the cause kept', () => {
    const dir = path.join(fixtures, 'packages-bad-manifest');
    const error = expectProbeFailure(packageEntries(dir), /broken/);
    expect(field(error, 'cause')).toBeInstanceOf(Error);
  });

  it('[PGC-06] the probe file imports only node: modules, so the child loads no package before its snapshot', () => {
    const text = readFileSync(
      path.join(root, 'packages/tools/global-changes/src/global-changes-probe.ts'),
      'utf8',
    );
    const specifiers = [...text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map((match) =>
      String(match[1]),
    );
    expect(specifiers.filter((specifier) => !specifier.startsWith('node:'))).toEqual([]);
  });

  it('[PGC-07] [regression] the source scan finds the tool package entries and the published scan skips them', () => {
    const source = valueOf(packageEntries(packages)).map((url) => relativeTo(root, url));
    expect(source).toContain('packages/tools/release-version/src/index.ts');
    const published = valueOf(packageEntries(packages, { published: true })).map((url) =>
      relativeTo(root, url),
    );
    expect(published.length).toBeGreaterThan(0);
    expect(published.filter((entry) => entry.startsWith('packages/tools/'))).toEqual([]);
  });

  it('[PGC-08] a packages path that cannot be listed is a failure value that keeps the file error as cause', () => {
    const error = expectProbeFailure(
      packageEntries(path.join(fixtures, 'clean.ts')),
      /ENOTDIR|not a directory/i,
    );
    expect(field(error, 'cause')).toBeInstanceOf(Error);
  });

  it('[PC-056:10] every JavaScript entry of every package is found from the manifests', () => {
    const found = valueOf(packageEntries(packages)).map((url) => relativeTo(root, url));
    const expected = SOURCE_PACKAGES.map((name) => `packages/${name}/src/index.ts`);
    expect(expected.filter((entry) => !found.includes(entry))).toEqual([]);
    expect(found.filter((entry) => entry.endsWith('.json'))).toEqual([]);
  });

  it('[PC-056:11] importing any package entry changes no global or built-in', () => {
    const entries = valueOf(packageEntries(packages));
    expect(entries.length).toBeGreaterThanOrEqual(SOURCE_PACKAGES.length);
    const changed = entries
      .map((url) => [relativeTo(root, url), valueOf(globalChanges(url))] as const)
      .filter(([, changes]) => changes.length > 0);
    expect(changed).toEqual([]);
  });

  it('[PC-056:12] a module that patches a constructor inside a namespace object is reported by name', () => {
    expect(valueOf(globalChanges(fixture('patches-intl.ts')))).toEqual([
      'changed Intl.Collator.prototype.resolvedOptions',
    ]);
  });

  it('[PC-056:13] a module whose import never finishes fails the probe after its timeout', () => {
    const started = performance.now();
    expectProbeFailure(
      globalChanges(fixture('hangs.ts'), { timeoutMs: HANG_TIMEOUT_MS }),
      /cannot probe .*hangs\.ts: no result within 2000 ms/,
    );
    expect(performance.now() - started).toBeLessThan(HANG_RETURN_BOUND_MS);
  });

  it('[PC-056:14] a module that only keeps a timer alive is probed and reported clean', () => {
    expect(valueOf(globalChanges(fixture('keeps-alive.ts')))).toEqual([]);
  });

  it('[PC-056:15] a module that relinks a built-in prototype without touching its properties is reported by name', () => {
    expect(valueOf(globalChanges(fixture('relinks-prototype.ts')))).toEqual([
      'changed Map.prototype.[[Prototype]]',
    ]);
  });

  it('[PC-056:16] a module that stops a built-in prototype from taking new properties is reported by name', () => {
    expect(valueOf(globalChanges(fixture('seals-prototype.ts')))).toEqual([
      'changed Map.prototype.[[Extensible]]',
    ]);
  });

  it('[PC-056:17] a module that replaces the comparison function is still reported', () => {
    expect(valueOf(globalChanges(fixture('replaces-object-is.ts')))).toEqual(['changed Object.is']);
  });

  it('[PC-056:18] a module that replaces the tools of the probe is still reported', () => {
    expect(valueOf(globalChanges(fixture('replaces-probe-tools.ts')))).toEqual([
      'added Array.prototype.toJSON',
      'changed JSON.stringify',
      'changed Map.prototype.forEach',
      'changed Object.is',
      'changed Reflect.ownKeys',
    ]);
  });

  it('[PC-056:19] a module that reassigns a global through its setter is reported by name', () => {
    expect(valueOf(globalChanges(fixture('reassigns-global.ts')))).toEqual([
      'changed globalThis.Buffer',
    ]);
  });

  it('[PC-056:20] a module that patches a prototype behind an accessor global is reported by name', () => {
    expect(valueOf(globalChanges(fixture('patches-buffer.ts')))).toEqual([
      'changed Buffer.prototype.toJSON',
    ]);
  });

  it('[PC-056:21] a module that replaces a member of process is reported by name', () => {
    expect(valueOf(globalChanges(fixture('patches-process.ts')))).toEqual([
      'changed process.emitWarning',
    ]);
  });

  it('[PC-056:22] a module that ends the process while loading is never reported clean', () => {
    expectProbeFailure(
      globalChanges(fixture('exits-early.ts')),
      /cannot probe .*exits-early\.ts: bad probe output/,
    );
  });

  for (const timeoutMs of DEADLINES) {
    it(`[PC-056:23] a deadline that cannot bound the probe is refused: ${String(timeoutMs)}`, () => {
      expectProbeFailure(
        globalChanges(fixture('clean.ts'), { timeoutMs }),
        new RegExp(
          `cannot probe .*clean\\.ts: timeoutMs must be a positive whole number of milliseconds, got ${String(timeoutMs)}`,
        ),
      );
    });
  }

  it('[PC-056:24] a module that patches Object.prototype is reported under that name', () => {
    expect(valueOf(globalChanges(fixture('adds-object-prototype.ts')))).toEqual([
      'added Object.prototype.leakedOnObjectPrototype',
    ]);
  });
});
