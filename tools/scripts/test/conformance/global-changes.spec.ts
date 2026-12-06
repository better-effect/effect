import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import {
  diffSnapshots,
  globalChanges,
  packageEntries,
  snapshotObjects,
} from '../../global-changes.ts';

const root = path.resolve(import.meta.dirname, '../../../..');
const fixtures = path.join(root, 'tools/fixtures/global-changes');
const packages = path.join(root, 'packages');
const SOURCE_PACKAGES = ['cache', 'cli', 'core', 'lint', 'schedule', 'schema', 'test', 'wire'];
const HANG_TIMEOUT_MS = 2_000;
// Above the requested bound plus process start on a loaded runner, below the 30 s default of the probe.
const HANG_RETURN_BOUND_MS = 15_000;

const fixture = (name: string): string => pathToFileURL(path.join(fixtures, name)).href;

const relativeTo = (dir: string, url: string): string =>
  path.relative(dir, fileURLToPath(url)).split(path.sep).join('/');

/** What the call threw; the case fails when it returns instead. */
function thrownBy(call: () => unknown): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw, but the call returned');
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function expectProbeError(call: () => unknown, message: RegExp): void {
  const error = thrownBy(call);
  expect(error).toBeInstanceOf(Error);
  expect(field(error, 'name')).toBe('GlobalProbeError');
  expect(String(field(error, 'message'))).toMatch(message);
}

describe('PC-056 importing an entry changes no global', () => {
  it('[PC-056:1] a module that only declares exports changes nothing', () => {
    expect(globalChanges(fixture('clean.ts'))).toStrictEqual([]);
  });

  it('[PC-056:2] a module that adds a global is reported by name', () => {
    expect(globalChanges(fixture('adds-global.ts'))).toStrictEqual([
      'added globalThis.leakedByFixture',
    ]);
  });

  it('[PC-056:3] a module that replaces a built-in prototype method is reported by name', () => {
    expect(globalChanges(fixture('patches-prototype.ts'))).toStrictEqual([
      'changed Array.prototype.at',
    ]);
  });

  it('[PC-056:4] a module that patches a prototype no global names is reported by name', () => {
    expect(globalChanges(fixture('patches-typed-array.ts'))).toStrictEqual([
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
    expect(diffSnapshots(before, after, new Map([[owner, 'owner']]))).toStrictEqual([
      'changed owner[Symbol(twin)]',
    ]);
  });

  it('[PC-056:6] a module that throws while loading is never reported clean', () => {
    expectProbeError(
      () => globalChanges(fixture('throws.ts')),
      /cannot probe .*throws\.ts[\s\S]*fixture refuses to load/,
    );
  });

  it('[PC-056:7] exports without the source condition are found, JSON exports are not', () => {
    const dir = path.join(fixtures, 'packages-valid');
    expect(packageEntries(dir).map((url) => relativeTo(dir, url))).toStrictEqual([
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

  it('[PC-056:10] every JavaScript entry of every package is found from the manifests', () => {
    const found = packageEntries(packages).map((url) => relativeTo(root, url));
    expect(found).toStrictEqual(
      expect.arrayContaining(SOURCE_PACKAGES.map((name) => `packages/${name}/src/index.ts`)),
    );
    expect(found.filter((entry) => entry.endsWith('.json'))).toStrictEqual([]);
  });

  it('[PC-056:11] importing any package entry changes no global or built-in', () => {
    const entries = packageEntries(packages);
    expect(entries.length).toBeGreaterThanOrEqual(SOURCE_PACKAGES.length);
    const changed = entries
      .map((url) => [relativeTo(root, url), globalChanges(url)] as const)
      .filter(([, changes]) => changes.length > 0);
    expect(changed).toStrictEqual([]);
  });

  it('[PC-056:12] a module that patches a constructor inside a namespace object is reported by name', () => {
    expect(globalChanges(fixture('patches-intl.ts'))).toStrictEqual([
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
    expect(globalChanges(fixture('keeps-alive.ts'))).toStrictEqual([]);
  });

  it('[PC-056:15] a module that relinks a built-in prototype without touching its properties is reported by name', () => {
    expect(globalChanges(fixture('relinks-prototype.ts'))).toStrictEqual([
      'changed Map.prototype.[[Prototype]]',
    ]);
  });

  it('[PC-056:16] a module that stops a built-in prototype from taking new properties is reported by name', () => {
    expect(globalChanges(fixture('seals-prototype.ts'))).toStrictEqual([
      'changed Map.prototype.[[Extensible]]',
    ]);
  });

  it('[PC-056:17] a module that replaces the comparison function is still reported', () => {
    expect(globalChanges(fixture('replaces-object-is.ts'))).toStrictEqual(['changed Object.is']);
  });

  it('[PC-056:18] a module that replaces the tools of the probe is still reported', () => {
    expect(globalChanges(fixture('replaces-probe-tools.ts'))).toStrictEqual([
      'added Array.prototype.toJSON',
      'changed JSON.stringify',
      'changed Map.prototype.forEach',
      'changed Object.is',
      'changed Reflect.ownKeys',
    ]);
  });

  it('[PC-056:19] a module that reassigns a global through its setter is reported by name', () => {
    expect(globalChanges(fixture('reassigns-global.ts'))).toStrictEqual([
      'changed globalThis.Buffer',
    ]);
  });

  it('[PC-056:20] a module that patches a prototype behind an accessor global is reported by name', () => {
    expect(globalChanges(fixture('patches-buffer.ts'))).toStrictEqual([
      'changed Buffer.prototype.toJSON',
    ]);
  });

  it('[PC-056:21] a module that replaces a member of process is reported by name', () => {
    expect(globalChanges(fixture('patches-process.ts'))).toStrictEqual([
      'changed process.emitWarning',
    ]);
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
    expect(globalChanges(fixture('adds-object-prototype.ts'))).toStrictEqual([
      'added Object.prototype.leakedOnObjectPrototype',
    ]);
  });
});
