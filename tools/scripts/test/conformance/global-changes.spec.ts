import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { SyncResult } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import {
  GlobalProbeError,
  diffSnapshots,
  globalChanges,
  packageEntries,
  snapshotObjects,
} from '../../global-changes.ts';
import { valueOf } from '../support/api-map-results.ts';

const root = path.resolve(import.meta.dirname, '../../../..');
const fixtures = path.join(root, 'tools/fixtures/global-changes');
const packages = path.join(root, 'packages');
const SOURCE_PACKAGES = ['cache', 'cli', 'core', 'lint', 'schedule', 'schema', 'test', 'wire'];
const HANG_TIMEOUT_MS = 2_000;
const HANG_RETURN_BOUND_MS = 15_000;

const fixture = (name: string): string => pathToFileURL(path.join(fixtures, name)).href;

const relativeTo = (dir: string, url: string): string =>
  path.relative(dir, fileURLToPath(url)).split(path.sep).join('/');

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

const changesOf = (url: string, options?: Parameters<typeof globalChanges>[1]): readonly string[] =>
  valueOf(globalChanges(url, options));

const entriesOf = (
  dir: string,
  options?: Parameters<typeof packageEntries>[1],
): readonly string[] => valueOf(packageEntries(dir, options));

function failureOf(result: SyncResult<unknown, GlobalProbeError>): unknown {
  expect(result.kind).toBe('failure');
  return result.kind === 'failure' ? result.error : undefined;
}

function expectProbeError(
  call: () => SyncResult<unknown, GlobalProbeError>,
  message: RegExp,
): void {
  const error = failureOf(call());
  expect(error).toBeInstanceOf(GlobalProbeError);
  expect(field(error, 'name')).toBe('GlobalProbeError');
  expect(String(field(error, 'message'))).toMatch(message);
}

describe('PC-056 importing an entry changes no global', () => {
  it('[PC-056:1] a module that only declares exports changes nothing', () => {
    expect(changesOf(fixture('clean.ts'))).toEqual([]);
  });

  it('[PC-056:2] a module that adds a global is reported by name', () => {
    expect(changesOf(fixture('adds-global.ts'))).toEqual(['added globalThis.leakedByFixture']);
  });

  it('[PC-056:3] a module that replaces a built-in prototype method is reported by name', () => {
    expect(changesOf(fixture('patches-prototype.ts'))).toEqual(['changed Array.prototype.at']);
  });

  it('[PC-056:4] a module that patches a prototype no global names is reported by name', () => {
    expect(changesOf(fixture('patches-typed-array.ts'))).toEqual([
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
    expectProbeError(
      () => globalChanges(fixture('throws.ts')),
      /cannot probe .*throws\.ts[\s\S]*fixture refuses to load/,
    );
  });

  it('[ACL-53] globalChanges gives a failure for a module that cannot be probed, and does not throw', () => {
    const result = globalChanges(fixture('throws.ts'));
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.name : '').toBe('GlobalProbeError');
  });

  it('[PC-056:7] exports without the source condition are found, JSON exports are not', () => {
    const dir = path.join(fixtures, 'packages-valid');
    expect(entriesOf(dir).map((url) => relativeTo(dir, url))).toEqual([
      'plain/lib/extra.js',
      'plain/lib/plain.js',
      'plain/src/index.ts',
    ]);
  });

  it('[PC-056:8] a pattern export that is not JSON is refused', () => {
    expectProbeError(
      () => packageEntries(path.join(fixtures, 'packages-pattern')),
      /pattern[\s\S]*\.\/features\/\*/,
    );
  });

  it('[PC-056:9] an export with no JavaScript target is refused', () => {
    expectProbeError(
      () => packageEntries(path.join(fixtures, 'packages-types-only')),
      /types-only[\s\S]*"\."/,
    );
  });

  it('[PGC-04] a folder of packages without a manifest is skipped and the packages beside it are listed', () => {
    const dir = path.join(fixtures, 'packages-nested');
    expect(entriesOf(dir).map((url) => relativeTo(dir, url))).toEqual(['plain/src/index.ts']);
  });

  it('[PGC-05] a manifest that is not JSON is refused with the folder named and the cause kept', () => {
    const dir = path.join(fixtures, 'packages-bad-manifest');
    expectProbeError(() => packageEntries(dir), /broken/);
    expect(field(failureOf(packageEntries(dir)), 'cause')).toBeInstanceOf(Error);
  });

  it('[PGC-06] the probe file imports only node: modules, so the child loads no package before its snapshot', () => {
    const text = readFileSync(path.join(root, 'tools/scripts/global-changes-probe.ts'), 'utf8');
    const specifiers = [...text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map((match) =>
      String(match[1]),
    );
    expect(specifiers.filter((specifier) => !specifier.startsWith('node:'))).toEqual([]);
  });

  it('[PGC-07] [regression] the source scan finds the tool package entries and the published scan skips them', () => {
    const source = entriesOf(packages).map((url) => relativeTo(root, url));
    expect(source).toContain('packages/tools/release-version/src/index.ts');
    const published = entriesOf(packages, { published: true }).map((url) => relativeTo(root, url));
    expect(published.length).toBeGreaterThan(0);
    expect(published.filter((entry) => entry.startsWith('packages/tools/'))).toEqual([]);
  });

  it('[PC-056:10] every JavaScript entry of every package is found from the manifests', () => {
    const found = entriesOf(packages).map((url) => relativeTo(root, url));
    const expected = SOURCE_PACKAGES.map((name) => `packages/${name}/src/index.ts`);
    expect(expected.filter((entry) => !found.includes(entry))).toEqual([]);
    expect(found.filter((entry) => entry.endsWith('.json'))).toEqual([]);
  });

  it('[PC-056:11] importing any package entry changes no global or built-in', () => {
    const entries = entriesOf(packages);
    expect(entries.length).toBeGreaterThanOrEqual(SOURCE_PACKAGES.length);
    const changed = entries
      .map((url) => [relativeTo(root, url), changesOf(url)] as const)
      .filter(([, changes]) => changes.length > 0);
    expect(changed).toEqual([]);
  });

  it('[PC-056:12] a module that patches a constructor inside a namespace object is reported by name', () => {
    expect(changesOf(fixture('patches-intl.ts'))).toEqual([
      'changed Intl.Collator.prototype.resolvedOptions',
    ]);
  });

  it('[PC-056:13] a module whose import never finishes fails the probe after its timeout', () => {
    const started = performance.now();
    expectProbeError(
      () => globalChanges(fixture('hangs.ts'), { timeoutMs: HANG_TIMEOUT_MS }),
      /cannot probe .*hangs\.ts: no result within 2000 ms/,
    );
    expect(performance.now() - started).toBeLessThan(HANG_RETURN_BOUND_MS);
  });

  it('[PC-056:14] a module that only keeps a timer alive is probed and reported clean', () => {
    expect(changesOf(fixture('keeps-alive.ts'))).toEqual([]);
  });

  it('[PC-056:15] a module that relinks a built-in prototype without touching its properties is reported by name', () => {
    expect(changesOf(fixture('relinks-prototype.ts'))).toEqual([
      'changed Map.prototype.[[Prototype]]',
    ]);
  });

  it('[PC-056:16] a module that stops a built-in prototype from taking new properties is reported by name', () => {
    expect(changesOf(fixture('seals-prototype.ts'))).toEqual([
      'changed Map.prototype.[[Extensible]]',
    ]);
  });

  it('[PC-056:17] a module that replaces the comparison function is still reported', () => {
    expect(changesOf(fixture('replaces-object-is.ts'))).toEqual(['changed Object.is']);
  });

  it('[PC-056:18] a module that replaces the tools of the probe is still reported', () => {
    expect(changesOf(fixture('replaces-probe-tools.ts'))).toEqual([
      'added Array.prototype.toJSON',
      'changed JSON.stringify',
      'changed Map.prototype.forEach',
      'changed Object.is',
      'changed Reflect.ownKeys',
    ]);
  });

  it('[PC-056:19] a module that reassigns a global through its setter is reported by name', () => {
    expect(changesOf(fixture('reassigns-global.ts'))).toEqual(['changed globalThis.Buffer']);
  });

  it('[PC-056:20] a module that patches a prototype behind an accessor global is reported by name', () => {
    expect(changesOf(fixture('patches-buffer.ts'))).toEqual(['changed Buffer.prototype.toJSON']);
  });

  it('[PC-056:21] a module that replaces a member of process is reported by name', () => {
    expect(changesOf(fixture('patches-process.ts'))).toEqual(['changed process.emitWarning']);
  });

  it('[PC-056:22] a module that ends the process while loading is never reported clean', () => {
    expectProbeError(
      () => globalChanges(fixture('exits-early.ts')),
      /cannot probe .*exits-early\.ts: bad probe output/,
    );
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    '[PC-056:23] a deadline that cannot bound the probe is refused: %s',
    (timeoutMs) => {
      expectProbeError(
        () => globalChanges(fixture('clean.ts'), { timeoutMs }),
        new RegExp(
          `cannot probe .*clean\\.ts: timeoutMs must be a positive whole number of milliseconds, got ${String(timeoutMs)}`,
        ),
      );
    },
  );

  it('[PC-056:24] a module that patches Object.prototype is reported under that name', () => {
    expect(changesOf(fixture('adds-object-prototype.ts'))).toEqual([
      'added Object.prototype.leakedOnObjectPrototype',
    ]);
  });
});
