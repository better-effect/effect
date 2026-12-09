import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import type { MeasureError, SizeCheckError } from '../size-check-error.ts';
import { valueOf } from './support/api-map-results.ts';

const IO_PATH = path.resolve(import.meta.dirname, '../airlocks/size-check-io.ts');
const BUDGETS_TEXT = '{"demo":{"entry":"dist/index.js"}}\n';
const SETTINGS: { readonly external: readonly string[]; readonly target: string } = {
  external: [],
  target: 'es2022',
};

interface SizeCheckIo {
  readonly readBudgetsFile: (file: string) => Promise<Result<string, SizeCheckError>>;
  readonly bundleSize: (
    entry: string,
    settings: { readonly external: readonly string[]; readonly target: string },
  ) => Promise<Result<{ readonly code: string | undefined; readonly raw: number }, MeasureError>>;
}

function isSizeCheckIo(value: unknown): value is SizeCheckIo {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'readBudgetsFile') === 'function' &&
    typeof Reflect.get(value, 'bundleSize') === 'function'
  );
}

async function loadIo(): Promise<SizeCheckIo> {
  const loaded: unknown = await import(pathToFileURL(IO_PATH).href);
  return isSizeCheckIo(loaded) ? loaded : unreachable(`${IO_PATH} does not export the two doors`);
}

function errorOf<A, E>(result: Result<A, E>): E {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected failure, got ${result.kind}`);
}

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'size-check-io-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('size check airlocks', () => {
  it('[SIO-01] readBudgetsFile returns the text of an existing file (valid)', async () => {
    const { readBudgetsFile } = await loadIo();
    const file = path.join(root, 'budgets.json');
    writeFileSync(file, BUDGETS_TEXT);
    expect(valueOf(await readBudgetsFile(file))).toBe(BUDGETS_TEXT);
  });

  it('[SIO-02] a missing file gives a SizeCheckError with the raw read message (invalid)', async () => {
    const { readBudgetsFile } = await loadIo();
    const file = path.join(root, 'absent.json');
    const error = errorOf(await readBudgetsFile(file));
    expect(error.name).toBe('SizeCheckError');
    expect(error.message).toMatch(/^ENOENT: no such file or directory/);
    expect(error.message).toContain(file);
  });

  it('[SIO-03] a folder gives a SizeCheckError with the EISDIR message (exceptional)', async () => {
    const { readBudgetsFile } = await loadIo();
    const folder = path.join(root, 'folder.json');
    mkdirSync(folder);
    const error = errorOf(await readBudgetsFile(folder));
    expect(error.name).toBe('SizeCheckError');
    expect(error.message).toMatch(/^EISDIR/);
  });

  it('[SIO-04] bundleSize gives the minified code and the raw size of a real entry (valid)', async () => {
    const { bundleSize } = await loadIo();
    const entry = path.join(root, 'entry.js');
    writeFileSync(entry, 'export const answer = 40 + 2;\n');
    const bundled = valueOf(await bundleSize(entry, SETTINGS));
    expect(bundled.raw).toBe(statSync(entry).size);
    expect(bundled.code).toContain('42');
  });

  it('[SIO-05] bundleSize leaves the listed imports out of the bundle (valid)', async () => {
    const { bundleSize } = await loadIo();
    const entry = path.join(root, 'entry.js');
    writeFileSync(entry, "import { x } from 'left-out';\nexport const y = x;\n");
    const bundled = valueOf(await bundleSize(entry, { ...SETTINGS, external: ['left-out'] }));
    expect(bundled.code).toContain('left-out');
  });

  it('[ACL-58] bundleSize of a missing entry is a MeasureError failure, not a throw (invalid)', async () => {
    const { bundleSize } = await loadIo();
    const error = errorOf(await bundleSize(path.join(root, 'missing.js'), SETTINGS));
    expect(error.name).toBe('MeasureError');
    expect(error.message.length).toBeGreaterThan(0);
  });

  it('[SIO-06] an entry esbuild cannot parse gives a MeasureError with the build message (exceptional)', async () => {
    const { bundleSize } = await loadIo();
    const entry = path.join(root, 'broken.js');
    writeFileSync(entry, 'export const = ;\n');
    const error = errorOf(await bundleSize(entry, SETTINGS));
    expect(error.name).toBe('MeasureError');
    expect(error.message).toContain('Expected identifier');
  });
});
