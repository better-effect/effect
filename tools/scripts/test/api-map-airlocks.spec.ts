import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { ApiMapError } from '../api-map-error.ts';
import { messageOf, valueOf } from './support/api-map-results.ts';

const IO_PATH = path.resolve(import.meta.dirname, '../airlocks/api-map-io.ts');
const NOT_UTF8: readonly number[] = [255, 254, 0, 65];
const PAGE_LABEL = 'docs/api-map/core.md';

interface ApiMapIo {
  readonly readBytes: (file: string, label: string) => Promise<Result<Buffer, ApiMapError>>;
  readonly parseJson: (text: string) => Promise<Result<unknown, ApiMapError>>;
}

function isApiMapIo(value: unknown): value is ApiMapIo {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'readBytes') === 'function' &&
    typeof Reflect.get(value, 'parseJson') === 'function'
  );
}

async function loadIo(): Promise<ApiMapIo> {
  const loaded: unknown = await import(pathToFileURL(IO_PATH).href);
  return isApiMapIo(loaded)
    ? loaded
    : unreachable(`${IO_PATH} does not export readBytes and parseJson`);
}

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-airlocks-'));
});
afterEach(() => {
  rs.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

describe('api-map airlocks', () => {
  it('[AMA-01] readBytes returns the bytes of a file, not decoded text (valid)', async () => {
    const { readBytes } = await loadIo();
    const file = path.join(root, 'page.md');
    writeFileSync(file, Uint8Array.from(NOT_UTF8));
    expect([...valueOf(await readBytes(file, PAGE_LABEL))]).toStrictEqual([...NOT_UTF8]);
  });

  it('[AMA-02] readBytes of a missing file fails with the label and the ENOENT code (invalid)', async () => {
    const { readBytes } = await loadIo();
    const result = await readBytes(path.join(root, 'absent.md'), PAGE_LABEL);
    expect(messageOf(result)).toBe(`api-map: ${PAGE_LABEL} cannot be read: ENOENT`);
    expect(result.kind === 'failure' ? result.error.name : result.kind).toBe('ApiMapError');
  });

  it('[AMA-03] readBytes of a folder fails with the EISDIR code (exceptional)', async () => {
    const { readBytes } = await loadIo();
    const folder = path.join(root, 'x.md');
    mkdirSync(folder);
    expect(messageOf(await readBytes(folder, PAGE_LABEL))).toBe(
      `api-map: ${PAGE_LABEL} cannot be read: EISDIR`,
    );
  });

  it('[AMA-04] parseJson returns the value of valid text (valid)', async () => {
    const { parseJson } = await loadIo();
    expect(valueOf(await parseJson('{"core":{"run":{"issues":[1]}}}'))).toStrictEqual({
      core: { run: { issues: [1] } },
    });
  });

  it('[AMA-05] parseJson of text that is not JSON fails with the tracking message (invalid)', async () => {
    const { parseJson } = await loadIo();
    const result = await parseJson('{ not json');
    expect(messageOf(result)).toBe('invalid tracking.json: not valid JSON');
    expect(result.kind === 'failure' ? result.error.name : result.kind).toBe('ApiMapError');
  });

  it('[AMA-06] a failing call settles at once: no rejection, no retry timer (exceptional)', async () => {
    const { readBytes, parseJson } = await loadIo();
    rs.useFakeTimers();
    const missing = await readBytes(path.join(root, 'absent.md'), PAGE_LABEL);
    const invalid = await parseJson('[');
    expect([missing.kind, invalid.kind]).toStrictEqual(['failure', 'failure']);
    expect(rs.getTimerCount()).toBe(0);
  });

  it('[AMA-07] [regression] ApiMapError carries its name and the given message (valid)', () => {
    const error = new ApiMapError({ message: 'api-map: nothing to read' });
    expect(error.name).toBe('ApiMapError');
    expect(error.message).toBe('api-map: nothing to read');
    expect(error).toBeInstanceOf(Error);
  });
});
